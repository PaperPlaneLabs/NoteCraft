<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { SvelteSet } from 'svelte/reactivity';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import PagePreview from './PagePreview.svelte';
  import NotebookPages from './NotebookPages.svelte';
  import TemplatePicker from './TemplatePicker.svelte';
  import StylusCalibration from './StylusCalibration.svelte';
  import { recolorTargets, type RecolorTarget } from './recolor';
  import WritingSettings from './WritingSettings.svelte';
  import { uid, clone, copyPage, immutablePage, MAX_SECTION_NAME_LENGTH, PageHistory, STICKERS, type Notebook, type Page, type Point, type Tool, type Shape, type PageObject } from './model';
  import { insertSection, movePagesToSection, removeSection, reorderSection, sectionRanges } from './notebook-sections';
  import { pageDimensions, blankPageFrom, applyTemplate, type PageTemplate } from './templates';
  import { exportPdf, exportPng, imageObject } from './files';
  import { preferences, inkFor, isDark } from './preferences.svelte';
  import { clampZoom, fittedZoom, ZOOM_PRESETS, type ZoomMode } from './zoom';
  import type { Clipping } from './selection';
  import { loadNotebookPosition, saveNotebookPosition, type NotebookPosition, type PagePosition } from './notebook-position';
  import { flushNativeInk } from './native-ink';
  import { SMILEYS, SMILEY_COLOR, SMILEY_FACE, SMILEY_OUTLINE } from './smileys';

  let { notebook = $bindable(), onback, saveState, onmessage }:
    { notebook: Notebook; onback: () => void; saveState: string; onmessage: (message: string, error?: boolean) => void } = $props();
  let pageIndex = $state(0), tool = $state<Tool>('pen'), shape = $state<Shape>('rectangle'), filled = $state(false);
  let showPages = $state(false), readOnly = $state(false), collapsed = $state(false), selectedCount = $state(0);
  const sections = $derived(sectionRanges(notebook.pages.length, notebook.sections ?? []));
  const activeSection = $derived(sections.find(section => pageIndex >= section.start && pageIndex < section.end));
  const unsectionedCount = $derived(sections[0]?.start ?? notebook.pages.length);
  const collapsedSections = new SvelteSet<string>();
  const selectedPages = new SvelteSet<string>();
  let selectingPages = $state(false);
  let sectionDialog = $state<'create' | 'edit' | 'move' | null>(null);
  let sectionId = $state(''), sectionName = $state(''), startSectionAtPage = $state(false);
  let changingPageOrder = $state(false);
  const editingSectionIndex = $derived(sections.findIndex(section => section.id === sectionId));
  let zoomMode = $state<ZoomMode>('width'), customZoom = $state(1), viewportWidth = $state(900), viewportHeight = $state(700);
  let zoomMenu = $state(false), zoomInput = $state('100'), zoomError = $state(''), zoomLocked = $state(false);
  let menu = $state(false), paperModal = $state(false), renameModal = $state(false), shortcutsModal = $state(false), settingsModal = $state(false);
  let toolsMenu = $state(false), toolbarHeight = $state(108);
  let calibrationOpen = $state(false);
  let settingsSection = $state<'tool' | 'stylus' | 'workspace'>('tool');
  let searchOpen = $state(false), query = $state(''), clipboardOpen = $state(false), clippings = $state<Clipping[]>([]);
  let bookmarkPageId = $state(''), bookmarkName = $state('');
  let bookmarkPress: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | undefined;
  let skipPageClick = '';
  const bookmarkPage = $derived(notebook.pages.find(p => p.id === bookmarkPageId));
  let title = $state(''), insertPoint = $state<Point | null>(null), editId = $state(''), objectModal = $state<'text' | 'sticky' | 'sticker' | 'table' | null>(null);
  let textValue = $state(''), textSize = $state(28), handwriting = $state(false), stickyColor = $state('#ffeca1'), sticker = $state<typeof STICKERS[number]>('star');
  let smileyPicker = $state(false), smiley = $state<typeof SMILEYS[number]>(SMILEYS[0]);
  let previousTool: Tool = 'pen';
  let tableRows = $state(3), tableColumns = $state(3), tableCells = $state<string[][]>([]);
  let recolorTarget = $state<RecolorTarget>('all');
  let exporting = $state(false), historyRevision = $state(0), eraseMode = $state<'stroke' | 'partial'>('stroke'), eraseTarget = $state<'ink' | 'highlighter' | 'all'>('ink');
  let viewport = $state<HTMLDivElement>(null!);
  let toolbarDock: HTMLDivElement;
  let toolStrip = $state<HTMLDivElement>();
  let toolsMenuButton = $state<HTMLButtonElement>();
  let imageInput: HTMLInputElement;
  let canvasView = $state<{
    deleteSelection: () => void; copy: () => Clipping | undefined; paste: (c: Clipping) => void;
    resizeSelection: (factor: number) => void; editSelection: () => void; select: (ids: string[]) => void;
    finishInteraction: () => void;
    viewPosition: () => PagePosition | null; restorePosition: (position: PagePosition) => Promise<void>;
    scrollToPage: (index: number) => Promise<void>; sheetAt: (x: number, y: number) => HTMLDivElement | undefined;
  }>();
  let zoomRevision = 0;
  let zoomFrame = 0;
  let queuedZoom: { factor: number; anchor?: [number, number]; pan: [number, number] } | null = null;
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
  const widths = $derived(tool === 'highlighter' ? [12, 24, 40] : tool === 'brush' ? [5, 10, 18] : ['eraser', 'recolor'].includes(tool) ? [10, 18, 30] : [2, 4, 7]);
  const tools: { id: Tool; label: string; shortcut?: string }[] = [
    { id: 'hand', label: 'Pan', shortcut: 'V' }, { id: 'lasso', label: 'Lasso', shortcut: 'L' },
    { id: 'pen', label: 'Pen', shortcut: 'P' }, { id: 'brush', label: 'Brush', shortcut: 'B' },
    { id: 'highlighter', label: 'Highlight', shortcut: 'H' }, { id: 'eraser', label: 'Eraser', shortcut: 'E' },
    { id: 'laser', label: 'Laser pointer', shortcut: 'R' }, { id: 'shape', label: 'Shapes', shortcut: 'S' },
    { id: 'recolor', label: 'Change colour', shortcut: 'C' },
    { id: 'image', label: 'Image' }, { id: 'text', label: 'Text', shortcut: 'T' },
    { id: 'sticky', label: 'Sticky note' }, { id: 'sticker', label: 'Stickers' }, { id: 'smiley', label: 'Smileys' },
    { id: 'table', label: 'Table' }, { id: 'tape', label: 'Study tape' },
  ];
  const currentTool = $derived(tools.find(t => t.id === tool)!);
  const eraserTargetLabel = $derived(eraseTarget === 'all' ? 'All objects' : eraseTarget === 'highlighter' ? 'Highlighter' : 'Ink & shapes');
  $effect(() => {
    tool;
    if (!toolStrip) return;
    const strip = toolStrip;
    untrack(() => {
      const selected = strip.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      if (!selected?.getClientRects().length) return;
      const item = selected.getBoundingClientRect(), visible = strip.getBoundingClientRect();
      if (item.left < visible.left) strip.scrollLeft += item.left - visible.left;
      else if (item.right > visible.right) strip.scrollLeft += item.right - visible.right;
    });
  });
  const canUndo = $derived.by(() => { historyRevision; return history().canUndo; });
  const canRedo = $derived.by(() => { historyRevision; return history().canRedo; });
  type SearchResult = { text: string; index: number } & ({ id: string } | { pdfY: number });
  const searchResults = $derived.by((): SearchResult[] => {
    if (!query.trim()) return [];
    const needle = query.trim().toLowerCase();
    return notebook.pages.flatMap((p, index) => ([
      ...p.texts.map(t => ({ id: t.id, text: t.text })),
      ...(p.objects || []).flatMap(o => o.kind === 'sticky' ? [{ id: o.id, text: o.text }] : o.kind === 'table' ? [{ id: o.id, text: o.cells.flat().join(' · ') }] : []),
      ...(p.pdfText || []).map(line => ({ pdfY: line.y, text: line.text })),
    ]).filter(item => item.text.toLowerCase().includes(needle)).map(item => ({ ...item, index }))).slice(0, 200);
  });
  function history(id = page.id) { if (!histories.has(id)) histories.set(id, new PageHistory()); return histories.get(id)!; }
  function commit(next: Page) { const index = notebook.pages.findIndex(p => p.id === next.id); if (index < 0) return; next = immutablePage(next); history(next.id).record(notebook.pages[index], next); notebook.pages[index] = next; notebook.updated = Date.now(); historyRevision++; }
  async function undo() { try { await flushNativeInk(); const previous = history().undo(page); if (previous) { notebook.pages[pageIndex] = previous; notebook.updated = Date.now(); historyRevision++; } } catch (error) { onmessage(String(error)); } }
  async function redo() { try { await flushNativeInk(); const next = history().redo(page); if (next) { notebook.pages[pageIndex] = next; notebook.updated = Date.now(); historyRevision++; } } catch (error) { onmessage(String(error)); } }
  async function changePage(index: number) { selectedCount = 0; await canvasView?.scrollToPage(index); }
  function editBookmark(id: string) {
    const target = notebook.pages.find(p => p.id === id);
    if (!target) return;
    bookmarkName = target.bookmark || '';
    bookmarkPageId = id;
  }
  async function saveBookmark(remove = false) {
    const id = bookmarkPageId, name = bookmarkName.trim();
    if (!remove && !name) return;
    try {
      await flushNativeInk();
      const current = notebook.pages.find(p => p.id === id);
      if (!current || bookmarkPageId !== id) return;
      const next = copyPage(current);
      if (remove) delete next.bookmark; else next.bookmark = name;
      if (next.bookmark !== current.bookmark) commit(next);
      bookmarkPageId = '';
    } catch (error) { onmessage(String(error), true); }
  }
  function cancelBookmarkPress() {
    if (bookmarkPress) clearTimeout(bookmarkPress.timer);
    bookmarkPress = undefined;
  }
  function pressPage(event: PointerEvent, id: string) {
    if (event.button !== 0) return;
    cancelBookmarkPress();
    skipPageClick = '';
    bookmarkPress = {
      x: event.clientX, y: event.clientY,
      timer: setTimeout(() => { bookmarkPress = undefined; skipPageClick = id; editBookmark(id); }, 550),
    };
  }
  function insertPage(next: Page, index: number, id?: string) {
    const section = notebook.sections?.find(section => section.id === id);
    notebook.pages.splice(index, 0, immutablePage(next));
    if (section) section.pageCount++;
    notebook.updated = Date.now();
    void changePage(index);
  }
  async function addPage(id?: string) {
    await flushNativeInk();
    const section = id === undefined ? activeSection : sections.find(section => section.id === id);
    collapsedSections.delete(section?.id ?? '');
    insertPage(blankPageFrom(page), section?.end ?? unsectionedCount, section?.id);
  }
  async function duplicatePage() {
    await flushNativeInk();
    const copy = clone(page); copy.id = uid(); [...copy.strokes, ...copy.texts, ...(copy.objects || [])].forEach(o => o.id = uid());
    insertPage(copy, pageIndex + 1, activeSection?.id); menu = false;
  }
  function togglePages() {
    showPages = !showPages;
    if (!showPages) finishPageSelection();
  }
  function finishPageSelection() {
    selectingPages = false;
    selectedPages.clear();
  }
  function toggleSection(id: string) {
    if (collapsedSections.has(id)) collapsedSections.delete(id);
    else collapsedSections.add(id);
  }
  function openSectionDialog(action: typeof sectionDialog, id = '') {
    cancelBookmarkPress();
    sectionId = id;
    sectionName = sections.find(section => section.id === id)?.name ?? '';
    startSectionAtPage = false;
    sectionDialog = action;
  }
  async function saveSection() {
    const name = sectionName.trim();
    if (!name) return;
    if (sectionDialog === 'create') {
      const id = uid();
      insertSection(notebook, { id, name }, startSectionAtPage ? pageIndex : undefined);
      notebook.updated = Date.now();
      sectionDialog = null;
      await tick();
      document.getElementById('notebook-section-' + id)?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    } else {
      if (!notebook.sections || editingSectionIndex < 0) return;
      notebook.sections = notebook.sections.map(section => section.id === sectionId ? { ...section, name } : section);
      notebook.updated = Date.now();
      sectionDialog = null;
    }
  }
  async function changePageOrder(update: () => void) {
    if (changingPageOrder) return false;
    changingPageOrder = true;
    try {
      await flushNativeInk();
      const position = canvasView?.viewPosition();
      const pageId = page.id;
      update();
      notebook.updated = Date.now();
      await tick();
      if (position) await canvasView?.restorePosition(position);
      else await changePage(notebook.pages.findIndex(p => p.id === pageId));
      return true;
    } catch (error) {
      onmessage(String(error), true);
      return false;
    } finally {
      changingPageOrder = false;
    }
  }
  async function moveSelectedPages() {
    const destination = sectionId, ids = new Set(selectedPages);
    if (await changePageOrder(() => movePagesToSection(notebook, ids, destination))) {
      collapsedSections.delete(destination);
      finishPageSelection();
      sectionDialog = null;
    }
  }
  async function moveSection(direction: -1 | 1) {
    const index = editingSectionIndex;
    if (await changePageOrder(() => reorderSection(notebook, index, direction))) sectionDialog = null;
  }
  function deleteSection() {
    removeSection(notebook, editingSectionIndex);
    collapsedSections.delete(sectionId);
    collapsedSections.delete(activeSection?.id ?? '');
    notebook.updated = Date.now();
    sectionDialog = null;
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
    toolsMenu = false;
    if (readOnly) readOnly = false;
    if (value === 'smiley') { smileyPicker = true; return; }
    if (tool === value && ['pen', 'brush', 'highlighter', 'eraser', 'recolor', 'shape', 'laser'].includes(value)) { settingsSection = 'tool'; settingsModal = true; return; }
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
  function cancelQueuedZoom() { cancelAnimationFrame(zoomFrame); zoomFrame = 0; queuedZoom = null; }
  function toggleZoomLock() {
    cancelQueuedZoom(); zoomRevision++;
    if (!zoomLocked) { customZoom = zoom; zoomMode = 'custom'; }
    zoomLocked = !zoomLocked; zoomError = '';
  }
  async function setZoom(value: number, anchor?: [number, number], pan: [number, number] = [0, 0]) {
    if (zoomLocked) return;
    cancelQueuedZoom();
    if (!viewport || !canvasView) return;
    const rect = viewport.getBoundingClientRect();
    const ax = anchor?.[0] ?? rect.left + viewport.clientWidth / 2, ay = anchor?.[1] ?? rect.top + viewport.clientHeight / 2;
    const sheet = canvasView.sheetAt(ax, ay); if (!sheet) return;
    const old = sheet.getBoundingClientRect();
    const px = (ax - pan[0] - old.left) / zoom, py = (ay - pan[1] - old.top) / zoom;
    const revision = ++zoomRevision; customZoom = clampZoom(value); zoomMode = 'custom';
    await tick(); if (revision !== zoomRevision) return;
    const next = sheet.getBoundingClientRect();
    viewport.scrollBy(next.left + px * zoom - ax, next.top + py * zoom - ay);
  }
  function zoomBy(factor: number, anchor?: [number, number], pan: [number, number] = [0, 0]) {
    if (zoomLocked) {
      if (pan[0] || pan[1]) viewport?.scrollBy(-pan[0], -pan[1]);
      return;
    }
    const pending = queuedZoom;
    queuedZoom = { factor: (pending?.factor ?? 1) * factor, anchor: anchor ?? pending?.anchor,
      pan: [(pending?.pan[0] ?? 0) + pan[0], (pending?.pan[1] ?? 0) + pan[1]] };
    if (!zoomFrame) zoomFrame = requestAnimationFrame(() => {
      const next = queuedZoom; zoomFrame = 0; queuedZoom = null;
      if (next) void setZoom(zoom * next.factor, next.anchor, next.pan);
    });
  }
  async function fit(mode: 'page' | 'width') { if (zoomLocked) return; cancelQueuedZoom(); zoomRevision++; zoomMode = mode; zoomMenu = false; await tick(); await canvasView?.scrollToPage(pageIndex); }
  function applyZoom() {
    if (zoomLocked) return;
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
  function addObject(o: PageObject, nextTool: Tool = 'lasso') {
    const next = copyPage(page);
    (next.objects ??= []).push(o);
    commit(next);
    tool = nextTool;
    if (nextTool === 'lasso') void tick().then(() => canvasView?.select([o.id]));
  }
  function beginInsert(point: Point) {
    if (tool === 'smiley') {
      const size = 64;
      const x = Math.max(0, Math.min(point[0] - size / 2, dimensions.width - size));
      const y = Math.max(0, Math.min(point[1] - size / 2, dimensions.height - size));
      addObject({ id: uid(), kind: 'sticker', sticker: smiley.id, color: SMILEY_COLOR, x, y, width: size, height: size }, previousTool);
      return;
    }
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
  async function jumpToResult(result: SearchResult) {
    if ('pdfY' in result) {
      const target = notebook.pages[result.index];
      if (!target) return;
      const { height } = pageDimensions(target);
      selectedCount = 0;
      searchOpen = false;
      await canvasView?.restorePosition({ pageId: target.id, pageIndex: result.index, x: 0, y: result.pdfY * height - 80 / zoom });
    } else {
      readOnly = false; tool = 'lasso'; await changePage(result.index); canvasView?.select([result.id]);
    }
  }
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
    if (event.key === 'Escape') { if (tool === 'smiley') tool = previousTool; menu = false; if (toolsMenu) { toolsMenu = false; toolsMenuButton?.focus(); } zoomMenu = false; searchOpen = false; }
  }
  function closePopovers(event: PointerEvent) { const target = event.target as HTMLElement; if (!target.closest('.zoom-control')) zoomMenu = false; if (!target.closest('.notebook-options')) menu = false; if (!target.closest('.insert-options')) toolsMenu = false; }
  function recordPosition() {
    if (!positionReady) return;
    const spot = canvasView?.viewPosition();
    if (spot) lastPosition = { ...spot, zoomMode, zoom, zoomLocked };
    clearTimeout(positionTimer);
    positionTimer = setTimeout(flushPosition, 200);
  }
  function flushPosition() {
    clearTimeout(positionTimer);
    if (!positionReady) return;
    const spot = viewport?.isConnected ? canvasView?.viewPosition() : null;
    if (spot) lastPosition = { ...spot, zoomMode, zoom, zoomLocked };
    if (lastPosition) saveNotebookPosition(notebook.id, lastPosition);
  }
  async function back() { try { await flushNativeInk(); flushPosition(); onback(); } catch (error) { onmessage(String(error)); } }
  $effect(() => { zoom; zoomMode; zoomLocked; if (positionReady) void tick().then(() => untrack(recordPosition)); });
  onMount(() => {
    let mounted = true;
    const saved = loadNotebookPosition(notebook.id);
    if (saved) { zoomLocked = saved.zoomLocked === true; zoomMode = zoomLocked ? 'custom' : saved.zoomMode; customZoom = saved.zoom; }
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
      mounted = false; cancelQueuedZoom(); cancelBookmarkPress(); flushPosition(); positionReady = false;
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
        <button class="page-count" class:pressed={showPages} aria-label="Show pages" aria-describedby={activeSection ? 'notebook-page-number notebook-section-name' : 'notebook-page-number'} aria-expanded={showPages} onclick={togglePages}>
          <span class="page-count-number" id="notebook-page-number">Page <strong>{pageIndex + 1}</strong><span> / {notebook.pages.length}</span></span>
          {#if activeSection}<span class="page-count-section" id="notebook-section-name" title={activeSection.name}>{activeSection.name}</span>{/if}
        </button>
        <button class="icon-button" aria-label="Add page" onclick={() => addPage()}><Icon name="plus" size={24}/></button>
        <button class="icon-button" class:pressed={searchOpen} aria-label="Search this notebook" aria-expanded={searchOpen} onclick={() => searchOpen = !searchOpen}><Icon name="search" size={22}/></button>
        <button class="icon-button" aria-label="Notebook clipboard" onclick={() => clipboardOpen = true}><Icon name="paste" size={22}/></button>
      </nav>
      <div class="toolbar-capsule drawing-toolbar" role="toolbar" aria-label="Drawing tools">
        {#if !collapsed && !readOnly}
          <div class="history-tools"><button class="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onclick={undo}><Icon name="undo" size={23}/></button><button class="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onclick={redo}><Icon name="redo" size={23}/></button></div>
          <span class="divider"></span>
          <div class="main-tools" bind:this={toolStrip}>{#each tools as item, index}<button class="tool-button" class:insert-tool={index >= 9} class:active={tool === item.id} aria-label={item.label} aria-pressed={tool === item.id} title={item.label + (item.shortcut ? ' (' + item.shortcut + ')' : '')} onclick={() => chooseTool(item.id)}><Icon name={item.id} size={23}/><span>{item.label}</span></button>{/each}</div>
          <div class="insert-options">
            <button class="icon-button" bind:this={toolsMenuButton} class:pressed={toolsMenu || tools.slice(9).some(item => item.id === tool)} aria-label="All tools" aria-expanded={toolsMenu} aria-controls="all-tools-menu" title="All writing and insert tools" onclick={() => toolsMenu = !toolsMenu}><Icon name="more" size={23}/></button>
            {#if toolsMenu}<div class="insert-menu all-tools-menu" id="all-tools-menu" role="group" aria-label="All tools">
              <h3>Writing tools</h3><div class="tools-menu-grid">{#each tools.slice(0, 9) as item}<button class:chosen={tool === item.id} aria-label={'Select ' + item.label.toLowerCase()} aria-pressed={tool === item.id} onclick={() => chooseTool(item.id)}><Icon name={item.id} size={21}/><span>{item.label}</span>{#if tool === item.id}<Icon name="check" size={14}/>{/if}</button>{/each}</div>
              <h3>Add to page</h3><div class="tools-menu-grid">{#each tools.slice(9) as item}<button class:chosen={tool === item.id} aria-label={'Insert ' + item.label.toLowerCase()} aria-pressed={tool === item.id} onclick={() => chooseTool(item.id)}><Icon name={item.id} size={21}/><span>{item.label}</span></button>{/each}</div>
            </div>{/if}
          </div>
          <span class="divider"></span>
        {:else}<span class="collapsed-tool"><Icon name={readOnly ? 'eye' : tool} size={22}/>{readOnly ? 'Reading mode' : currentTool.label}</span>{/if}
        <button class="icon-button collapse-button" aria-label={collapsed ? 'Expand toolbar' : 'Collapse toolbar'} aria-expanded={!collapsed} onclick={() => collapsed = !collapsed}><Icon name={collapsed ? 'down' : 'up'} size={21}/></button>
      </div>
      <div class="toolbar-capsule mode-capsule">
        <div class="zoom-control">
          <button class="zoom-percent" aria-label="Zoom options" title={zoomLocked ? 'Zoom locked' : zoomMode === 'width' ? 'Fit width' : zoomMode === 'page' ? 'Fit page' : 'Custom zoom'} aria-expanded={zoomMenu} onclick={() => { zoomMenu = !zoomMenu; zoomInput = String(Math.round(zoom * 100)); zoomError = ''; }}>
            {#if zoomLocked}<Icon name="lock" size={14}/>{/if}<strong>{Math.round(zoom * 100)}%</strong><Icon name="down" size={14}/>
          </button>
          {#if zoomMenu}
            <div class="zoom-menu" role="dialog" aria-label="Zoom options">
              <div class="popover-title">Page zoom <span>{Math.round(zoom * 100)}%</span></div>
              <div class="zoom-menu-actions">
                <button class="icon-button" aria-label="Zoom out" disabled={zoomLocked || zoom <= .2} onclick={() => zoomBy(1 / 1.1)}><Icon name="minus" size={19}/></button>
                <button class="icon-button" aria-label="Zoom in" disabled={zoomLocked || zoom >= 4} onclick={() => zoomBy(1.1)}><Icon name="plus" size={19}/></button>
                <button class:chosen={zoomLocked} aria-pressed={zoomLocked} onclick={toggleZoomLock}><Icon name={zoomLocked ? 'lock' : 'unlock'} size={18}/>{zoomLocked ? 'Unlock zoom' : 'Lock zoom'}</button>
              </div>
              <button class:chosen={zoomMode === 'page'} disabled={zoomLocked} onclick={() => fit('page')}><Icon name="expand" size={19}/><span>Fit page to screen</span>{#if zoomMode === 'page'}<Icon name="check" size={18}/>{/if}</button>
              <button class:chosen={zoomMode === 'width'} disabled={zoomLocked} onclick={() => fit('width')}><Icon name="width" size={19}/><span>Fit width</span>{#if zoomMode === 'width'}<Icon name="check" size={18}/>{/if}</button>
              <div class="zoom-presets">{#each ZOOM_PRESETS as percent}<button class:chosen={zoomMode === 'custom' && Math.round(zoom * 100) === percent} disabled={zoomLocked} onclick={() => { void setZoom(percent / 100); zoomMenu = false; }}>{percent}%</button>{/each}</div>
              <label class="zoom-slider-label">Zoom<input type="range" aria-label="Zoom percentage" disabled={zoomLocked} min="20" max="400" step="5" value={Math.round(zoom * 100)} oninput={e => { void setZoom(Number(e.currentTarget.value) / 100); zoomInput = e.currentTarget.value; }}/></label>
              <form class="custom-zoom-form" onsubmit={e => { e.preventDefault(); applyZoom(); }}><label>Custom<input aria-label="Custom zoom percentage" disabled={zoomLocked} type="number" min="20" max="400" step="1" bind:value={zoomInput}/><span>%</span></label><button type="submit" disabled={zoomLocked}>Apply</button></form>
              {#if zoomError}<p class="zoom-error">{zoomError}</p>{/if}
            </div>
          {/if}
        </div>
        <button class="icon-button" class:pressed={readOnly} aria-label="Reading mode" aria-pressed={readOnly} title="Reading mode" onclick={() => { readOnly = !readOnly; selectedCount = 0; }}><Icon name="eye" size={24}/></button>
        <div class="notebook-options">
          <button class="icon-button" class:pressed={menu} aria-label="Notebook options" aria-expanded={menu} onclick={() => menu = !menu}><Icon name="more" size={24}/></button>
          {#if menu}<div class="editor-menu">
            <button class="notebook-menu-title" aria-label="Rename notebook" title={saveState} onclick={() => { title = notebook.title; renameModal = true; menu = false; }}><Icon name="book" size={18}/><span>{notebook.title}</span></button>
            <button aria-label="Favorite notebook" aria-pressed={notebook.favorite} onclick={() => notebook.favorite = !notebook.favorite}><Icon name="star" size={18}/>{notebook.favorite ? 'Remove from favorites' : 'Add to favorites'}</button>
            <button onclick={() => { clipboardOpen = true; menu = false; }}><Icon name="paste" size={18}/>Notebook clipboard</button>
            <button onclick={() => { paperModal = true; menu = false; }}><Icon name="palette" size={18}/>Page template</button>
            <button onclick={duplicatePage}><Icon name="copy" size={18}/>Duplicate this page</button>
            <button onclick={() => { settingsSection = 'workspace'; settingsModal = true; menu = false; }}><Icon name="sliders" size={18}/>Writing settings</button>
            <button disabled={exporting} onclick={() => exportDocument('pdf')}><Icon name="export" size={18}/>Export notebook as PDF</button>
            <button disabled={exporting} onclick={() => exportDocument('png')}><Icon name="image" size={18}/>Export this page as PNG</button>
            <button onclick={() => { shortcutsModal = true; menu = false; }}><Icon name="help" size={18}/>Tips & shortcuts</button>
          </div>{/if}
        </div>
      </div>
    </div>
    {#if !collapsed && !readOnly}
      <div class="quick-controls-wrap"><div class="tool-options quick-controls" role="toolbar" aria-label="Tool settings">
        {#if tool !== 'smiley'}
          <button class="tool-settings-trigger" aria-label="Tool settings" title={currentTool.label + " settings"} onclick={() => { settingsSection = ['pen', 'brush', 'highlighter', 'eraser', 'recolor', 'shape', 'laser'].includes(tool) ? 'tool' : 'stylus'; settingsModal = true; }}><Icon name="sliders" size={19}/><span>{currentTool.label}<small>{['pen', 'brush', 'highlighter', 'eraser', 'recolor', 'shape', 'laser'].includes(tool) ? ink.size + ' px' : 'Settings'}{tool === 'eraser' ? ' · ' + eraserTargetLabel : ''}</small></span></button><span class="divider"></span>
        {/if}
        {#if tool === 'smiley'}
          <span class="tool-hint">Tap the page to place the smiley</span>
          <button class="text-button" onclick={() => tool = previousTool}>Cancel</button>
        {:else if tool === 'hand'}<span class="tool-hint"><Icon name="hand" size={19}/>{zoomLocked ? 'Drag to pan · Zoom locked' : 'Drag to pan · Pinch to zoom'}</span>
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
          <div class="width-options">{#each widths as width}<button class:chosen={ink.size === width} aria-label={'Stroke width ' + width} aria-pressed={ink.size === width} onclick={() => ink.size = width}><span style:width="27px" style:height={Math.min(width / (tool === 'highlighter' ? 5 : 1), 9) + 'px'}></span></button>{/each}</div>
          <span class="divider"></span>
          {#if tool === 'recolor'}<select class="compact-select" aria-label="Colour change target" bind:value={recolorTarget}>{#each recolorTargets as target}<option value={target.value}>{target.label}</option>{/each}</select>{/if}
          {#if tool !== 'eraser'}<div class="colour-options">{#each preferences.palette as c}<button class="colour-dot" class:chosen={ink.color === c} style:--swatch={c} aria-label={'Ink ' + c} aria-pressed={ink.color === c} onclick={() => ink.color = c}></button>{/each}<label class="custom-colour" title="Custom ink colour"><Icon name="plus" size={21}/><input type="color" aria-label="Custom ink color" bind:value={ink.color}/></label>{#if tool === 'pen' || tool === 'brush' || tool === 'highlighter'}<button class="icon-button" class:pressed={ink.glitter} aria-label="Glitter" aria-pressed={ink.glitter === true} title="Enable or disable glitter" onclick={() => ink.glitter = !ink.glitter}><Icon name="glitter" size={22}/></button>{/if}</div>
          {:else}<select class="compact-select" aria-label="Eraser mode" bind:value={eraseMode}><option value="stroke">Whole stroke</option><option value="partial">Partial erase</option></select><select class="compact-select" aria-label="Eraser target" bind:value={eraseTarget}><option value="ink">Ink & shapes</option><option value="highlighter">Highlighter only</option><option value="all">All objects</option></select>{/if}
        {/if}
      </div></div>
    {/if}
  </div>
  {#if searchOpen}<div class="notebook-search"><label class="search-field"><Icon name="search" size={20}/><input aria-label="Find text on pages" placeholder="Find text in notes and PDFs" bind:value={query}/></label><span>{query.trim() ? (searchResults.length === 200 ? '200+' : searchResults.length) + ' results' : 'Typed and PDF text'}</span><button class="icon-button" aria-label="Close notebook search" onclick={() => searchOpen = false}><Icon name="close" size={20}/></button>
    {#if query.trim()}<div class="search-results">{#each searchResults as result}<button onclick={() => jumpToResult(result)}><span>Page {result.index + 1}{'pdfY' in result ? ' · PDF' : ''}</span><p>{result.text}</p></button>{:else}<p>No matching text.</p>{/each}</div>{/if}
  </div>{/if}
  {#snippet thumbnails(start: number, end: number)}
    {#each notebook.pages.slice(start, end) as p, offset (p.id)}
      {@const index = start + offset}
      <button class="page-thumbnail" class:current={!selectingPages && index === pageIndex} class:page-selected={selectingPages && selectedPages.has(p.id)}
        aria-label={(selectingPages ? 'Select page ' : 'Go to page ') + (index + 1)} aria-pressed={selectingPages ? selectedPages.has(p.id) : index === pageIndex}
        onpointerdown={event => { if (!selectingPages) pressPage(event, p.id); }} onpointerup={cancelBookmarkPress} onpointercancel={cancelBookmarkPress} onpointerleave={cancelBookmarkPress}
        onpointermove={event => { if (bookmarkPress && Math.hypot(event.clientX - bookmarkPress.x, event.clientY - bookmarkPress.y) > 8) cancelBookmarkPress(); }}
        oncontextmenu={event => {
          event.preventDefault();
          if (selectingPages) return;
          cancelBookmarkPress(); skipPageClick = p.id; editBookmark(p.id);
        }}
        onclick={event => {
          if (skipPageClick === p.id && event.detail) { skipPageClick = ''; return; }
          if (!selectingPages) { void changePage(index); return; }
          if (selectedPages.has(p.id)) selectedPages.delete(p.id);
          else selectedPages.add(p.id);
        }}>
        <PagePreview page={p}/><span>{p.bookmark || String(index + 1).padStart(2, '0')}</span>
        {#if selectingPages}<span class="page-select-marker">{#if selectedPages.has(p.id)}<Icon name="check" size={14}/>{/if}</span>{/if}
      </button>
    {/each}
  {/snippet}
  {#snippet addPageThumbnail(id?: string, name?: string)}
    <button class="add-page-thumbnail" aria-label={name ? 'Add page to ' + name : undefined} onclick={() => addPage(id)}>
      <Icon name="plus" size={name ? 18 : 24}/><span>Add page</span>
    </button>
  {/snippet}
  <div class="editor-body">
    {#if showPages}
      <aside class="page-sidebar" class:with-sections={sections.length > 0} aria-label="Pages">
        <div class="page-sidebar-heading"><span>Pages</span><button class="icon-button" aria-label="Bookmark current page" title="Bookmark current page" onclick={() => editBookmark(page.id)}><Icon name="bookmark" size={18}/></button></div>
        <div class="page-sidebar-actions">
          {#if selectingPages}
            <button type="button" disabled={!selectedPages.size} onclick={() => openSectionDialog('move', sections[0]?.id)}>Move{selectedPages.size ? ` (${selectedPages.size})` : ''}</button>
            <button type="button" onclick={finishPageSelection}>Cancel</button>
          {:else}
            <button type="button" aria-label="Add section" onclick={() => openSectionDialog('create')}><Icon name="plus" size={15}/> Section</button>
            {#if sections.length}<button type="button" aria-label="Select pages" onclick={() => selectingPages = true}>Select</button>{/if}
          {/if}
        </div>
        <div class="page-list">
          {#if !selectingPages && notebook.pages.some(p => p.bookmark)}
            <div class="page-bookmarks" role="group" aria-label="Bookmarks">
              {#each notebook.pages as p, index (p.id)}
                {#if p.bookmark}<button title={p.bookmark} onclick={() => changePage(index)}>{p.bookmark}</button>{/if}
              {/each}
            </div>
          {/if}
          {#if !sections.length}
            {@render thumbnails(0, notebook.pages.length)}
            {@render addPageThumbnail()}
          {:else}
            {#if unsectionedCount}
              <div class="page-section-heading" class:active-section={!activeSection}>
                <button type="button" class="page-section-toggle" aria-expanded={!collapsedSections.has('')} onclick={() => toggleSection('')}>
                  <Icon name={collapsedSections.has('') ? 'chevron' : 'down'} size={14}/>
                  <span><span class="page-section-name">Unsectioned</span><small>{unsectionedCount} {unsectionedCount === 1 ? 'page' : 'pages'}</small></span>
                </button>
              </div>
              {#if !collapsedSections.has('')}
                {@render thumbnails(0, unsectionedCount)}
                {#if !selectingPages}{@render addPageThumbnail('', 'Unsectioned')}{/if}
              {/if}
            {/if}
            {#each sections as section (section.id)}
              <div class="page-section-heading" class:active-section={activeSection?.id === section.id} id={'notebook-section-' + section.id}>
                <button type="button" class="page-section-toggle" aria-expanded={!collapsedSections.has(section.id)} title={section.name} onclick={() => toggleSection(section.id)}>
                  <Icon name={collapsedSections.has(section.id) ? 'chevron' : 'down'} size={14}/>
                  <span><span class="page-section-name">{section.name}</span><small>{section.pageCount} {section.pageCount === 1 ? 'page' : 'pages'}</small></span>
                </button>
                {#if !selectingPages}
                  <button type="button" class="page-section-options" aria-label={'Options for ' + section.name} onclick={() => openSectionDialog('edit', section.id)}><Icon name="more" size={17}/></button>
                {/if}
              </div>
              {#if !collapsedSections.has(section.id)}
                {@render thumbnails(section.start, section.end)}
                {#if !selectingPages}{@render addPageThumbnail(section.id, section.name)}{/if}
              {/if}
            {/each}
          {/if}
        </div>
      </aside>
    {/if}
    <div class="canvas-viewport" bind:this={viewport}>
      <NotebookPages bind:this={canvasView} pages={notebook.pages} bind:pageIndex {viewport} {topInset} {tool} {ink} {shape} {filled}
        stylusOnly={preferences.stylusOnly} {readOnly} {zoom} dimmed={isDark() && preferences.dimPaper} {eraseMode} {eraseTarget} {recolorTarget}
        stylus={preferences.stylus}
        onchange={commit} oninsert={beginInsert} onedit={editItem} onpan={(dx, dy) => viewport.scrollBy(-dx, -dy)}
        onzoom={zoomBy} onselect={count => selectedCount = count}/>
    </div>
  </div>
</div>
<input bind:this={imageInput} type="file" class="hidden-input" accept="image/png,image/jpeg,image/webp" aria-label="Add image" onchange={e => { const file = e.currentTarget.files?.[0]; if (file) void importImage(file); e.currentTarget.value = ''; }}/>
{#if paperModal}<TemplatePicker {page} pageCount={notebook.pages.length} onclose={() => paperModal = false} onapply={setTemplate}/>{/if}
{#if renameModal}<Modal title="Notebook name" onclose={() => renameModal = false}><form onsubmit={e => { e.preventDefault(); notebook.title = title.trim() || 'Untitled notebook'; notebook.updated = Date.now(); renameModal = false; }}><label class="field-label">Name<input class="form-input" bind:value={title} maxlength="120" required/></label><button class="primary-button full-width" type="submit">Save name</button></form></Modal>{/if}
{#if bookmarkPage}
  <Modal title="Page bookmark" onclose={() => bookmarkPageId = ''}>
    <form onsubmit={event => { event.preventDefault(); void saveBookmark(); }}>
      <label class="field-label">Bookmark name<input class="form-input" bind:value={bookmarkName} maxlength="80" required/></label>
      <button class="primary-button full-width" type="submit">Save bookmark</button>
      {#if bookmarkPage.bookmark}<button class="text-button" type="button" onclick={() => saveBookmark(true)}>Remove bookmark</button>{/if}
    </form>
  </Modal>
{/if}
{#if sectionDialog === 'create' || sectionDialog === 'edit'}
  <Modal title={sectionDialog === 'create' ? 'New section' : 'Section options'} onclose={() => sectionDialog = null}>
    <form onsubmit={event => { event.preventDefault(); void saveSection(); }}>
      <label class="field-label">Section name<input class="form-input" bind:value={sectionName} maxlength={MAX_SECTION_NAME_LENGTH} required/></label>
      {#if sectionDialog === 'create'}
        <label class="checkbox-label"><input type="checkbox" bind:checked={startSectionAtPage}/>Start section at page {pageIndex + 1}</label>
      {/if}
      <button class="primary-button full-width" type="submit" disabled={!sectionName.trim() || changingPageOrder}>{sectionDialog === 'create' ? 'Create section' : 'Save name'}</button>
    </form>
    {#if sectionDialog === 'edit'}
      <div class="section-dialog-actions">
        <button class="secondary-button" type="button" disabled={editingSectionIndex <= 0 || changingPageOrder} onclick={() => moveSection(-1)}><Icon name="up" size={17}/>Move up</button>
        <button class="secondary-button" type="button" disabled={editingSectionIndex >= sections.length - 1 || changingPageOrder} onclick={() => moveSection(1)}><Icon name="down" size={17}/>Move down</button>
        <button class="secondary-button full-width" type="button" disabled={changingPageOrder} onclick={deleteSection}>Remove section and keep pages</button>
      </div>
    {/if}
  </Modal>
{:else if sectionDialog === 'move'}
  <Modal title="Move to section" onclose={() => sectionDialog = null}>
    <form onsubmit={event => { event.preventDefault(); void moveSelectedPages(); }}>
      <label class="field-label">Destination<select class="form-input" bind:value={sectionId}>
        {#each sections as section (section.id)}<option value={section.id}>{section.name}</option>{/each}
        <option value="">Unsectioned</option>
      </select></label>
      <button class="primary-button full-width" type="submit" disabled={changingPageOrder}>Move {selectedPages.size} {selectedPages.size === 1 ? 'page' : 'pages'}</button>
    </form>
  </Modal>
{/if}
{#if smileyPicker}
  <Modal title="Choose a smiley" onclose={() => smileyPicker = false}>
    <div class="sticker-picker smiley-picker">
      {#each SMILEYS as face (face.id)}
        <button type="button" onclick={async () => {
          await flushNativeInk();
          if (!smileyPicker) return;
          if (tool !== 'smiley') previousTool = tool;
          smiley = face;
          tool = 'smiley';
          smileyPicker = false;
        }}>
          <svg aria-hidden="true" width="34" height="34" viewBox="0 0 24 24" stroke={SMILEY_OUTLINE} stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d={SMILEY_FACE} fill={SMILEY_COLOR}/>
            <path d={face.path} fill="none"/>
          </svg>
          <small>{face.label}</small>
        </button>
      {/each}
    </div>
  </Modal>
{/if}
{#if objectModal}<Modal title={objectModal === 'text' ? 'A thought in words' : objectModal === 'sticky' ? 'Sticky note' : objectModal === 'table' ? 'Table' : 'Choose a sticker'} onclose={() => { objectModal = null; editId = ''; }}><form onsubmit={e => { e.preventDefault(); submitObject(); }}>
  {#if objectModal === 'text' || objectModal === 'sticky'}<label class="field-label">Text<textarea class="form-input" rows="4" bind:value={textValue} placeholder="Write what's on your mind…" maxlength="5000" required={objectModal === 'text'}></textarea></label><div class="text-format-options"><label>Size<select class="form-input" bind:value={textSize}>{#each [18, 20, 24, 28, 36, 48, 64] as s}<option value={s}>{s} px</option>{/each}</select></label>{#if objectModal === 'text'}<label class="checkbox-label"><input type="checkbox" bind:checked={handwriting}/>Handwritten font</label><label class="inline-color-label">Colour<input type="color" aria-label="Text colour" bind:value={preferences.inks.text.color}/></label>{/if}</div>{#if objectModal === 'sticky'}<div class="page-colours">{#each ['#ffeca1', '#ffc6cf', '#cdeacb', '#c8e8ff', '#e3d2ff'] as c}<button type="button" style:background={c} class:chosen={stickyColor === c} aria-label={'Sticky colour ' + c} onclick={() => stickyColor = c}></button>{/each}</div>{/if}
  {:else if objectModal === 'sticker'}<div class="sticker-picker">{#each STICKERS as value}<button type="button" class:chosen={sticker === value} aria-label={'Sticker ' + value} onclick={() => sticker = value}><span>{({star:'⭐',heart:'♥',check:'✓',flag:'⚑',lightbulb:'💡',flower:'✿',smile:'☺',bookmark:'▰'})[value]}</span><small>{value}</small></button>{/each}</div><label class="field-label">Sticker colour<input type="color" aria-label="Sticker colour" bind:value={ink.color}/></label>
  {:else}<div class="table-dimensions"><label>Rows<select class="form-input" bind:value={tableRows} onchange={resizeTable}>{#each [2,3,4,5,6,8,10,12] as n}<option value={n}>{n}</option>{/each}</select></label><label>Columns<select class="form-input" bind:value={tableColumns} onchange={resizeTable}>{#each [2,3,4,5,6,8] as n}<option value={n}>{n}</option>{/each}</select></label></div><p class="fine-print">The first row is the header. Tap a table with the Table tool to edit it.</p><div class="table-edit-grid" style:grid-template-columns={'repeat(' + tableColumns + ', minmax(90px, 1fr))'}>{#each tableCells as row, r}{#each row as _, c}<input class="form-input" aria-label={'Row ' + (r + 1) + ' column ' + (c + 1)} placeholder={r === 0 ? 'Heading' : 'Cell'} bind:value={tableCells[r][c]} maxlength="200"/>{/each}{/each}</div>{/if}
  <button class="primary-button full-width" type="submit">{editId ? 'Save changes' : 'Add to page'}</button>
</form></Modal>{/if}
{#if settingsModal}<WritingSettings {tool} label={currentTool.label} bind:eraseMode bind:recolorTarget bind:eraseTarget bind:filled initialSection={settingsSection} onclose={() => settingsModal = false} oncalibrate={() => { settingsModal = false; calibrationOpen = true; }}/>{/if}
{#if calibrationOpen}<StylusCalibration onclose={() => { calibrationOpen = false; settingsSection = 'stylus'; settingsModal = true; }}/>{/if}
{#if clipboardOpen}<Modal title="Notebook clipboard" onclose={() => clipboardOpen = false}><p class="modal-description">Your last 10 selections, kept while this notebook is open.</p>{#if clippings.length}<div class="clipboard-list">{#each clippings as clipping, i}<button class="secondary-button full-width" onclick={() => pasteClipping(clipping)}><Icon name="paste" size={19}/>Paste selection {i + 1}<span>{clipping.strokes.length + clipping.texts.length + clipping.objects.length} objects</span></button>{/each}</div>{:else}<div class="empty-state"><Icon name="lasso" size={36}/><h2>Keep an idea close</h2><p>Select with Lasso, then tap Copy or Cut.</p></div>{/if}</Modal>{/if}
{#if shortcutsModal}<Modal title="A few little tips" onclose={() => shortcutsModal = false}><div class="tips"><p><strong>Your toolbar.</strong> Swipe the tool row on narrower screens. Tap the selected tool again or its named settings button to adjust it. Collapse the toolbar or dock it at the bottom.</p><p><strong>Write naturally.</strong> Pen and Brush respond to stylus pressure. Select a calligraphy tip for a broad diagonal nib.</p><p><strong>Move an idea.</strong> Circle strokes with Lasso, or tap an image, table or sticky note. Drag to move; use − / + to resize. Copy, cut and paste across pages.</p><p><strong>Study and present.</strong> Laser strokes fade without saving. Draw study tape over an answer, then tap it with Pan or in Reading mode to reveal it.</p><p><strong>Keyboard.</strong> P pen · B brush · H highlight · C change colour · E erase · L lasso · S shapes · T text · R laser · V pan. Ctrl+Z undo · Ctrl+Shift+Z redo · Ctrl+C/X/V selection · Ctrl+F search · Ctrl+0 fit page.</p></div></Modal>{/if}
