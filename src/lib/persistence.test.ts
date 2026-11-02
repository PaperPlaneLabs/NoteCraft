import { describe, expect, it } from 'vitest';
import { clone, copyPage, createNotebook, immutablePage, prepareLibrary, type Library, type Stroke } from './model';
import { emptyState, LibraryIndex, LibraryPersistence, materialize, type ChangeBatch, type StoredState } from './persistence';

function fixture(count = 1): Library {
  const note = createNotebook('Test', '#719c89', 'blank');
  note.pages[0].strokes = Array.from({ length: count }, (_, n) => stroke(`stroke-${n}`));
  return prepareLibrary({ version: 1, folders: [], notebooks: [note] });
}
function stroke(id: string): Stroke { return { id, tool: 'pen', color: '#293444', size: 4, pressure: true, points: [[1, 2, .5], [3, 4, .7]] }; }
function add(library: Library, id: string) { const n = library.notebooks[0], page = copyPage(n.pages[0]); page.strokes.push(stroke(id)); n.pages[0] = immutablePage(page); n.updated++; }
function memoryBackend() {
  const state = emptyState(), receipts = new Map<string, number>(), calls: ChangeBatch[] = [];
  const apply = async (batch: ChangeBatch) => {
    calls.push(clone(batch));
    if (receipts.has(batch.id)) return receipts.get(batch.id)!;
    if (batch.expectedRevision !== state.revision) throw new Error('stale');
    const rows = new Map(state.records.map(r => [r.id, r]));
    for (const id of batch.deletes) rows.delete(id);
    for (const row of batch.puts) rows.set(row.id, row);
    state.records = [...rows.values()]; state.assets.push(...batch.assets);
    state.folders = batch.folders ?? state.folders; state.initialized = true; state.revision++;
    receipts.set(batch.id, state.revision); return state.revision;
  };
  return { state, calls, apply, read: async () => clone(state) };
}

describe('incremental persistence', () => {
  it('sends one new stroke without reserializing old points or embedded backgrounds', () => {
    const library = fixture(2000), page = copyPage(library.notebooks[0].pages[0]);
    page.background = 'data:image/png;base64,' + 'A'.repeat(2_000_000);
    library.notebooks[0].pages[0] = immutablePage(page);
    const index = new LibraryIndex(emptyState()), initial = index.prepare(library); index.commit(initial, 1);
    add(library, 'new-stroke'); const next = index.prepare(library);
    expect(next.batch.puts.map(r => r.kind)).toEqual(['notebook', 'stroke']);
    expect(next.batch.assets).toEqual([]);
    expect(next.batch.deletes).toEqual([]);
    expect(JSON.stringify(next.batch).length).toBeLessThan(1500);
    expect(next.batch.puts.find(r => r.kind === 'stroke')?.id).toBe('new-stroke');
  });
  it('stores shared images once and reconstructs the existing backup format exactly', () => {
    const library = fixture(), page = copyPage(library.notebooks[0].pages[0]), image = 'data:image/png;base64,AAAA';
    page.background = image; page.objects = [{id:'image',kind:'image',x:10,y:20,width:100,height:100,source:image}];
    library.notebooks[0].pages[0] = immutablePage(page);
    const index = new LibraryIndex(emptyState()), draft = index.prepare(library);
    expect(draft.batch.assets).toHaveLength(1);
    const state: StoredState = { revision: 1, initialized: true, folders: [], records: draft.batch.puts, assets: draft.batch.assets };
    expect(materialize(state)).toEqual(library);
    index.commit(draft, 1); expect(index.prepare(library).batch.puts).toEqual([]);
  });
  it('erases early strokes and inserts split fragments without rewriting later strokes', () => {
    const library = fixture(2000), index = new LibraryIndex(emptyState()), first = index.prepare(library); index.commit(first, 1);
    const page = copyPage(library.notebooks[0].pages[0]); page.strokes.splice(0, 1, stroke('fragment-a'), stroke('fragment-b'));
    library.notebooks[0].pages[0] = immutablePage(page);
    const edit = index.prepare(library);
    expect(edit.batch.deletes).toEqual(['stroke-0']);
    expect(edit.batch.puts.map(r => r.id)).toEqual(['fragment-a', 'fragment-b']);
    const rows = new Map(first.batch.puts.map(r => [r.id, r])); for (const id of edit.batch.deletes) rows.delete(id); for (const row of edit.batch.puts) rows.set(row.id, row);
    expect(materialize({revision:2,initialized:true,folders:[],records:[...rows.values()],assets:[]})).toEqual(library);
  });
  it('keeps the same batch ID when the write committed but its acknowledgement was lost', async () => {
    const backend = memoryBackend(); let fail = true;
    const persistence = new LibraryPersistence({ read: backend.read, apply: async batch => { const revision = await backend.apply(batch); if (fail) { fail = false; throw new Error('connection lost'); } return revision; } });
    const library = fixture(); await persistence.load();
    await expect(persistence.save(library)).rejects.toThrow('connection lost');
    add(library, 'after-failure'); await persistence.save(library);
    expect(backend.calls[0].id).toBe(backend.calls[1].id);
    expect(backend.calls).toHaveLength(3);
    expect(backend.state.revision).toBe(2);
    expect(materialize(backend.state)).toEqual(library);
  });
  it('coalesces edits arriving during a write into one later batch', async () => {
    const backend = memoryBackend(); let release!: () => void;
    const blocked = new Promise<void>(resolve => release = resolve);
    let first = true;
    const persistence = new LibraryPersistence({ read: backend.read, apply: async batch => { if (first) { first = false; await blocked; } return backend.apply(batch); } });
    const library = fixture(); await persistence.load(); const saving = persistence.save(library);
    for (let n = 0; n < 30; n++) { add(library, `queued-${n}`); void persistence.save(library); }
    release(); await saving;
    expect(backend.calls).toHaveLength(2);
    expect(materialize(backend.state)).toEqual(library);
  });
  it('does not lose an edit queued just as the preceding write settles', async () => {
    const backend = memoryBackend(), persistence = new LibraryPersistence(backend), library = fixture();
    await persistence.load(); const first = persistence.save(library);
    await Promise.resolve(); add(library, 'during-settlement');
    const second = persistence.save(library); await first; await second;
    expect(materialize(backend.state)).toEqual(library);
  });
  it('retains new assets after a rejected draft is corrected', () => {
    const library = fixture(), index = new LibraryIndex(emptyState());
    const page = copyPage(library.notebooks[0].pages[0]); page.background = 'data:image/png;base64,AAAA';
    page.strokes.push(page.strokes[0]); library.notebooks[0].pages[0] = immutablePage(page);
    expect(() => index.prepare(library)).toThrow('Duplicate');
    const corrected = copyPage(page); corrected.strokes.pop(); library.notebooks[0].pages[0] = immutablePage(corrected);
    expect(index.prepare(library).batch.assets).toHaveLength(1);
  });
  it('rejects incomplete attachment records instead of silently dropping an image', () => {
    const library = fixture(), index = new LibraryIndex(emptyState()), draft = index.prepare(library);
    const page = draft.batch.puts.find(r => r.kind === 'page')!; page.data = JSON.stringify({ ...JSON.parse(page.data), backgroundAsset: 'missing' });
    expect(() => materialize({ revision: 1, initialized: true, folders: [], records: draft.batch.puts, assets: [] })).toThrow('missing');
  });
});
