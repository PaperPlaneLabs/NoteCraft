<script lang="ts">
  import KeepScreenOnSetting from './KeepScreenOnSetting.svelte';
  import ThemeButton from './ThemeButton.svelte';
  import { preferences } from './preferences.svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import PagePreview from './PagePreview.svelte';
  import StylusCalibration from './StylusCalibration.svelte';
  import { createNotebook, immutablePage, COVER_COLORS, PAPER_LABELS, type Library, type Paper, type Notebook } from './model';
  let { library = $bindable(), onopen, onimport, onbackup, saveState, busy }:
    { library: Library; onopen: (id: string) => void; onimport: (file: File) => void; onbackup: () => void; saveState: string; busy: boolean } = $props();
  let filter = $state('all');
  let search = $state('');
  let sort = $state('updated');
  let view = $state('grid');
  let createOpen = $state(false);
  let settingsOpen = $state(false);
  let calibrationOpen = $state(false);
  let folderOpen = $state(false);
  let newFolder = $state('');
  let title = $state('');
  let cover = $state(COVER_COLORS[0]);
  let paper = $state<Paper>('dotted');
  let folder = $state('');
  let menu = $state('');
  let editing = $state<Notebook | null>(null);
  let fileInput: HTMLInputElement;
  const nav = [{ id: 'all', name: 'All notes', icon: 'book' }, { id: 'recent', name: 'Recently opened', icon: 'clock' }, { id: 'favorites', name: 'Favorites', icon: 'star' }, { id: 'trash', name: 'Trash', icon: 'trash' }];
  const liveNotes = $derived(library.notebooks.filter(n => !n.deleted));
  const heading = $derived(nav.find(n => n.id === filter)?.name || filter);
  const notes = $derived.by(() => {
    const query = search.toLowerCase().trim();
    return library.notebooks.filter(n => (filter === 'trash' ? n.deleted : !n.deleted)
      && (filter !== 'favorites' || n.favorite)
      && (nav.some(item => item.id === filter) || n.folder === filter)
      && (!query || n.title.toLowerCase().includes(query) || n.pages.some(p => p.texts.some(t => t.text.toLowerCase().includes(query)) || p.objects?.some(o => o.kind === 'sticky' ? o.text.toLowerCase().includes(query) : o.kind === 'table' && o.cells.flat().some(cell => cell.toLowerCase().includes(query))))))
      .sort((a, b) => sort === 'title' ? a.title.localeCompare(b.title) : b.updated - a.updated);
  });
  function create() {
    const note = createNotebook(title, cover, paper, folder);
    note.pages = note.pages.map(immutablePage); library.notebooks.unshift(note); createOpen = false; title = ''; onopen(note.id);
  }
  function addFolder() {
    const name = newFolder.trim(); if (!name || library.folders.includes(name) || nav.some(n => n.id === name)) return;
    library.folders.push(name); filter = name; folderOpen = false; newFolder = '';
  }
  function edit(note: Notebook) { editing = note; title = note.title; folder = note.folder; menu = ''; }
  function applyEdit() { if (!editing) return; editing.title = title.trim() || 'Untitled notebook'; editing.folder = folder; editing.updated = Date.now(); editing = null; title = ''; }
  function date(value: number) {
    const elapsed = Date.now() - value;
    if (elapsed < 60_000) return 'Just now';
    if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)} min ago`;
    if (elapsed < 86_400_000) return 'Today';
    return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  }
</script>

<div class="library-shell">
  <aside class="library-sidebar" aria-label="Notebook navigation">
    <div class="brand"><img src="/icon.svg" alt="" width="34" height="34"/><span>Notetaker<span class="brand-dot">.</span></span></div>
    <nav class="nav-group">
      {#each nav as item}
        <button class:active={filter === item.id} aria-label={item.name} onclick={() => { filter = item.id; menu = ''; }}><Icon name={item.icon} size={20}/><span>{item.name}</span>{#if item.id === 'all'}<small>{liveNotes.length}</small>{/if}</button>
      {/each}
    </nav>
    <div class="sidebar-label"><span>MY FOLDERS</span><button class="icon-button small" aria-label="New folder" onclick={() => folderOpen = true}><Icon name="plus" size={18}/></button></div>
    <nav class="nav-group folders">
      {#each library.folders as name, index}
        <button class:active={filter === name} aria-label={`Folder ${name}`} onclick={() => filter = name}><span style:color={COVER_COLORS[index % COVER_COLORS.length]}><Icon name="folder" size={20}/></span><span>{name}</span><small>{liveNotes.filter(n => n.folder === name).length}</small></button>
      {/each}
    </nav>
    <div class="sidebar-bottom">
      <div class="local-status"><span class="status-dot"></span><div>On this device<small>Your notes, always with you</small></div></div>
      <button class="settings-link" aria-label="Settings & backup" onclick={() => settingsOpen = true}><Icon name="settings" size={19}/><span>Settings & backup</span></button>
      <div class="version">A little space for big ideas.</div>
    </div>
  </aside>
  <main class="library-main">
    <div class="library-theme"><ThemeButton/></div>
    <header class="library-topbar"><div class="tablet-brand"><img src="/icon.svg" alt="" width="28"/><strong>Notetaker</strong></div><span class="library-breadcrumb">My workspace <Icon name="chevron" size={14}/> {heading}</span><label class="search-field"><Icon name="search" size={19}/><input aria-label="Search notes" placeholder="Search your notes" bind:value={search}/>{#if search}<button class="icon-button small" aria-label="Clear search" onclick={() => search = ''}><Icon name="close" size={16}/></button>{/if}</label></header>
    <div class="library-content">
      <div class="library-title-row"><div><div class="eyebrow">YOUR SPACE TO THINK</div><h1>{heading}</h1><p>{filter === 'trash' ? 'A second chance for your notes. Restore them whenever you like.' : 'A thought, a sketch, a fresh page. It all starts here.'}</p></div><div class="library-actions"><button class="secondary-button" disabled={busy} onclick={() => fileInput.click()}><Icon name="import" size={18}/><span>Import</span></button><button class="primary-button" onclick={() => { title = ''; folder = library.folders.includes(filter) ? filter : ''; createOpen = true; }}><Icon name="plus" size={20}/><span>New notebook</span></button></div></div>
      <div class="collection-bar"><span>{notes.length} {notes.length === 1 ? 'notebook' : 'notebooks'}{search ? ` matching “${search}”` : ''}</span><div class="collection-options"><label>Sort by <select aria-label="Sort notebooks" bind:value={sort}><option value="updated">Last modified</option><option value="title">Name</option></select></label><div class="view-toggle"><button class:active={view === 'grid'} aria-label="Grid view" onclick={() => view = 'grid'}><Icon name="grid" size={18}/></button><button class:active={view === 'list'} aria-label="List view" onclick={() => view = 'list'}><Icon name="list" size={20}/></button></div></div></div>
      <div class="notebook-grid" class:view-list={view === 'list'}>
        {#each notes as note (note.id)}
          <article class="notebook-card">
            <button class="notebook-cover" style:--cover={note.color} onclick={() => note.deleted ? note.deleted = false : onopen(note.id)} aria-label={note.deleted ? `Restore ${note.title}` : `Open ${note.title}`}>
              <div class="cover-spine"></div><div class="cover-page"><PagePreview page={note.pages[0]}/></div><span class="page-badge"><Icon name="pages" size={13}/>{note.pages.length}</span>
            </button>
            <div class="notebook-details"><div class="notebook-name-row"><button class="notebook-name" onclick={() => note.deleted ? note.deleted = false : onopen(note.id)}>{note.title}</button><button class="icon-button favorite-button" class:is-favorite={note.favorite} aria-label={`${note.favorite ? 'Unfavorite' : 'Favorite'} ${note.title}`} onclick={() => note.favorite = !note.favorite}><Icon name="star" size={17}/></button></div><div class="notebook-meta"><span>{note.folder || 'Notebook'}<span class="meta-dot">·</span>{date(note.updated)}</span><button class="icon-button small" aria-label={`Actions for ${note.title}`} onclick={() => menu = menu === note.id ? '' : note.id}><Icon name="more" size={19}/></button></div></div>
            {#if menu === note.id}<div class="card-menu"><button onclick={() => edit(note)}><Icon name="pen" size={16}/>Rename or move</button><button onclick={() => { note.deleted = !note.deleted; menu = ''; }}><Icon name={note.deleted ? 'restore' : 'trash'} size={16}/>{note.deleted ? 'Restore notebook' : 'Move to trash'}</button></div>{/if}
          </article>
        {/each}
        {#if filter !== 'trash' && !search}<button class="new-notebook-card" onclick={() => { title = ''; folder = library.folders.includes(filter) ? filter : ''; createOpen = true; }}><span class="new-note-icon"><Icon name="plus" size={28}/></span><strong>A fresh start</strong><span>Create a new notebook</span></button>{/if}
      </div>
      {#if notes.length === 0 && (search || filter === 'trash')}<div class="empty-state"><Icon name={search ? 'search' : 'trash'} size={40}/><h2>{search ? 'No notes found' : 'Your trash is empty'}</h2><p>{search ? 'Try another title or a word from your typed notes.' : 'Notes you remove will appear here.'}</p></div>{/if}
      <footer class="library-footer"><span><Icon name="check" size={14}/>{saveState}</span><span>Made for the way you think.</span></footer>
    </div>
  </main>
</div>
<input bind:this={fileInput} type="file" class="hidden-input" accept=".pdf,.notetaker,.json,image/png,image/jpeg,image/webp" aria-label="Import notes" onchange={e => { const file = e.currentTarget.files?.[0]; if (file) onimport(file); e.currentTarget.value = ''; }}/>

{#if createOpen}
  <Modal title="A new notebook" onclose={() => createOpen = false}>
    <p class="modal-description">Give your next idea a home.</p>
    <form onsubmit={e => { e.preventDefault(); create(); }}>
      <label class="field-label">Notebook name<input class="form-input" placeholder="Something worth remembering" bind:value={title} maxlength="120" required/></label>
      <label class="field-label">Folder<select class="form-input" bind:value={folder}><option value="">My notebooks</option>{#each library.folders as f}<option value={f}>{f}</option>{/each}</select></label>
      <div class="field-label">Cover colour<div class="cover-options">{#each COVER_COLORS as c}<button type="button" class:selected={cover === c} style:background={c} aria-label={`Cover ${c}`} onclick={() => cover = c}>{#if cover === c}<Icon name="check" size={21}/>{/if}</button>{/each}</div></div>
      <div class="field-label">Starting paper<div class="paper-options">{#each ['blank', 'ruled', 'grid', 'dotted'] as value}<button type="button" class:chosen={paper === value} onclick={() => paper = value as Paper}><span class="paper-swatch" data-paper={value}></span>{PAPER_LABELS[value as Paper]}</button>{/each}</div><p class="fine-print">Open Page template in your notebook for education, music, custom backgrounds, colours and sizes.</p></div>
      <button type="submit" class="primary-button full-width"><Icon name="plus" size={18}/>Create notebook</button>
    </form>
  </Modal>
{/if}
{#if editing}
  <Modal title="Notebook details" onclose={() => editing = null}><form onsubmit={e => { e.preventDefault(); applyEdit(); }}><label class="field-label">Name<input class="form-input" bind:value={title} required maxlength="120"/></label><label class="field-label">Folder<select class="form-input" bind:value={folder}><option value="">My notebooks</option>{#each library.folders as f}<option value={f}>{f}</option>{/each}</select></label><button class="primary-button full-width" type="submit">Save changes</button></form></Modal>
{/if}
{#if folderOpen}
  <Modal title="New folder" onclose={() => folderOpen = false}><form onsubmit={e => { e.preventDefault(); addFolder(); }}><label class="field-label">Folder name<input class="form-input" bind:value={newFolder} placeholder="A place for related ideas" maxlength="80" required/></label><button class="primary-button full-width" type="submit">Create folder</button></form></Modal>
{/if}
{#if settingsOpen}
  <Modal title="Your notes, your device" onclose={() => settingsOpen = false}>
    <div class="settings-section"><h3>Appearance</h3><div class="segmented-control">{#each ['light','dark','system'] as value}<button class:chosen={preferences.theme === value} onclick={() => preferences.theme = value as typeof preferences.theme}>{value}</button>{/each}</div></div>
    <KeepScreenOnSetting/>
    <div class="settings-section"><h3>Stylus alignment</h3><p class="fine-print">Test your pen tip alignment and try a small correction before saving.</p><button class="secondary-button full-width" onclick={() => { settingsOpen = false; calibrationOpen = true; }}><Icon name="pen" size={18}/>Test & adjust stylus</button></div>
    <div class="settings-info"><Icon name="book" size={28}/><p>Notebooks save automatically on this device. Export a backup to keep an extra copy or move them to another device.</p></div>
    <button class="secondary-button full-width" disabled={busy} onclick={onbackup}><Icon name="export" size={19}/>Export all notebooks</button>
    <button class="secondary-button full-width" disabled={busy} onclick={() => fileInput.click()}><Icon name="import" size={19}/>Import a backup or PDF</button>
    <p class="fine-print">Notetaker 0.3 · Works offline<br/>Notebook search includes typed text, sticky notes, tables and embedded PDF text.</p>
  </Modal>
{/if}
{#if calibrationOpen}<StylusCalibration onclose={() => { calibrationOpen = false; settingsOpen = true; }}/>{/if}
