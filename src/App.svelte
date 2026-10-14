<script lang="ts">
  import { onMount } from 'svelte';
  import LibraryView from './lib/LibraryView.svelte';
  import Editor from './lib/Editor.svelte';
  import Icon from './lib/Icon.svelte';
  import { loadLibrary, saveLibrary } from './lib/storage';
  import { seedLibrary } from './lib/seed';
  import { clone, uid, createNotebook, validateLibrary, type Library } from './lib/model';
  import { imagePage, importPdf, saveFile } from './lib/files';
  import { preferences, isDark, loadPreferences, savePreferences } from './lib/preferences.svelte';

  let library = $state<Library>(seedLibrary());
  let activeId = $state('');
  let ready = $state(false);
  let preferencesReady = $state(false);
  let loadError = $state('');
  let saveState = $state('Saved on device');
  let toast = $state('');
  let toastError = $state(false);
  let busy = $state(false);
  let toastTimer: ReturnType<typeof setTimeout>;
  let revision = 0;
  const activeIndex = $derived(library.notebooks.findIndex(n => n.id === activeId));

  function message(text: string, error = false) { clearTimeout(toastTimer); toast = text; toastError = error; toastTimer = setTimeout(() => toast = '', error ? 10_000 : 4500); }
  async function hydrate() {
    loadError = ''; ready = false;
    try { library = await loadLibrary() || seedLibrary(); ready = true; }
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
    const flush = () => { if (document.visibilityState === 'hidden' && ready && !loadError) void saveLibrary(clone(library)).catch(() => {}); };
    document.addEventListener('visibilitychange', flush);
    return () => { media.removeEventListener('change', themeChanged); document.removeEventListener('visibilitychange', flush); window.removeEventListener('popstate', pop); clearTimeout(toastTimer); };
  });
  $effect(() => {
    document.documentElement.dataset.theme = isDark() ? 'dark' : 'light';
    if (preferencesReady) savePreferences();
  });
  $effect(() => {
    if (!ready || loadError) return;
    const snapshot = $state.snapshot(library), thisRevision = ++revision;
    saveState = 'Saving…';
    const timer = setTimeout(() => {
      saveLibrary(snapshot).then(() => { if (thisRevision === revision) saveState = 'Saved on device'; })
        .catch(e => { saveState = 'Save failed'; message(`Couldn't save your notes: ${e instanceof Error ? e.message : String(e)}`, true); });
    }, 250);
    return () => clearTimeout(timer);
  });
  function open(id: string) { const note = library.notebooks.find(n => n.id === id); if (note) note.updated = Date.now(); activeId = id; window.history.pushState({ notebookId: id }, ''); }
  async function importFile(file: File) {
    busy = true;
    try {
      if (/\.pdf$/i.test(file.name)) {
        const notebook = await importPdf(file, message); library.notebooks.unshift(notebook); open(notebook.id); message('PDF imported. Make it your own.');
      } else if (file.type.startsWith('image/')) {
        const notebook = createNotebook(file.name.replace(/\.[^.]+$/, ''), '#719c89', 'blank'); notebook.pages = [await imagePage(file)]; library.notebooks.unshift(notebook); open(notebook.id); message('Image imported. You can write right on it.');
      } else {
        if (file.size > 100 * 1024 * 1024) throw new Error('Choose a backup smaller than 100 MB.');
        const backup = validateLibrary(JSON.parse(await file.text()));
        const imported = clone(backup.notebooks);
        imported.forEach(n => { n.id = uid(); n.pages.forEach(p => { p.id = uid(); p.strokes.forEach(s => s.id = uid()); p.texts.forEach(t => t.id = uid()); p.objects?.forEach(o => o.id = uid()); }); });
        library.notebooks.push(...imported); library.folders = [...new Set([...library.folders, ...backup.folders])];
        message(`${imported.length} notebooks imported. Your existing notes are safe.`);
      }
    } catch (e) { message(e instanceof Error ? e.message : String(e), true); }
    finally { busy = false; }
  }
  async function backup() {
    busy = true;
    try { if (await saveFile(new TextEncoder().encode(JSON.stringify(library)), 'My notebooks.notetaker', 'application/json')) message('Your notebook backup is ready.'); }
    catch (e) { message(e instanceof Error ? e.message : String(e), true); }
    finally { busy = false; }
  }
</script>

{#if loadError}<main class="loading-screen"><Icon name="book" size={42}/><h1>Your saved notes need attention</h1><p>{loadError}</p><p>The existing library is preserved. Loading failed, so automatic saving is paused.</p><button class="primary-button" onclick={hydrate}>Try loading again</button></main>
{:else if !ready}<main class="loading-screen"><img src="/icon.svg" alt="" width="48"/><p>Opening your notebooks…</p></main>
{:else if activeIndex >= 0}{#key activeId}<Editor bind:notebook={library.notebooks[activeIndex]} onback={() => window.history.back()} {saveState} onmessage={message}/>{/key}
{:else}<LibraryView bind:library {saveState} {busy} onopen={open} onimport={importFile} onbackup={backup}/>{/if}
{#if toast}<div class="toast" class:error={toastError} role="status"><Icon name={toastError ? 'help' : busy ? 'clock' : 'check'} size={20}/><span>{toast}</span><button class="icon-button small" aria-label="Dismiss notification" onclick={() => toast = ''}><Icon name="close" size={16}/></button></div>{/if}
