// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { expect, it } from 'vitest';
import { copyPage, createNotebook, immutablePage, type Library } from './model';
import { createPersistence, loadLibrary, openLibrary, saveLibrary } from './storage';

it('migrates browser JSON once, preserves it, and persists record changes across reopening', async () => {
  const note = createNotebook('Legacy notebook', '#719c89', 'blank');
  const library: Library = { version: 1, folders: ['Study'], notebooks: [note] };
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('notetaker-library', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('data');
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => { const tx = db.transaction('data', 'readwrite'); tx.objectStore('data').put(library, 'library'); tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); });
  db.close();
  expect(await loadLibrary()).toEqual(library);
  const persistence = createPersistence(), loaded = (await openLibrary(persistence))!;
  const page = copyPage(loaded.notebooks[0].pages[0]);
  page.strokes.push({id:'first-stroke',tool:'pen',color:'#293444',size:4,pressure:true,points:[[10,20,.5]]});
  loaded.notebooks[0].pages[0] = immutablePage(page);
  await saveLibrary(loaded, persistence);
  expect(await loadLibrary()).toEqual(loaded);
  expect(await openLibrary(createPersistence())).toEqual(loaded);
  const reopened = await new Promise<IDBDatabase>(resolve => { const request = indexedDB.open('notetaker-library', 2); request.onsuccess = () => resolve(request.result); });
  const legacy = await new Promise<unknown>(resolve => { const request = reopened.transaction('data').objectStore('data').get('library'); request.onsuccess = () => resolve(request.result); });
  expect(legacy).toEqual(library); reopened.close();
});
