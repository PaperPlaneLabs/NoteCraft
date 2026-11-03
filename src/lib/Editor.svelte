<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import ThemeButton from './ThemeButton.svelte';
  import PagePreview from './PagePreview.svelte';
  import NotebookPages from './NotebookPages.svelte';
  import TemplatePicker from './TemplatePicker.svelte';
  import StylusCalibration from './StylusCalibration.svelte';
  import { PAPER_LABELS, uid, clone, copyPage, immutablePage, PageHistory, STICKERS, type Notebook, type Page, type Point, type Tool, type Shape, type PageObject, type Sticker } from './model';
  import { pageDimensions, blankPageFrom, applyTemplate, type PageTemplate } from './templates';
  import { exportPdf, exportPng, imageObject } from './files';
  import { preferences, inkFor, isDark } from './preferences.svelte';
  import { clampZoom, fittedZoom, ZOOM_PRESETS, type ZoomMode } from './zoom';
  import type { Clipping } from './selection';
  import { loadNotebookPosition, saveNotebookPosition, type NotebookPosition, type PagePosition } from './notebook-position';
  import { hasNativeInk, flushNativeInk } from './native-ink';

  let { notebook = $bindable(), onback, saveState, onmessage }:
    { notebook: Notebook; onback: () => void; saveState: string; onmessage: (message: string, error?: boolean) => void } = $props();
  let pageIndex = $state(0), tool = $state<Tool>('pen'), shape = $state<Shape>('rectangle'), filled = $state(false);
  let showPages = $state(false), readOnly = $state(false), collapsed = $state(false), selectedCount = $state(0);
  let zoomMode = $state<ZoomMode>('width'), customZoom = $state(1), viewportWidth = $state(900), viewportHeight = $state(700);
  let zoomMenu = $state(false), zoomInput = $state('100'), zoomError = $state('');
  let menu = $state(false), paperModal = $state(false), renameModal = $state(false), shortcutsModal = $state(false), settingsModal = $state(false);
  let insertMenu = $state(false), toolbarHeight = $state(108);
  let calibrationOpen = $state(false);
  let searchOpen = $state(false), query = $state(''), clipboardOpen = $state(false), clippings = $state<Clipping[]>([]);
  let title = $state(''), insertPoint = $state<Point | null>(null), editId = $state(''), objectModal = $state<'text' | 'sticky' | 'sticker' | 'table' | null>(null);
  let textValue = $state(''), textSize = $state(28), handwriting = $state(false), stickyColor = $state('#ffeca1'), sticker = $state<Sticker>('star');
  let tableRows = $state(3), tableColumns = $state(3), tableCells = $state<string[][]>([]);
  let exporting = $state(false), historyRevision = $state(0), eraseMode = $state<'stroke' | 'partial'>('stroke'), eraseTarget = $state<'ink' | 'highlighter' | 'all'>('ink');
  let viewport = $state<HTMLDivElement>(null!);
  let toolbarDock: HTMLDivElement;
  let imageInput: HTMLInputElement;
  let canvasView = $state<{
    deleteSelection: () => void; copy: () => Clipping | undefined; paste: (c: Clipping) => void;
    resizeSelection: (factor: number) => void; editSelection: () => void; select: (ids: string[]) => void;
    finishInteraction: () => void;
    viewPosition: () => PagePosition | null; restorePosition: (position: PagePosition) => Promise<void>;
    scrollToPage: (index: number) => Promise<void>; sheetAt: (x: number, y: number) => HTMLDivElement | undefined;
  }>();
  let zoomRevision = 0;
  let positionReady = $state(false), lastPosition: NotebookPosition | null = null;
  let positionTimer: ReturnType<typeof setTimeout>;
  let previousPenTool: Tool = 'pen', lastStylusShortcut = -10000, barrelHeld = false;
  const histories = new Map<string, PageHistory>();
  const page = $derived(notebook.pages[pageIndex]);
  const ink = $derived(inkFor(tool));
  const dimensions = $derived(pageDimensions(page));
  const notebookSize = $derived.by(() => notebook.pages.reduce((max, p) => {
    const size = pageDimensions(p); return { width: Math.max(max.width, size.width), height: Math.max(max.height, size.height) };
  }, { width: 0, height: 0 }));
  const topInset = $derived(preferences.toolbarPosition === 'top' ? toolbarHeight + 20 : 0);
  const zoom = $derived(zoomMode === 'custom' ? customZoom : fittedZoom(zoomMode, viewportWidth, viewportHeight - toolbarHeight - 20, notebookSize.width, notebookSize.height));
  const widths = $derived(tool === 'highlighter' ? [12, 24, 40] : tool === 'brush' ? [5, 10, 18] : tool === 'eraser' ? [10, 18, 30] : [2, 4, 7]);
  const tools: { id: Tool; label: string; shortcut?: string }[] = [
    { id: 'hand', label: 'Pan', shortcut: 'V' }, { id: 'lasso', label: 'Lasso', shortcut: 'L' },
    { id: 'pen', label: 'Pen', shortcut: 'P' }, { id: 'brush', label: 'Brush', shortcut: 'B' },
    { id: 'highlighter', label: 'Highlight', shortcut: 'H' }, { id: 'eraser', label: 'Eraser', shortcut: 'E' },
    { id: 'laser', label: 'Laser pointer', shortcut: 'R' }, { id: 'shape', label: 'Shapes', shortcut: 'S' },
    { id: 'image', label: 'Image' }, { id: 'text', label: 'Text', shortcut: 'T' },
    { id: 'sticky', label: 'Sticky note' }, { id: 'sticker', label: 'Stickers' }, { id: 'table', label: 'Table' }, { id: 'tape', label: 'Study tape' },
  ];
  const currentTool = $derived(tools.find(t => t.id === tool)!);
  const canUndo = $derived.by(() => { historyRevision; return history().canUndo; });
  const canRedo = $derived.by(() => { historyRevision; return history().canRedo; });
  const searchResults = $derived.by(() => {
    if (!query.trim()) return [];
    const needle = query.trim().toLowerCase();
    return notebook.pages.flatMap((p, index) => [
      ...p.texts.map(t => ({ id: t.id, text: t.text })),
      ...(p.objects || []).flatMap(o => o.kind === 'sticky' ? [{ id: o.id, text: o.text }] : o.kind === 'table' ? [{ id: o.id, text: o.cells.flat().join(' · ') }] : []),
    ].filter(item => item.text.toLowerCase().includes(needle)).map(item => ({ ...item, index })));
  });
  function history(id = page.id) { if (!histories.has(id)) histories.set(id, new PageHistory()); return histories.get(id)!; }
  function commit(next: Page) { const index = notebook.pages.findIndex(p => p.id === next.id); if (index < 0) return; next = immutablePage(next); history(next.id).record(notebook.pages[index], next); notebook.pages[index] = next; notebook.updated = Date.now(); historyRevision++; }
  async function undo() { try { await flushNativeInk(); const previous = history().undo(page); if (previous) { notebook.pages[pageIndex] = previous; notebook.updated = Date.now(); historyRevision++; } } catch (error) { onmessage(String(error)); } }
  async function redo() { try { await flushNativeInk(); const next = history().redo(page); if (next) { notebook.pages[pageIndex] = next; notebook.updated = Date.now(); historyRevision++; } } catch (error) { onmessage(String(error)); } }
  async function changePage(index: number) { selectedCount = 0; await canvasView?.scrollToPage(index); }
  async function addPage() { await flushNativeInk(); notebook.pages.push(immutablePage(blankPageFrom(page))); notebook.updated = Date.now(); changePage(notebook.pages.length - 1); }
  async function duplicatePage() {
    await flushNativeInk();
    const copy = clone(page); copy.id = uid(); [...copy.strokes, ...copy.texts, ...(copy.objects || [])].forEach(o => o.id = uid());
    notebook.pages.splice(pageIndex + 1, 0, immutablePage(copy)); notebook.updated = Date.now(); changePage(pageIndex + 1); menu = false;
  }
  async function setTemplate(template: PageTemplate, all: boolean, fitContent: boolean, keepBackground: boolean) {
    await flushNativeInk();
    const indices = all ? notebook.pages.map((_, index) => index) : [pageIndex];
    for (const index of indices) {
      const previous = notebook.pages[index];
      if (!histories.has(previous.id)) histories.set(previous.id, new PageHistory());
      const next = immutablePage(applyTemplate(previous, template, fitContent, keepBackground));
      histories.get(previous.id)!.record(previous, next);
      notebook.pages[index] = next;
    }
    notebook.updated = Date.now(); historyRevision++; paperModal = false;
    onmessage(all ? `Template applied to all ${indices.length} pages. Undo is available on each page.` : 'Page template saved. New pages will use this template.');
  }
  async function chooseTool(value: Tool) {
    await flushNativeInk();
    insertMenu = false;
    if (readOnly) readOnly = false;
    if (tool === value && ['pen', 'brush', 'highlighter', 'eraser', 'shape', 'laser'].includes(value)) { settingsModal = true; return; }
    tool = value;
    if (value === 'image') { insertPoint = null; imageInput.click(); }
  }
  async function stylusShortcut() {
    if (readOnly || preferences.stylus.shortcut === 'none' || document.querySelector('dialog[open]') || performance.now() - lastStylusShortcut < 250) return;
    lastStylusShortcut = performance.now();
    await flushNativeInk();
    canvasView?.finishInteraction();
    if (tool === 'eraser') tool = previousPenTool;
    else { previousPenTool = ['pen', 'brush', 'highlighter'].includes(tool) ? tool : 'pen'; tool = 'eraser'; }
    onmessage(tool === 'eraser' ? 'Eraser selected' : 'Pen selected');
  }
  function stylusButton(event: PointerEvent) {
    if (event.pointerType !== 'pen') return;
    const pressed = (event.buttons & 2) !== 0;
    if (pressed && !barrelHeld) stylusShortcut(); barrelHeld = pressed;
  }
  async function setZoom(value: number, anchor?: [number, number]) {
    if (!viewport || !canvasView) return;
    const rect = viewport.getBoundingClientRect();
    const ax = anchor?.[0] ?? rect.left + viewport.clientWidth / 2, ay = anchor?.[1] ?? rect.top + viewport.clientHeight / 2;
    const sheet = canvasView.sheetAt(ax, ay); if (!sheet) return;
    const old = sheet.getBoundingClientRect();
    const px = (ax - old.left) / zoom, py = (ay - old.top) / zoom;
    const revision = ++zoomRevision; customZoom = clampZoom(value); zoomMode = 'custom';
    await tick(); if (revision !== zoomRevision) return;
    const next = sheet.getBoundingClientRect();
    viewport.scrollBy(next.left + px * zoom - ax, next.top + py * zoom - ay);
  }
  function zoomBy(factor: number, anchor?: [number, number]) { void setZoom(zoom * factor, anchor); }
  async function fit(mode: 'page' | 'width') { zoomRevision++; zoomMode = mode; zoomMenu = false; await tick(); await canvasView?.scrollToPage(pageIndex); }
  function applyZoom() {
    const value = Number(zoomInput);
    if (!Number.isFinite(value) || value < 20 || value > 400) { zoomError = 'Choose a value from 20 to 400%.'; return; }
    void setZoom(value / 100); zoomMenu = false; zoomError = '';
  }
  function copySelected(cut = false) {
    if (!selectedCount || !canvasView) return;
    const clipping = canvasView.copy(); if (!clipping) return;
    clippings = [clipping, ...clippings].slice(0, 10);
    if (cut) canvasView.deleteSelection(); onmessage(cut ? 'Selection cut. Paste it on any page in this notebook.' : 'Selection copied to the notebook clipboard.');
  }
  async function pasteClipping(c = clippings[0]) { if (c) { await flushNativeInk(); readOnly = false; tool = 'lasso'; void tick().then(() => canvasView?.paste(c)); clipboardOpen = false; } }
  function addObject(o: PageObject) { const next = copyPage(page); (next.objects ??= []).push(o); commit(next); tool = 'lasso'; void tick().then(() => canvasView?.select([o.id])); }
  function beginInsert(point: Point) {
    insertPoint = point; editId = ''; textValue = ''; handwriting = false;
    if (tool === 'image') imageInput.click();
    else if (['text', 'sticky', 'sticker', 'table'].includes(tool)) {
      objectModal = tool as typeof objectModal;
      if (tool === 'sticky') textSize = 20;
      if (tool === 'table') { tableRows = 3; tableColumns = 3; tableCells = Array.from({ length: 3 }, () => Array(3).fill('')); }
    }
  }
  function editItem(id: string) {
    editId = id;
    const text = page.texts.find(t => t.id === id), o = page.objects?.find(o => o.id === id);
    if (text) { insertPoint = [text.x, text.y, .5]; objectModal = 'text'; textValue = text.text; textSize = text.size; handwriting = text.handwritten; preferences.inks.text.color = text.color; }
    else if (o?.kind === 'sticky') { insertPoint = [o.x, o.y, .5]; objectModal = 'sticky'; textValue = o.text; stickyColor = o.color; textSize = o.fontSize; }
    else if (o?.kind === 'table') { insertPoint = [o.x, o.y, .5]; objectModal = 'table'; tableCells = clone(o.cells); tableRows = o.cells.length; tableColumns = o.cells[0].length; }
  }
  function resizeTable() { tableCells = Array.from({ length: tableRows }, (_, r) => Array.from({ length: tableColumns }, (_, c) => tableCells[r]?.[c] || '')); }
  function submitObject() {
    if (!insertPoint || !objectModal) return;
    const [x, y] = insertPoint;
    if (objectModal === 'text') {
      if (!textValue.trim()) return;
      const next = copyPage(page), value = { id: editId || uid(), x, y, text: textValue.trim(), size: textSize, color: preferences.inks.text.color, handwritten: handwriting };
      if (editId) next.texts = next.texts.map(t => t.id === editId ? value : t); else next.texts.push(value); commit(next);
    } else {
      const previous = page.objects?.find(o => o.id === editId);
      const frame = previous ? { id: previous.id, x: previous.x, y: previous.y, width: previous.width, height: previous.height } : { id: uid(), x: Math.min(x, dimensions.width - 260), y: Math.min(y, dimensions.height - 220), width: 240, height: 200 };
      let object: PageObject;
      if (objectModal === 'sticky') object = { ...frame, kind: 'sticky', text: textValue, color: stickyColor, fontSize: textSize };
      else if (objectModal === 'sticker') object = { ...frame, width: 80, height: 80, kind: 'sticker', sticker, color: ink.color };
      else object = { ...frame, width: previous?.width || Math.min(dimensions.width - 40, tableColumns * 160), height: previous?.height || Math.min(dimensions.height - 40, tableRows * 65), kind: 'table', cells: clone(tableCells), color: preferences.inks.shape.color, fontSize: 18 };
      object.x = Math.max(20, Math.min(object.x, dimensions.width - object.width - 20));
      object.y = Math.max(20, Math.min(object.y, dimensions.height - object.height - 20));
      if (editId) { const next = copyPage(page); next.objects = next.objects?.map(o => o.id === editId ? object : o); commit(next); } else addObject(object);
    }
    objectModal = null; insertPoint = null; editId = '';
  }
  async function exportDocument(kind: 'pdf' | 'png') {
    menu = false; exporting = true;
    try { await flushNativeInk(); const done = kind === 'pdf' ? await exportPdf(clone(notebook), onmessage) : await exportPng(clone(page), `${notebook.title} - page ${pageIndex + 1}`); if (done) onmessage(kind === 'pdf' ? 'Your PDF is ready.' : 'Your page is ready.'); }
    catch (e) { onmessage(e instanceof Error ? e.message : String(e), true); } finally { exporting = false; }
  }
  async function importImage(file: File) {
    exporting = true;
    try { const object = await imageObject(file); object.x = (dimensions.width - object.width) / 2; if (insertPoint) { object.x = Math.min(insertPoint[0], dimensions.width - object.width); object.y = Math.min(insertPoint[1], dimensions.height - object.height); } addObject(object); onmessage('Image added. Drag it with Lasso; use − / + to resize.'); }
    catch (e) { onmessage(e instanceof Error ? e.message : String(e), true); } finally { exporting = false; insertPoint = null; }
  }
  async function jumpToResult(index: number, id: string) { readOnly = false; tool = 'lasso'; await changePage(index); canvasView?.select([id]); }
  function keyboard(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (target.matches('input, textarea, select') || target.isContentEditable || document.querySelector('dialog[open]')) return;
    if (event.ctrlKey || event.metaKey) {
      const key = event.key.toLowerCase();
      if (key === 'f') { event.preventDefault(); searchOpen = !searchOpen; }
      if (key === '0') { event.preventDefault(); void fit('page'); }
      if (key === '+' || key === '=') { event.preventDefault(); zoomBy(1.1); }
      if (key === '-') { event.preventDefault(); zoomBy(1 / 1.1); }
      if (!readOnly) {
        if (key === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
        if (key === 'y') { event.preventDefault(); redo(); }
        if (key === 'c' && selectedCount) { event.preventDefault(); copySelected(); }
        if (key === 'x' && selectedCount) { event.preventDefault(); copySelected(true); }
        if (key === 'v' && clippings.length) { event.preventDefault(); pasteClipping(); }
      } return;
    }
    if (!readOnly) { const choice = tools.find(t => t.shortcut?.toLowerCase() === event.key.toLowerCase()); if (choice) tool = choice.id; if ((event.key === 'Delete' || event.key === 'Backspace') && selectedCount) { event.preventDefault(); canvasView?.deleteSelection(); } }
    if (event.key === 'Escape') { menu = false; insertMenu = false; zoomMenu = false; searchOpen = false; }
  }
  function closePopovers(event: PointerEvent) { const target = event.target as HTMLElement; if (!target.closest('.zoom-control')) zoomMenu = false; if (!target.closest('.notebook-options')) menu = false; if (!target.closest('.insert-options')) insertMenu = false; }
  function recordPosition() {
    if (!positionReady) return;
    const spot = canvasView?.viewPosition();
    if (spot) lastPosition = { ...spot, zoomMode, zoom };
    clearTimeout(positionTimer);
    positionTimer = setTimeout(flushPosition, 200);
  }
  function flushPosition() {
    clearTimeout(positionTimer);
    if (!positionReady) return;
    const spot = viewport?.isConnected ? canvasView?.viewPosition() : null;
    if (spot) lastPosition = { ...spot, zoomMode, zoom };
    if (lastPosition) saveNotebookPosition(notebook.id, lastPosition);
  }
  async function back() { try { await flushNativeInk(); flushPosition(); onback(); } catch (error) { onmessage(String(error)); } }
  $effect(() => { zoom; zoomMode; if (positionReady) void tick().then(() => untrack(recordPosition)); });
  onMount(() => {
    let mounted = true;
    const saved = loadNotebookPosition(notebook.id);
    if (saved) { zoomMode = saved.zoomMode; customZoom = saved.zoom; }
    window.addEventListener('notetaker-stylus-shortcut', stylusShortcut);
    const observer = new ResizeObserver(() => { viewportWidth = viewport.clientWidth; viewportHeight = viewport.clientHeight; toolbarHeight = toolbarDock.offsetHeight || 108; }); observer.observe(viewport); observer.observe(toolbarDock);
    viewportWidth = viewport.clientWidth; viewportHeight = viewport.clientHeight;
    void tick().then(async () => {
      if (!mounted) return;
      if (saved) await canvasView?.restorePosition(saved);
      if (!mounted) return;
      positionReady = true; recordPosition();
    });
    const wheel = (event: WheelEvent) => { if (event.ctrlKey) { event.preventDefault(); zoomBy(Math.exp(-event.deltaY * .002), [event.clientX, event.clientY]); } };
    viewport.addEventListener('wheel', wheel, { passive: false });
    viewport.addEventListener('scroll', recordPosition, { passive: true });
    const hidden = () => { if (document.visibilityState === 'hidden') flushPosition(); };
    document.addEventListener('visibilitychange', hidden); window.addEventListener('pagehide', flushPosition);
    return () => {
      mounted = false; flushPosition(); positionReady = false;
      observer.disconnect(); viewport.removeEventListener('wheel', wheel); viewport.removeEventListener('scroll', recordPosition);
      document.removeEventListener('visibilitychange', hidden); window.removeEventListener('pagehide', flushPosition);
      window.removeEventListener('notetaker-stylus-shortcut', stylusShortcut);
    };
  });
</script>

<svelte:window onkeydown={keyboard} onpointerdown={event => { closePopovers(event); stylusButton(event); }} onpointermove={stylusButton} onpointerup={stylusButton}/>
<div class="editor-shell tablet-editor floating-editor" class:toolbar-bottom={preferences.toolbarPosition === 'bottom'} style:--toolbar-clearance={toolbarHeight + 20 + 'px'}>
  <div class="toolbar-dock" bind:this={toolbarDock}>
    <div class="toolbar-row">
      <nav class="toolbar-capsule navigation-capsule" aria-label="Notebook controls">
        <button class="icon-button" aria-label="Back to notebooks" onclick={back}><Icon name="arrow" size={24}/></button>
        <button class="icon-button" class:pressed={showPages} aria-label="Toggle page navigator" aria-pressed={showPages} onclick={() => showPages = !showPages}><Icon name="grid" size={23}/></button>
        <button class="icon-button" aria-label="Add page" onclick={addPage}><Icon name="plus" size={24}/></button>
        <button class="icon-button" class:pressed={searchOpen} aria-label="Search this notebook" aria-expanded={searchOpen} onclick={() => searchOpen = !searchOpen}><Icon name="search" size={22}/></button>
        <button class="icon-button" aria-label="Notebook clipboard" onclick={() => clipboardOpen = true}><Icon name="paste" size={22}/></button>
      </nav>
      <div class="toolbar-capsule drawing-toolbar" role="toolbar" aria-label="Drawing tools">
        {#if !collapsed && !readOnly}
          <div class="history-tools"><button class="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onclick={undo}><Icon name="undo" size={23}/></button><button class="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onclick={redo}><Icon name="redo" size={23}/></button></div>
          <span class="divider"></span>
          <div class="main-tools">{#each tools as item, index}<button class="tool-button" class:insert-tool={index >= 8} class:active={tool === item.id} aria-label={item.label} aria-pressed={tool === item.id} title={item.label + (item.shortcut ? ' (' + item.shortcut + ')' : '')} onclick={() => chooseTool(item.id)}><Icon name={item.id} size={23}/><span>{item.label}</span></button>{/each}</div>
          <div class="insert-options">
            <button class="icon-button" class:pressed={tools.slice(8).some(item => item.id === tool)} aria-label="Insert tools" aria-expanded={insertMenu} title="Images, text and page objects" onclick={() => insertMenu = !insertMenu}><Icon name={tools.slice(8).some(item => item.id === tool) ? tool : 'plus'} size={23}/></button>
            {#if insertMenu}<div class="insert-menu" role="group" aria-label="Insert on page">{#each tools.slice(8) as item}<button class:chosen={tool === item.id} aria-label={'Insert ' + item.label.toLowerCase()} onclick={() => chooseTool(item.id)}><Icon name={item.id} size={21}/><span>{item.label}</span></button>{/each}</div>{/if}
          </div>
          <span class="divider"></span>
        {:else}<span class="collapsed-tool"><Icon name={readOnly ? 'eye' : tool} size={22}/>{readOnly ? 'Reading mode' : currentTool.label}</span>{/if}
        <button class="icon-button collapse-button" aria-label={collapsed ? 'Expand toolbar' : 'Collapse toolbar'} aria-expanded={!collapsed} onclick={() => collapsed = !collapsed}><Icon name={collapsed ? 'down' : 'up'} size={21}/></button>
      </div>
      <div class="toolbar-capsule mode-capsule">
        <button class="icon-button" class:pressed={readOnly} aria-label="Reading mode" aria-pressed={readOnly} title="Reading mode" onclick={() => { readOnly = !readOnly; selectedCount = 0; }}><Icon name="eye" size={24}/></button>
        <ThemeButton/>
        <div class="notebook-options">
          <button class="icon-button" class:pressed={menu} aria-label="Notebook options" aria-expanded={menu} onclick={() => menu = !menu}><Icon name="more" size={24}/></button>
          {#if menu}<div class="editor-menu">
            <button class="notebook-menu-title" aria-label="Rename notebook" onclick={() => { title = notebook.title; renameModal = true; menu = false; }}><Icon name="book" size={18}/><span>{notebook.title}</span></button>
            <button aria-label="Favorite notebook" aria-pressed={notebook.favorite} onclick={() => notebook.favorite = !notebook.favorite}><Icon name="star" size={18}/>{notebook.favorite ? 'Remove from favorites' : 'Add to favorites'}</button>
            <button onclick={() => { clipboardOpen = true; menu = false; }}><Icon name="paste" size={18}/>Notebook clipboard</button>
            <button onclick={() => { paperModal = true; menu = false; }}><Icon name="palette" size={18}/>Page template</button>
            <button onclick={duplicatePage}><Icon name="copy" size={18}/>Duplicate this page</button>
            <button onclick={() => { settingsModal = true; menu = false; }}><Icon name="sliders" size={18}/>Tools & appearance</button>
            <button disabled={exporting} onclick={() => exportDocument('pdf')}><Icon name="export" size={18}/>Export notebook as PDF</button>
            <button disabled={exporting} onclick={() => exportDocument('png')}><Icon name="image" size={18}/>Export this page as PNG</button>
            <button onclick={() => { shortcutsModal = true; menu = false; }}><Icon name="help" size={18}/>Tips & shortcuts</button>
          </div>{/if}
        </div>
      </div>
    </div>
    {#if !collapsed && !readOnly}
      <div class="quick-controls-wrap"><div class="tool-options quick-controls" role="toolbar" aria-label="Tool settings">
        {#if tool === 'hand'}<span class="tool-hint"><Icon name="hand" size={19}/>Drag to pan · Pinch to zoom</span>
        {:else if tool === 'lasso'}
          <span class="tool-hint">{selectedCount ? selectedCount + ' selected' : 'Circle ink · Tap an object'}</span>
          {#if selectedCount}
            <button class="icon-button" aria-label="Copy selection" onclick={() => copySelected()}><Icon name="copy" size={20}/></button>
            <button class="icon-button" aria-label="Cut selection" onclick={() => copySelected(true)}><Icon name="eraser" size={20}/></button>
            <button class="icon-button" aria-label="Duplicate selection" onclick={() => { const c = canvasView?.copy(); if (c) canvasView?.paste(c); }}><Icon name="pages" size={20}/></button>
            <button class="icon-button" aria-label="Shrink selection" onclick={() => canvasView?.resizeSelection(.9)}><Icon name="minus" size={20}/></button>
            <button class="icon-button" aria-label="Enlarge selection" onclick={() => canvasView?.resizeSelection(1.1)}><Icon name="plus" size={20}/></button>
            <button class="text-button" onclick={() => canvasView?.editSelection()}>Edit</button>
            <button class="icon-button danger" aria-label="Delete selection" onclick={() => canvasView?.deleteSelection()}><Icon name="trash" size={20}/></button>
          {/if}
          {#if clippings.length}<button class="icon-button" aria-label="Paste selection" onclick={() => pasteClipping()}><Icon name="paste" size={20}/></button>{/if}
        {:else if ['image', 'sticky', 'sticker', 'table', 'text', 'tape'].includes(tool)}
          <span class="tool-hint"><Icon name={tool} size={20}/>{tool === 'image' ? 'Insert an image on this page' : tool === 'tape' ? 'Drag to hide an answer · Tap with Pan to reveal' : 'Tap the page to add ' + (tool === 'sticky' ? 'a sticky note' : tool === 'sticker' ? 'a sticker' : tool === 'table' ? 'a table' : 'text')}</span>
          {#if tool === 'image'}<button class="text-button" disabled={exporting} onclick={() => imageInput.click()}>Choose image</button>{/if}
        {:else}
          {#if tool === 'shape'}<div class="shape-options">{#each ['rectangle', 'ellipse', 'line', 'triangle', 'arrow'] as s}<button class="icon-button" class:pressed={shape === s} aria-label={'Draw ' + s} onclick={() => shape = s as Shape}><Icon name={s === 'arrow' ? 'arrowshape' : s} size={21}/></button>{/each}</div><span class="divider"></span>{/if}
          <div class="nib-indicator"><Icon name={tool === 'eraser' ? 'eraser' : tool === 'laser' ? 'laser' : 'brush'} size={25}/></div>
          <div class="width-options">{#each widths as width}<button class:chosen={ink.size === width} aria-label={'Stroke width ' + width} aria-pressed={ink.size === width} onclick={() => ink.size = width}><span style:width="27px" style:height={Math.min(width / (tool === 'highlighter' ? 5 : 1), 9) + 'px'}></span></button>{/each}</div>
          <span class="divider"></span>
          {#if tool !== 'eraser'}<div class="colour-options">{#each preferences.palette as c}<button class="colour-dot" class:chosen={ink.color === c} style:--swatch={c} aria-label={'Ink ' + c} aria-pressed={ink.color === c} onclick={() => ink.color = c}></button>{/each}<label class="custom-colour" title="Custom ink colour"><Icon name="plus" size={21}/><input type="color" aria-label="Custom ink color" bind:value={ink.color}/></label></div>
          {:else}<select class="compact-select" aria-label="Eraser mode" bind:value={eraseMode}><option value="stroke">Whole stroke</option><option value="partial">Partial erase</option></select>{/if}
        {/if}
        <span class="divider"></span><button class="icon-button" aria-label="Tool settings" title="Tools & appearance" onclick={() => settingsModal = true}><Icon name="sliders" size={23}/></button>
      </div></div>
    {/if}
  </div>
  {#if searchOpen}<div class="notebook-search"><label class="search-field"><Icon name="search" size={20}/><input aria-label="Find text on pages" placeholder="Find text, sticky notes or table cells" bind:value={query}/></label><span>{query.trim() ? searchResults.length + ' results' : 'Typed text only'}</span><button class="icon-button" aria-label="Close notebook search" onclick={() => searchOpen = false}><Icon name="close" size={20}/></button>
    {#if query.trim()}<div class="search-results">{#each searchResults as result}<button onclick={() => jumpToResult(result.index, result.id)}><span>Page {result.index + 1}</span><p>{result.text}</p></button>{:else}<p>No matching text. Handwriting and imported PDF backgrounds are not searchable yet.</p>{/each}</div>{/if}
  </div>{/if}
  <div class="editor-body">
    {#if showPages}<aside class="page-sidebar" aria-label="Pages"><div class="page-sidebar-heading"><span>Pages</span><span>{notebook.pages.length}</span></div><div class="page-list">{#each notebook.pages as p, index (p.id)}<button class="page-thumbnail" class:current={index === pageIndex} aria-label={'Go to page ' + (index + 1)} aria-pressed={index === pageIndex} onclick={() => changePage(index)}><PagePreview page={p}/><span>{String(index + 1).padStart(2, '0')}</span></button>{/each}<button class="add-page-thumbnail" onclick={addPage}><Icon name="plus" size={24}/><span>Add page</span></button></div></aside>{/if}
    <div class="canvas-viewport" bind:this={viewport}>
      <NotebookPages bind:this={canvasView} pages={notebook.pages} bind:pageIndex {viewport} {topInset} {tool} {ink} {shape} {filled}
        stylusOnly={preferences.stylusOnly} {readOnly} {zoom} dimmed={isDark() && preferences.dimPaper} {eraseMode} {eraseTarget}
        stylus={preferences.stylus}
        onchange={commit} oninsert={beginInsert} onedit={editItem} onpan={(dx, dy) => viewport.scrollBy(-dx, -dy)}
        onzoom={zoomBy} onselect={count => selectedCount = count}/>
    </div>
  </div>
  <footer class="editor-footer">
    <div class="page-stepper"><button class="page-count" aria-label="Show pages" onclick={() => showPages = !showPages}>Page <strong>{pageIndex + 1}</strong><span> / {notebook.pages.length}</span></button></div>
    <button class="document-title footer-document-title" title={notebook.title + ' · ' + saveState} onclick={() => { title = notebook.title; renameModal = true; }}><span class="status-dot" aria-hidden="true"></span><span>{notebook.title}</span><Icon name="down" size={14}/></button>
    <button class="page-template-button" aria-label="Page template" title="Page template" onclick={() => paperModal = true}><Icon name="palette" size={19}/><span>{PAPER_LABELS[page.paper]}</span></button>
    <button class="input-mode" class:pressed={preferences.stylusOnly} aria-label="Stylus only mode" aria-pressed={preferences.stylusOnly} onclick={() => preferences.stylusOnly = !preferences.stylusOnly}><Icon name="pen" size={17}/><span>{preferences.stylusOnly ? 'Stylus only' : 'Pen & touch'}</span></button>
    <div class="zoom-control">
      <button class="icon-button" aria-label="Zoom out" disabled={zoom <= .2} onclick={() => zoomBy(1 / 1.1)}><Icon name="minus" size={19}/></button>
      <button class="zoom-percent" aria-label="Zoom options" aria-expanded={zoomMenu} onclick={() => { zoomMenu = !zoomMenu; zoomInput = String(Math.round(zoom * 100)); zoomError = ''; }}><span>{zoomMode === 'page' ? 'Fit page' : zoomMode === 'width' ? 'Fit width' : ''}</span><strong>{Math.round(zoom * 100)}%</strong><Icon name="down" size={14}/></button>
      <button class="icon-button" aria-label="Zoom in" disabled={zoom >= 4} onclick={() => zoomBy(1.1)}><Icon name="plus" size={19}/></button>
      <button class="icon-button fit-button" aria-label="Fit page to screen" onclick={() => fit('page')}><Icon name="expand" size={20}/></button>
      {#if zoomMenu}<div class="zoom-menu" role="dialog" aria-label="Zoom options">
        <div class="popover-title">Page zoom <span>{Math.round(zoom * 100)}%</span></div>
        <button class:chosen={zoomMode === 'page'} onclick={() => fit('page')}><Icon name="expand" size={19}/><span>Fit page to screen</span>{#if zoomMode === 'page'}<Icon name="check" size={18}/>{/if}</button>
        <button class:chosen={zoomMode === 'width'} onclick={() => fit('width')}><Icon name="width" size={19}/><span>Fit width</span>{#if zoomMode === 'width'}<Icon name="check" size={18}/>{/if}</button>
        <div class="zoom-presets">{#each ZOOM_PRESETS as percent}<button class:chosen={zoomMode === 'custom' && Math.round(zoom * 100) === percent} onclick={() => { void setZoom(percent / 100); zoomMenu = false; }}>{percent}%</button>{/each}</div>
        <label class="zoom-slider-label">Zoom<input type="range" aria-label="Zoom percentage" min="20" max="400" step="5" value={Math.round(zoom * 100)} oninput={e => { void setZoom(Number(e.currentTarget.value) / 100); zoomInput = e.currentTarget.value; }}/></label>
        <form class="custom-zoom-form" onsubmit={e => { e.preventDefault(); applyZoom(); }}><label>Custom<input aria-label="Custom zoom percentage" type="number" min="20" max="400" step="1" bind:value={zoomInput}/><span>%</span></label><button type="submit">Apply</button></form>
        {#if zoomError}<p class="zoom-error">{zoomError}</p>{/if}<p class="zoom-help">Pinch with two fingers to zoom. 100% = actual canvas size.</p>
      </div>{/if}
    </div>
  </footer>
</div>
<input bind:this={imageInput} type="file" class="hidden-input" accept="image/png,image/jpeg,image/webp" aria-label="Add image" onchange={e => { const file = e.currentTarget.files?.[0]; if (file) void importImage(file); e.currentTarget.value = ''; }}/>
{#if paperModal}<TemplatePicker {page} pageCount={notebook.pages.length} onclose={() => paperModal = false} onapply={setTemplate}/>{/if}
{#if renameModal}<Modal title="Notebook name" onclose={() => renameModal = false}><form onsubmit={e => { e.preventDefault(); notebook.title = title.trim() || 'Untitled notebook'; notebook.updated = Date.now(); renameModal = false; }}><label class="field-label">Name<input class="form-input" bind:value={title} maxlength="120" required/></label><button class="primary-button full-width" type="submit">Save name</button></form></Modal>{/if}
{#if objectModal}<Modal title={objectModal === 'text' ? 'A thought in words' : objectModal === 'sticky' ? 'Sticky note' : objectModal === 'table' ? 'Table' : 'Choose a sticker'} onclose={() => { objectModal = null; editId = ''; }}><form onsubmit={e => { e.preventDefault(); submitObject(); }}>
  {#if objectModal === 'text' || objectModal === 'sticky'}<label class="field-label">Text<textarea class="form-input" rows="4" bind:value={textValue} placeholder="Write what's on your mind…" maxlength="5000" required={objectModal === 'text'}></textarea></label><div class="text-format-options"><label>Size<select class="form-input" bind:value={textSize}>{#each [18, 20, 24, 28, 36, 48, 64] as s}<option value={s}>{s} px</option>{/each}</select></label>{#if objectModal === 'text'}<label class="checkbox-label"><input type="checkbox" bind:checked={handwriting}/>Handwritten font</label><label class="inline-color-label">Colour<input type="color" aria-label="Text colour" bind:value={preferences.inks.text.color}/></label>{/if}</div>{#if objectModal === 'sticky'}<div class="page-colours">{#each ['#ffeca1', '#ffc6cf', '#cdeacb', '#c8e8ff', '#e3d2ff'] as c}<button type="button" style:background={c} class:chosen={stickyColor === c} aria-label={'Sticky colour ' + c} onclick={() => stickyColor = c}></button>{/each}</div>{/if}
  {:else if objectModal === 'sticker'}<div class="sticker-picker">{#each STICKERS as value}<button type="button" class:chosen={sticker === value} aria-label={'Sticker ' + value} onclick={() => sticker = value}><span>{({star:'⭐',heart:'♥',check:'✓',flag:'⚑',lightbulb:'💡',flower:'✿',smile:'☺',bookmark:'▰'})[value]}</span><small>{value}</small></button>{/each}</div><label class="field-label">Sticker colour<input type="color" aria-label="Sticker colour" bind:value={ink.color}/></label>
  {:else}<div class="table-dimensions"><label>Rows<select class="form-input" bind:value={tableRows} onchange={resizeTable}>{#each [2,3,4,5,6,8,10,12] as n}<option value={n}>{n}</option>{/each}</select></label><label>Columns<select class="form-input" bind:value={tableColumns} onchange={resizeTable}>{#each [2,3,4,5,6,8] as n}<option value={n}>{n}</option>{/each}</select></label></div><p class="fine-print">The first row is the header. Tap a table with the Table tool to edit it.</p><div class="table-edit-grid" style:grid-template-columns={'repeat(' + tableColumns + ', minmax(90px, 1fr))'}>{#each tableCells as row, r}{#each row as _, c}<input class="form-input" aria-label={'Row ' + (r + 1) + ' column ' + (c + 1)} placeholder={r === 0 ? 'Heading' : 'Cell'} bind:value={tableCells[r][c]} maxlength="200"/>{/each}{/each}</div>{/if}
  <button class="primary-button full-width" type="submit">{editId ? 'Save changes' : 'Add to page'}</button>
</form></Modal>{/if}
{#if settingsModal}<Modal title="Tools & appearance" onclose={() => settingsModal = false}>
  <div class="settings-section"><h3>Stylus</h3>
    {#if hasNativeInk()}
      <label class="checkbox-label"><input type="checkbox" bind:checked={preferences.nativeInk}/>Native ink (experimental)</label>
      <p class="fine-print">A faster Android writing path for the round Pen at full opacity. It uses its own smoothing and keeps finished strokes editable. Other tips, translucent ink, and dimmed paper use standard ink.</p>
    {/if}
    <label class="checkbox-label"><input type="checkbox" bind:checked={preferences.stylusOnly}/>Stylus writes; fingers pan</label>
    <label class="range-field">Stabilization<strong>{Math.round(preferences.stylus.stabilization * 100)}%</strong><input type="range" aria-label="Stylus stabilization" min="0" max="1" step=".05" bind:value={preferences.stylus.stabilization}/></label>
    <p class="fine-print">Lower follows the pen more closely. Higher steadies small hand movements.</p>
    <label class="checkbox-label"><input type="checkbox" bind:checked={preferences.stylus.pressureEnabled}/>Use pressure for stroke width</label>
    <label class="range-field">Pressure response<strong>{preferences.stylus.pressureResponse.toFixed(1)}×</strong><input type="range" aria-label="Stylus pressure response" min=".5" max="2" step=".1" disabled={!preferences.stylus.pressureEnabled} bind:value={preferences.stylus.pressureResponse}/></label>
    <p class="fine-print">Higher makes light pressure produce wider ink. Turn pressure off for an even width.</p>
    <label class="range-field">Minimum contact pressure<strong>{Math.round(preferences.stylus.minimumPressure * 100)}%</strong><input type="range" aria-label="Minimum stylus pressure" min="0" max=".1" step=".01" bind:value={preferences.stylus.minimumPressure}/></label>
    <p class="fine-print">Raise only if the pen leaves unwanted marks. A higher value may miss very light strokes.</p>
    <label class="field-label">Stylus shortcut<select class="form-input" value={preferences.stylus.shortcut} onchange={event => preferences.stylus.shortcut = event.currentTarget.value === 'none' ? 'none' : 'eraser'}><option value="eraser">Switch between pen and eraser</option><option value="none">Off</option></select></label>
    <p class="fine-print">Uses the stylus button or double-tap signal when the tablet makes it available to this app.</p>
    <button class="secondary-button full-width" onclick={() => { settingsModal = false; calibrationOpen = true; }}><Icon name="pen" size={18}/>Test & adjust stylus</button>
  </div>
  <div class="settings-section"><h3>Appearance</h3><div class="segmented-control">{#each ['light','dark','system'] as value}<button class:chosen={preferences.theme === value} onclick={() => preferences.theme = value as typeof preferences.theme}>{value}</button>{/each}</div><label class="checkbox-label"><input type="checkbox" bind:checked={preferences.dimPaper}/>Dim paper in dark mode</label><label class="field-label">Toolbar position<select class="form-input" bind:value={preferences.toolbarPosition}><option value="top">Top</option><option value="bottom">Bottom</option></select></label></div>
  <div class="settings-section"><h3>{currentTool.label} settings</h3>
    {#if ['pen','brush','highlighter','shape','laser'].includes(tool)}<label class="field-label">Colour<input type="color" aria-label="Tool colour" bind:value={ink.color}/></label>{/if}
    {#if ['pen','brush','highlighter','shape','laser','eraser'].includes(tool)}<label class="range-field">Width <strong>{ink.size} px</strong><input type="range" aria-label="Tool width" min="1" max={tool === 'highlighter' || tool === 'eraser' ? 60 : 30} step="1" bind:value={ink.size}/></label>{/if}
    {#if ['pen','brush','highlighter','shape'].includes(tool)}<label class="range-field">Opacity <strong>{Math.round(ink.opacity * 100)}%</strong><input type="range" aria-label="Ink opacity" min=".1" max="1" step=".05" bind:value={ink.opacity}/></label>{/if}
    {#if ['pen','brush'].includes(tool)}<label class="range-field">Smoothing<strong>{Math.round(ink.smoothing * 100)}%</strong><input type="range" aria-label="Ink smoothing" min="0" max="1" step=".05" bind:value={ink.smoothing}/></label><label class="field-label">Pen tip<select class="form-input" bind:value={ink.nib}><option value="round">Round</option><option value="calligraphy">Calligraphy</option></select></label>{/if}
    {#if tool === 'shape'}<label class="checkbox-label"><input type="checkbox" bind:checked={filled}/>Fill shapes</label>{/if}
    {#if tool === 'eraser'}<label class="field-label">Erase<select class="form-input" bind:value={eraseMode}><option value="stroke">Whole stroke / object</option><option value="partial">Partial freehand ink</option></select></label><label class="field-label">Affect<select class="form-input" bind:value={eraseTarget}><option value="ink">Ink & shapes</option><option value="highlighter">Highlighter only</option><option value="all">All objects</option></select></label>{/if}
    {#if ['hand','lasso','text','image','sticky','sticker','table','tape'].includes(tool)}<p class="fine-print">Select Pen, Brush, Highlighter, Eraser or Shapes to customize its settings. Each tool remembers its own colour and width.</p>{/if}
  </div><div class="settings-section"><h3>Quick colours</h3><div class="palette-edit">{#each preferences.palette as _, i}<input type="color" aria-label={'Quick colour ' + (i + 1)} bind:value={preferences.palette[i]}/>{/each}</div><p class="fine-print">Tap a colour to change that toolbar preset.</p></div><button class="primary-button full-width" onclick={() => settingsModal = false}>Done</button>
</Modal>{/if}
{#if calibrationOpen}<StylusCalibration onclose={() => { calibrationOpen = false; settingsModal = true; }}/>{/if}
{#if clipboardOpen}<Modal title="Notebook clipboard" onclose={() => clipboardOpen = false}><p class="modal-description">Your last 10 selections, kept while this notebook is open.</p>{#if clippings.length}<div class="clipboard-list">{#each clippings as clipping, i}<button class="secondary-button full-width" onclick={() => pasteClipping(clipping)}><Icon name="paste" size={19}/>Paste selection {i + 1}<span>{clipping.strokes.length + clipping.texts.length + clipping.objects.length} objects</span></button>{/each}</div>{:else}<div class="empty-state"><Icon name="lasso" size={36}/><h2>Keep an idea close</h2><p>Select with Lasso, then tap Copy or Cut.</p></div>{/if}</Modal>{/if}
{#if shortcutsModal}<Modal title="A few little tips" onclose={() => shortcutsModal = false}><div class="tips"><p><strong>Your toolbar.</strong> Swipe the tool row on narrower screens. Tap an active pen twice for its settings. Collapse the toolbar or dock it at the bottom.</p><p><strong>Write naturally.</strong> Pen and Brush respond to stylus pressure. Select a calligraphy tip for a broad diagonal nib.</p><p><strong>Move an idea.</strong> Circle strokes with Lasso, or tap an image, table or sticky note. Drag to move; use − / + to resize. Copy, cut and paste across pages.</p><p><strong>Study and present.</strong> Laser strokes fade without saving. Draw study tape over an answer, then tap it with Pan or in Reading mode to reveal it.</p><p><strong>Keyboard.</strong> P pen · B brush · H highlight · E erase · L lasso · S shapes · T text · R laser · V pan. Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+C/X/V selection · Ctrl+F search · Ctrl+0 fit page.</p></div></Modal>{/if}
