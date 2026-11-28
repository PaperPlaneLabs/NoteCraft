import { isTauri, invoke } from '@tauri-apps/api/core';
import { prepareLibrary, validateLibrary, type Library } from './model';
import { emptyState, LibraryIndex, LibraryPersistence, materialize, type ChangeBatch, type StoredState, type StorageBackend, type StoredRecord, type StoredAsset } from './persistence';

const DB_NAME = 'notetaker-library';
let connection: Promise<IDBDatabase> | undefined;
function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('data')) db.createObjectStore('data');
      if (!db.objectStoreNames.contains('records')) db.createObjectStore('records', { keyPath: 'id' }).createIndex('parent', 'parent');
      if (!db.objectStoreNames.contains('assets')) db.createObjectStore('assets', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      if (!db.objectStoreNames.contains('receipts')) db.createObjectStore('receipts');
    };
    request.onsuccess = () => { request.result.onversionchange = () => { request.result.close(); connection = undefined; }; resolve(request.result); };
    request.onerror = () => { connection = undefined; reject(request.error); };
    request.onblocked = () => reject(new Error('Close other NoteCraft browser tabs to upgrade saved notes.'));
  });
  return connection;
}
const value = <T>(request: IDBRequest<T>) => new Promise<T>((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
const complete = (tx: IDBTransaction) => new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error || new Error('Save transaction was aborted.')); });

async function readBrowser(): Promise<StoredState> {
  const db = await database(), tx = db.transaction(['data', 'records', 'assets', 'meta'], 'readonly');
  const done = complete(tx);
  const metadata = await value(tx.objectStore('meta').get('state'));
  const [records, assets, legacy] = await Promise.all([
    value(tx.objectStore('records').getAll()), value(tx.objectStore('assets').getAll()),
    metadata ? Promise.resolve(null) : value(tx.objectStore('data').get('library')),
  ]);
  await done;
  if (!metadata && legacy != null) {
    const library = validateLibrary(legacy), index = new LibraryIndex(emptyState());
    const draft = index.prepare(library); draft.batch.id = 'legacy-indexeddb-migration';
    await applyBrowser(draft.batch);
    return readBrowser();
  }
  return { ...emptyState(), ...metadata, records, assets };
}

async function applyBrowser(batch: ChangeBatch): Promise<number> {
  const db = await database(), tx = db.transaction(['records', 'assets', 'meta', 'receipts'], 'readwrite');
  const done = complete(tx);
  try {
    const meta = tx.objectStore('meta'), records = tx.objectStore('records'), assets = tx.objectStore('assets'), receipts = tx.objectStore('receipts');
    const [state, receipt] = await Promise.all([value(meta.get('state')), value(receipts.get(batch.id))]);
    if (receipt !== undefined) { await done; return receipt; }
    if ((state?.revision || 0) !== batch.expectedRevision) throw new Error('Your library changed in another tab. Pending edits are kept here. Export a backup before reloading.');
    for (const asset of batch.assets) {
      const previous: StoredAsset | undefined = await value(assets.get(asset.id));
      if (previous && previous.data !== asset.data) throw new Error('An image ID was reused for different content.');
      if (!previous) assets.put(asset);
    }
    const remove = async (id: string) => {
      const children = await value(records.index('parent').getAllKeys(id));
      for (const child of children) await remove(String(child));
      records.delete(id);
    };
    for (const id of batch.deletes) await remove(id);
    const rank = (r: StoredRecord) => r.kind === 'notebook' ? 0 : r.kind === 'page' ? 1 : 2;
    for (const row of [...batch.puts].sort((a, b) => rank(a) - rank(b))) {
      const data = JSON.parse(row.data);
      if (data.id !== row.id || !Number.isFinite(row.position)) throw new Error('Invalid saved record.');
      const previous: StoredRecord | undefined = await value(records.get(row.id));
      if (previous && previous.kind !== row.kind) throw new Error('A saved ID changed its record type.');
      if (row.parent) {
        const parent: StoredRecord | undefined = await value(records.get(row.parent));
        if (!parent || parent.kind !== (row.kind === 'page' ? 'notebook' : 'page')) throw new Error('Invalid saved record parent.');
      } else if (row.kind !== 'notebook') throw new Error('Invalid saved record parent.');
      const assetId = data.backgroundAsset || data.sourceAsset;
      if (assetId && !await value(assets.get(assetId))) throw new Error('A saved image is missing.');
      records.put(row);
    }
    const revision = batch.expectedRevision + 1;
    meta.put({ revision, initialized: true, folders: batch.folders ?? state?.folders ?? [] }, 'state');
    receipts.put(revision, batch.id);
    const cursor = receipts.openCursor(); cursor.onsuccess = () => { const c = cursor.result; if (c) { if (c.value < revision - 128) c.delete(); c.continue(); } };
    await done; return revision;
  } catch (error) {
    try { tx.abort(); } catch { /* It may already have aborted. */ }
    await done.catch(() => {}); throw error;
  }
}

let writes = Promise.resolve();
const backend: StorageBackend = {
  read: async () => { await writes; return isTauri() ? invoke<StoredState>('load_library') : readBrowser(); },
  apply: batch => {
    const job = writes.then(() => isTauri() ? invoke<number>('apply_library_changes', { batch }) : applyBrowser(batch));
    writes = job.then(() => {}, () => {}); return job;
  },
};
export const createPersistence = () => new LibraryPersistence(backend);
// Read-only inspections do not reset a writer's revision or pending batch.
export async function loadLibrary(): Promise<Library | null> {
  const library = materialize(await backend.read()); return library && prepareLibrary(library);
}
export const openLibrary = async (persistence: LibraryPersistence) => {
  const library = await persistence.load(); return library && prepareLibrary(library);
};
export const saveLibrary = (library: Library, persistence: LibraryPersistence) => persistence.save(library);
