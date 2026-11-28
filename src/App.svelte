<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import LibraryView from './lib/LibraryView.svelte';
  import Editor from './lib/Editor.svelte';
  import Icon from './lib/Icon.svelte';
  import { createPersistence, openLibrary, saveLibrary } from './lib/storage';
  import { seedLibrary } from './lib/seed';
  import { clone, uid, createNotebook, prepareLibrary, immutablePage, validateLibrary, type Library } from './lib/model';
  import { imagePage, importPdf, saveFile } from './lib/files';
  import { preferences, isDark, loadPreferences, savePreferences } from './lib/preferences.svelte';
  import { flushNativeInk } from './lib/native-ink';
  import { keepScreenAwake, supportsKeepScreenOn } from './lib/screen-awake';

  let library = $state<Library>(seedLibrary());
  let activeId = $state('');
  let ready = $state(false);
  let preferencesReady = $state(false);
  let loadError = $state('');
  let saveState = $state('Saved on device');
  let toast = $state('');
  let toastError = $state(false);
  let busy = $state(false);
  let pdfRequested = $state(false);
  let receivingPdf = false;
  let toastTimer: ReturnType<typeof setTimeout>;
  let revision = 0;
  const persistence = createPersistence();
  let saveTimer: ReturnType<typeof setTimeout> | undefined, retryTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSaveError = '';
  const activeIndex = $derived(library.notebooks.findIndex(n => n.id === activeId));

  function message(text: string, error = false) { clearTimeout(toastTimer); toast = text; toastError = error; toastTimer = setTimeout(() => toast = '', error ? 10_000 : 4500); }
  async function hydrate() {
    loadError = ''; ready = false;
    try { library = await openLibrary(persistence) || prepareLibrary(seedLibrary()); ready = true; }
    catch (e) { loadError = e instanceof Error ? e.message : String(e); }
  }
  onMount(() => {
    loadPreferences(); preferencesReady = true;
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const themeChanged = () => preferences.systemDark = media.matches;
    themeChanged(); media.addEventListener('change', themeChanged);
    void hydrate();
    window.history.replaceState(null, '');
    const pop = (event: PopStateEvent) => activeId = event.state?.notebookId || '';
    window.addEventListener('popstate', pop);
    const flush = () => { if (document.visibilityState === 'hidden' && ready && !loadError) void persist(); };
    document.addEventListener('visibilitychange', flush);
    const requestPdf = () => { pdfRequested = true; };
    if (isTauri() && /Android/i.test(navigator.userAgent)) {
      window.addEventListener('notetaker-open-pdf', requestPdf);
      requestPdf();
    }
    return () => {
      media.removeEventListener('change', themeChanged); document.removeEventListener('visibilitychange', flush);
      window.removeEventListener('popstate', pop); clearTimeout(toastTimer);
      window.removeEventListener('notetaker-open-pdf', requestPdf);
      clearTimeout(saveTimer); clearTimeout(retryTimer);
      if (ready && !loadError) void saveLibrary(library, persistence).catch(() => {});
    };
  });
  $effect(() => {
    if (ready && !busy && pdfRequested) untrack(() => void receivePdf());
  });
  $effect(() => {
    document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
    if (preferencesReady) savePreferences();
  });
  $effect(() => {
    if (preferencesReady && preferences.keepScreenOn && supportsKeepScreenOn()) {
      return keepScreenAwake(() => message('Could not keep the screen on.', true));
    }
  });
  $effect(() => {
    if (!ready || loadError) return;
    // Content edits replace pages. Observe those references and notebook metadata
    // without copying every coordinate in every notebook after each pen stroke.
    library.version; library.folders.slice();
    for (const { pages, ...metadata } of library.notebooks) { Object.values(metadata); pages.slice(); }
    revision++;
    saveState = 'Saving…';
    // Keep the first deadline while more edits arrive: continuous writing must
    // not indefinitely postpone saving previously completed strokes.
    untrack(() => { if (!saveTimer) saveTimer = setTimeout(() => void persist(), 250); });
  });
  async function persist() {
    clearTimeout(saveTimer); saveTimer = undefined; clearTimeout(retryTimer);
    const savingRevision = revision;
    try { await saveLibrary(library, persistence); lastSaveError = ''; if (savingRevision === revision) saveState = 'Saved on device'; }
    catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      if (lastSaveError !== error) message(`Couldn't save your notes: ${error}`, true);
      lastSaveError = error;
      saveState = 'Save failed';
      if (!error.includes('changed in another')) retryTimer = setTimeout(() => void persist(), 1000);
    }
  }
  function open(id: string) { const note = library.notebooks.find(n => n.id === id); if (note) note.updated = Date.now(); activeId = id; window.history.pushState({ notebookId: id }, ''); }
  async function receivePdf() {
    if (receivingPdf) return;
    receivingPdf = true;
    pdfRequested = false;
    try {
      const payload = await invoke<ArrayBuffer>('take_android_pdf');
      if (!payload.byteLength) return;
      if (payload.byteLength < 4) throw new Error('The PDF could not be read.');
      const nameLength = new DataView(payload).getUint32(0, true);
      if (nameLength > payload.byteLength - 4) throw new Error('The PDF could not be read.');
      const name = new TextDecoder().decode(new Uint8Array(payload, 4, nameLength));
      await importFile(new File([payload.slice(4 + nameLength)], name, { type: 'application/pdf' }));
      pdfRequested = true;
    } catch (error) {
      message(error instanceof Error ? error.message : String(error), true);
    } finally {
      receivingPdf = false;
    }
  }
  async function importFile(file: File) {
    busy = true;
    try {
      if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
        const notebook = await importPdf(file, message);
        if (activeId) await flushNativeInk();
        notebook.pages = notebook.pages.map(immutablePage); library.notebooks.unshift(notebook); open(notebook.id); message('PDF imported as a new notebook.');
      } else if (file.type.startsWith('image/')) {
        const notebook = createNotebook(file.name.replace(/\.[^.]+$/, ''), '#719c89', 'blank'); notebook.pages = [immutablePage(await imagePage(file))]; library.notebooks.unshift(notebook); open(notebook.id); message('Image imported as a new notebook.');
      } else {
        if (file.size > 100 * 1024 * 1024) throw new Error('Choose a backup smaller than 100 MB.');
        const backup = validateLibrary(JSON.parse(await file.text()));
        const imported = clone(backup.notebooks);
        imported.forEach(n => { n.id = uid(); n.pages.forEach(p => { p.id = uid(); p.strokes.forEach(s => s.id = uid()); p.texts.forEach(t => t.id = uid()); p.objects?.forEach(o => o.id = uid()); }); });
        imported.forEach(n => n.pages = n.pages.map(immutablePage));
        library.notebooks.push(...imported); library.folders = [...new Set([...library.folders, ...backup.folders])];
        message(`Imported ${imported.length} ${imported.length === 1 ? 'notebook' : 'notebooks'}. Your existing notebooks are unchanged.`);
      }
    } catch (e) { message(e instanceof Error ? e.message : String(e), true); }
    finally { busy = false; }
  }
  async function backup() {
    busy = true;
    try { if (await saveFile(new TextEncoder().encode(JSON.stringify(library)), 'My notebooks.notetaker', 'application/json')) message('Notebooks exported.'); }
    catch (e) { message(e instanceof Error ? e.message : String(e), true); }
    finally { busy = false; }
  }
</script>

{#if loadError}<main class="loading-screen"><Icon name="book" size={42}/><h1>Your saved notes need attention</h1><p>{loadError}</p><p>The existing library is preserved. Loading failed, so automatic saving is paused.</p><button class="primary-button" onclick={hydrate}>Try loading again</button></main>
{:else if !ready}<main class="loading-screen"><img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="48"/><p>Opening your notebooks…</p></main>
{:else if activeIndex >= 0}{#key activeId}<Editor bind:notebook={library.notebooks[activeIndex]} onback={() => window.history.back()} {saveState} onmessage={message}/>{/key}
{:else}<LibraryView bind:library {saveState} {busy} onopen={open} onimport={importFile} onbackup={backup}/>{/if}
{#if toast}<div class="toast" class:error={toastError} role="status"><Icon name={toastError ? 'help' : busy ? 'clock' : 'check'} size={20}/><span>{toast}</span><button class="icon-button small" aria-label="Dismiss notification" onclick={() => toast = ''}><Icon name="close" size={16}/></button></div>{/if}
