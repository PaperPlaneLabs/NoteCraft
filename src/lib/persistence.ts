import { uid, validateLibrary, type Library, type Page } from './model';

export type RecordKind = 'notebook' | 'page' | 'stroke' | 'text' | 'object';
export interface StoredRecord { id: string; kind: RecordKind; parent: string | null; position: number; data: string }
export interface StoredAsset { id: string; data: string }
export interface StoredState { revision: number; initialized: boolean; folders: string[]; records: StoredRecord[]; assets: StoredAsset[] }
export interface ChangeBatch { id: string; expectedRevision: number; puts: StoredRecord[]; deletes: string[]; assets: StoredAsset[]; folders?: string[] }
export const emptyState = (): StoredState => ({ revision: 0, initialized: false, folders: [], records: [], assets: [] });

export function materialize(state: StoredState): Library | null {
  if (!state.initialized) return null;
  const assets = new Map(state.assets.map(a => [a.id, a.data]));
  const nodes = new Map<string, Record<string, unknown>>();
  const kinds = new Map(state.records.map(row => [row.id, row.kind]));
  const records = [...state.records].sort((a, b) => a.position - b.position);
  const library: Library = { version: 1, folders: [...state.folders], notebooks: [] };
  for (const row of records) {
    const data = JSON.parse(row.data);
    if (!data || data.id !== row.id || !Number.isFinite(row.position) || nodes.has(row.id)) throw new Error('A saved record has an inconsistent ID or order.');
    const expected = row.kind === 'page' ? 'notebook' : 'page';
    if (row.kind === 'notebook' ? row.parent !== null : !row.parent || kinds.get(row.parent) !== expected) throw new Error('A saved page or item has an invalid parent.');
    for (const [field, reference] of [['background', 'backgroundAsset'], ['source', 'sourceAsset']]) {
      if (data[reference] !== undefined) {
        if (!assets.has(data[reference])) throw new Error('An image referenced by your notes is missing.');
        data[field] = assets.get(data[reference]); delete data[reference];
      }
    }
    if (row.kind === 'notebook') data.pages = [];
    if (row.kind === 'page') { data.strokes = []; data.texts = []; if (data.hasObjects) data.objects = []; delete data.hasObjects; }
    nodes.set(row.id, data);
  }
  for (const row of records) {
    const data = nodes.get(row.id)!;
    if (row.kind === 'notebook') library.notebooks.push(data as unknown as Library['notebooks'][number]);
    else {
      const parent = nodes.get(row.parent!);
      if (!parent) throw new Error('A saved page or item has no parent.');
      const field = ({ page: 'pages', stroke: 'strokes', text: 'texts', object: 'objects' } as const)[row.kind];
      (parent[field] ??= [] as unknown[] as never);
      (parent[field] as unknown[]).push(data);
    }
  }
  return validateLibrary(library);
}

interface Draft { batch: ChangeBatch; pages: Map<string, Page>; items: Map<string, object>; children: Map<string, string[]>; seen: Set<string> }

// Preserve order keys when deleting or inserting items. Otherwise erasing the
// first stroke would rewrite the positions (and payloads) of every later stroke.
function orderKeys(list: readonly { id: string }[], kind: RecordKind, parent: string | null, rows: Map<string, StoredRecord>): number[] {
  const old = list.map(item => { const row = rows.get(item.id); return row?.kind === kind && row.parent === parent ? row.position : undefined; });
  const anchors: (number | undefined)[] = Array(list.length); let next: number | undefined;
  for (let i = list.length - 1; i >= 0; i--) { anchors[i] = next; if (old[i] !== undefined) next = old[i]; }
  const result: number[] = []; let previous: number | undefined;
  for (let i = 0; i < list.length; i++) {
    let position = old[i];
    if (position === undefined || (previous !== undefined && position <= previous)) {
      let after = anchors[i];
      if (previous !== undefined && after !== undefined && after <= previous) after = old.slice(i + 1).find(p => p !== undefined && p > previous!);
      position = previous === undefined ? (after ?? 1024) - 1024 : after === undefined ? previous + 1024 : previous + (after - previous) / 2;
      if (!Number.isFinite(position) || position === previous || position === after) return list.map((_, index) => (index + 1) * 1024);
    }
    result.push(position); previous = position;
  }
  return result;
}

// Keep encoded records and immutable item references, not copies of all points.
// A changed page scans its item references; unchanged pages skip their contents.
export class LibraryIndex {
  private rows: Map<string, StoredRecord>;
  private pages = new Map<string, Page>();
  private items = new Map<string, object>();
  private children = new Map<string, string[]>();
  private assetIds: Map<string, string>;
  private folders: string;
  revision: number;
  initialized: boolean;
  constructor(state: StoredState) {
    this.rows = new Map(state.records.map(r => [r.id, r]));
    this.assetIds = new Map(state.assets.map(a => [a.data, a.id]));
    this.folders = JSON.stringify(state.folders); this.revision = state.revision; this.initialized = state.initialized;
  }
  prepare(library: Library): Draft {
    const batch: ChangeBatch = { id: uid(), expectedRevision: this.revision, puts: [], deletes: [], assets: [] };
    const pages = new Map<string, Page>(), items = new Map<string, object>(), children = new Map<string, string[]>(), seen = new Set<string>(), newAssets = new Map<string, string>();
    const asset = (data: string) => {
      let id = this.assetIds.get(data) || newAssets.get(data);
      if (!id) { id = uid(); newAssets.set(data, id); batch.assets.push({ id, data }); }
      return id;
    };
    const put = (id: string, kind: RecordKind, parent: string | null, position: number, value: object, reuse = false) => {
      if (seen.has(id)) throw new Error('Duplicate notebook, page or item ID.');
      seen.add(id);
      const old = this.rows.get(id);
      const data = reuse && old ? old.data : JSON.stringify(value);
      if (!old || old.kind !== kind || old.parent !== parent || old.position !== position || old.data !== data) batch.puts.push({ id, kind, parent, position, data });
    };
    const notebookKeys = orderKeys(library.notebooks, 'notebook', null, this.rows);
    library.notebooks.forEach((notebook, ni) => {
      const { pages: pageList, ...metadata } = notebook;
      put(notebook.id, 'notebook', null, notebookKeys[ni], metadata);
      const pageKeys = orderKeys(pageList, 'page', notebook.id, this.rows);
      pageList.forEach((page, pi) => {
        const old = this.rows.get(page.id);
        if (this.pages.get(page.id) === page && old) {
          put(page.id, 'page', notebook.id, pageKeys[pi], {}, true);
          for (const id of this.children.get(page.id) || []) { if (seen.has(id)) throw new Error('Duplicate saved item ID.'); seen.add(id); }
          return;
        }
        pages.set(page.id, page);
        const { strokes, texts, objects, background, ...metadata } = page;
        put(page.id, 'page', notebook.id, pageKeys[pi], { ...metadata, ...(background === undefined ? {} : { backgroundAsset: asset(background) }), hasObjects: objects !== undefined });
        const ids: string[] = [];
        for (const [kind, list] of [['stroke', strokes], ['text', texts], ['object', objects || []]] as const) {
          const keys = orderKeys(list, kind, page.id, this.rows);
          list.forEach((item, index) => {
            ids.push(item.id); items.set(item.id, item);
            const reuse = this.items.get(item.id) === item;
            let value: object = item;
            if (!reuse && 'kind' in item && item.kind === 'image') {
              const { source, ...metadata } = item; value = { ...metadata, sourceAsset: asset(source) };
            }
            put(item.id, kind, page.id, keys[index], value, reuse);
          });
        }
        children.set(page.id, ids);
      });
    });
    for (const id of this.rows.keys()) if (!seen.has(id)) batch.deletes.push(id);
    if (!this.initialized || JSON.stringify(library.folders) !== this.folders) batch.folders = [...library.folders];
    return { batch, pages, items, children, seen };
  }
  commit(draft: Draft, revision: number) {
    for (const asset of draft.batch.assets) this.assetIds.set(asset.data, asset.id);
    for (const id of draft.batch.deletes) { this.rows.delete(id); this.pages.delete(id); this.items.delete(id); this.children.delete(id); }
    for (const row of draft.batch.puts) this.rows.set(row.id, row);
    for (const [id, page] of draft.pages) this.pages.set(id, page);
    for (const [id, item] of draft.items) this.items.set(id, item);
    for (const [id, ids] of draft.children) this.children.set(id, ids);
    if (draft.batch.folders) this.folders = JSON.stringify(draft.batch.folders);
    this.revision = revision; this.initialized = true;
  }
}

export interface StorageBackend { read: () => Promise<StoredState>; apply: (batch: ChangeBatch) => Promise<number> }
export class LibraryPersistence {
  private index?: LibraryIndex;
  private latest: Library | null = null;
  private flight?: Draft;
  private running?: Promise<void>;
  constructor(private backend: StorageBackend) {}
  async load() { const state = await this.backend.read(); this.index = new LibraryIndex(state); return materialize(state); }
  save(library: Library): Promise<void> {
    this.latest = library;
    if (!this.running) this.running = this.run();
    return this.running;
  }
  private async run() {
    try {
      // An edit can arrive in the microtask between drain resolving and its
      // caller resuming. Recheck before clearing the running writer.
      do { await this.drain(); } while (this.latest || this.flight);
    } finally { this.running = undefined; }
  }
  private async drain() {
    if (!this.index) this.index = new LibraryIndex(await this.backend.read());
    while (this.flight || this.latest) {
      if (!this.flight) { const library = this.latest!; this.latest = null; this.flight = this.index.prepare(library); }
      const draft = this.flight, b = draft.batch;
      const changed = b.puts.length || b.deletes.length || b.assets.length || b.folders !== undefined;
      const revision = changed ? await this.backend.apply(b) : this.index.revision;
      this.index.commit(draft, revision); this.flight = undefined;
    }
  }
}
