import { isTauri, invoke } from '@tauri-apps/api/core';
import { validateLibrary, type Library } from './model';

const DB_NAME = 'notetaker-library';
let connection: Promise<IDBDatabase> | undefined;
function database() {
  connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}
export async function loadLibrary(): Promise<Library | null> {
  let value: unknown;
  if (isTauri()) value = await invoke('load_library');
  else {
    const db = await database();
    value = await new Promise((resolve, reject) => {
      const request = db.transaction('data').objectStore('data').get('library');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return value == null ? null : validateLibrary(value);
}
let saveQueue = Promise.resolve();
export function saveLibrary(library: Library): Promise<void> {
  // Snapshot immediately, then serialize writes to avoid stale saves winning a race.
  const json = JSON.stringify(library);
  const job = saveQueue.catch(() => {}).then(async () => {
    if (isTauri()) await invoke('save_library', { library: JSON.parse(json) });
    else {
      const db = await database();
      await new Promise<void>((resolve, reject) => {
        const transaction = db.transaction('data', 'readwrite');
        transaction.objectStore('data').put(JSON.parse(json), 'library');
        transaction.oncomplete = () => resolve();
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    }
  });
  saveQueue = job;
  return job;
}
