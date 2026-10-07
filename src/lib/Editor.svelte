<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import Modal from './Modal.svelte';
  import PagePreview from './PagePreview.svelte';
  import NotebookCanvas from './NotebookCanvas.svelte';
  import { COLORS, PAPER_LABELS, PAGE_WIDTH, uid, clone, createPage, PageHistory, type Notebook, type Paper, type Page, type Point, type Tool, type Shape } from './model';
  import { exportPdf, exportPng, imagePage } from './files';

  let { notebook = $bindable(), onback, saveState, onmessage }:
    { notebook: Notebook; onback: () => void; saveState: string; onmessage: (message: string, error?: boolean) => void } = $props();
  let pageIndex = $state(0);
  let tool = $state<Tool>('pen');
  let color = $state(COLORS[0]);
  let size = $state(4);
  let shape = $state<Shape>('rectangle');
  let showPages = $state(false);
  let stylusOnly = $state(false);
  let zoom = $state(1);
  let viewportWidth = $state(900);
  let selectedCount = $state(0);
  let menu = $state(false);
  let paperModal = $state(false);
  let renameModal = $state(false);
  let shortcutsModal = $state(false);
  let title = $state('');
  let textPoint = $state<Point | null>(null);
  let textValue = $state('');
  let textSize = $state(28);
  let handwriting = $state(false);
  let exporting = $state(false);
  let historyRevision = $state(0);
  let viewport: HTMLDivElement;
  let imageInput: HTMLInputElement;
  let canvasView = $state<{ deleteSelection: () => void }>();
  const histories = new Map<string, PageHistory>();
  const page = $derived(notebook.pages[pageIndex]);
  const tools: { id: Tool; label: string; shortcut: string }[] = [
    { id: 'pen', label: 'Pen', shortcut: 'P' }, { id: 'highlighter', label: 'Highlight', shortcut: 'H' },
    { id: 'eraser', label: 'Eraser', shortcut: 'E' }, { id: 'lasso', label: 'Lasso', shortcut: 'L' },
    { id: 'shape', label: 'Shapes', shortcut: 'S' }, { id: 'text', label: 'Text', shortcut: 'T' }, { id: 'hand', label: 'Pan', shortcut: 'V' },
  ];
  const paperWidth = $derived(Math.min(PAGE_WIDTH, Math.max(260, viewportWidth - 64)) * zoom);
  const canUndo = $derived.by(() => { historyRevision; return history().canUndo; });
  const canRedo = $derived.by(() => { historyRevision; return history().canRedo; });
  function history() { if (!histories.has(page.id)) histories.set(page.id, new PageHistory()); return histories.get(page.id)!; }
  function commit(next: Page) {
    history().record(page); notebook.pages[pageIndex] = next; notebook.updated = Date.now(); historyRevision++;
  }
  function undo() { const previous = history().undo(page); if (previous) { notebook.pages[pageIndex] = previous; notebook.updated = Date.now(); historyRevision++; } }
  function redo() { const next = history().redo(page); if (next) { notebook.pages[pageIndex] = next; notebook.updated = Date.now(); historyRevision++; } }
  function changePage(index: number) { pageIndex = index; selectedCount = 0; if (viewport) viewport.scrollTo({ top: 0, left: 0 }); }
  function addPage() { notebook.pages.push(createPage(page.paper, page.color)); notebook.updated = Date.now(); changePage(notebook.pages.length - 1); }
  function duplicatePage() { const copy = clone(page); copy.id = uid(); copy.strokes.forEach(s => s.id = uid()); copy.texts.forEach(t => t.id = uid()); notebook.pages.splice(pageIndex + 1, 0, copy); notebook.updated = Date.now(); changePage(pageIndex + 1); menu = false; }
  function setPaper(value: Paper) { const next = clone(page); next.paper = value; commit(next); }
  function zoomBy(factor: number) { zoom = Math.max(.4, Math.min(3, zoom * factor)); }
  function addText() {
    if (!textPoint || !textValue.trim()) return;
    const next = clone(page); next.texts.push({ id: uid(), x: textPoint[0], y: textPoint[1], text: textValue.trim(), size: textSize, color, handwritten: handwriting });
    commit(next); textPoint = null; textValue = '';
  }
  async function exportDocument(kind: 'pdf' | 'png') {
    menu = false; exporting = true;
    try {
      const done = kind === 'pdf' ? await exportPdf(clone(notebook), onmessage) : await exportPng(clone(page), `${notebook.title} - page ${pageIndex + 1}`);
      if (done) onmessage(kind === 'pdf' ? 'Your PDF is ready.' : 'Your page is ready.');
    } catch (e) { onmessage(e instanceof Error ? e.message : String(e), true); }
    finally { exporting = false; }
  }
  async function importImage(file: File) {
    exporting = true;
    try { const next = await imagePage(file); notebook.pages.splice(pageIndex + 1, 0, next); notebook.updated = Date.now(); changePage(pageIndex + 1); onmessage('Image added as a new page. Draw right on top.'); }
    catch (e) { onmessage(e instanceof Error ? e.message : String(e), true); }
    finally { exporting = false; }
  }
  function keyboard(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (target.matches('input, textarea, select') || target.isContentEditable || document.querySelector('dialog[open]')) return;
    if (event.ctrlKey || event.metaKey) {
      if (event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); }
      else if (event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); }
      return;
    }
    const choice = tools.find(t => t.shortcut.toLowerCase() === event.key.toLowerCase());
    if (choice) tool = choice.id;
    if ((event.key === 'Delete' || event.key === 'Backspace') && selectedCount) { event.preventDefault(); canvasView?.deleteSelection(); }
    if (event.key === 'Escape') { menu = false; tool = 'pen'; }
  }
  onMount(() => {
    const observer = new ResizeObserver(() => viewportWidth = viewport.clientWidth); observer.observe(viewport);
    const wheel = (event: WheelEvent) => { if (event.ctrlKey) { event.preventDefault(); zoomBy(Math.exp(-event.deltaY * .002)); } };
    viewport.addEventListener('wheel', wheel, { passive: false });
    return () => { observer.disconnect(); viewport.removeEventListener('wheel', wheel); };
  });
</script>

<svelte:window onkeydown={keyboard}/>
<div class="editor-shell">
  <header class="editor-topbar">
    <div class="editor-left"><button class="icon-button" aria-label="Back to notebooks" onclick={onback}><Icon name="arrow" size={23}/></button><span class="divider"></span><button class="icon-button" class:pressed={showPages} aria-label="Toggle page navigator" aria-pressed={showPages} onclick={() => showPages = !showPages}><Icon name="pages" size={21}/></button></div>
    <button class="document-title" onclick={() => { title = notebook.title; renameModal = true; }}><span>{notebook.title}</span><Icon name="down" size={15}/></button>
    <div class="editor-right"><span class="save-indicator"><span class="status-dot"></span>{saveState}</span><button class="icon-button" class:is-favorite={notebook.favorite} aria-label="Favorite notebook" aria-pressed={notebook.favorite} onclick={() => notebook.favorite = !notebook.favorite}><Icon name="star" size={21}/></button><button class="icon-button" disabled={exporting} aria-label="Export notebook as PDF" onclick={() => exportDocument('pdf')}><Icon name="export" size={22}/></button><button class="icon-button" class:pressed={menu} aria-label="Notebook options" onclick={() => menu = !menu}><Icon name="more" size={22}/></button></div>
    {#if menu}<div class="editor-menu"><button onclick={() => { paperModal = true; menu = false; }}><Icon name="palette" size={18}/>Paper & colour</button><button onclick={duplicatePage}><Icon name="pages" size={18}/>Duplicate this page</button><button disabled={exporting} onclick={() => { imageInput.click(); menu = false; }}><Icon name="image" size={18}/>Add an image page</button><button disabled={exporting} onclick={() => exportDocument('png')}><Icon name="export" size={18}/>Export this page as PNG</button><button onclick={() => { shortcutsModal = true; menu = false; }}><Icon name="help" size={18}/>Tips & shortcuts</button></div>{/if}
  </header>
  <div class="drawing-toolbar" role="toolbar" aria-label="Drawing tools">
    <div class="history-tools"><button class="icon-button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onclick={undo}><Icon name="undo" size={23}/></button><button class="icon-button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onclick={redo}><Icon name="redo" size={23}/></button></div>
    <div class="main-tools">{#each tools as item}<button class="tool-button" class:active={tool === item.id} aria-label={item.label} aria-pressed={tool === item.id} title={`${item.label} (${item.shortcut})`} onclick={() => tool = item.id}><Icon name={item.id} size={25}/><span>{item.label}</span></button>{/each}</div>
    <div class="toolbar-end"><button class="icon-button" class:pressed={stylusOnly} aria-label="Stylus only mode" aria-pressed={stylusOnly} title="Stylus only: fingers pan, stylus writes" onclick={() => stylusOnly = !stylusOnly}><Icon name="pen" size={21}/><span class="stylus-dot" class:enabled={stylusOnly}></span></button></div>
  </div>
  <div class="tool-options" role="toolbar" aria-label="Tool settings">
    {#if tool === 'hand'}<span class="tool-hint"><Icon name="hand" size={18}/>Drag to move around. Use two fingers to zoom.</span>
    {:else if tool === 'lasso'}<span class="tool-hint"><Icon name="lasso" size={19}/>{selectedCount ? `${selectedCount} selected · Drag to move` : 'Circle ink or text to select it'}</span>{#if selectedCount}<button class="text-button danger" onclick={() => canvasView?.deleteSelection()}><Icon name="trash" size={17}/>Delete selection</button>{/if}
    {:else}
      {#if tool !== 'eraser'}<div class="colour-options">{#each COLORS as c}<button class="colour-dot" class:chosen={color === c} style:--swatch={c} aria-label={`Ink ${c}`} aria-pressed={color === c} onclick={() => color = c}></button>{/each}<label class="custom-colour" title="Custom ink colour"><Icon name="plus" size={17}/><input type="color" aria-label="Custom ink color" bind:value={color}/></label></div><span class="divider"></span>{/if}
      {#if tool === 'shape'}<div class="shape-options">{#each ['rectangle', 'ellipse', 'line'] as s}<button class="icon-button" class:pressed={shape === s} aria-label={`Draw ${s}`} onclick={() => shape = s as Shape}><Icon name={s} size={20}/></button>{/each}</div><span class="divider"></span>{/if}
      {#if tool === 'text'}<span class="tool-hint">Tap anywhere on your page to add text.</span>
      {:else}<div class="width-options">{#each [2, 4, 7, 11] as width}<button class:chosen={size === width} aria-label={`Stroke width ${width}`} aria-pressed={size === width} onclick={() => size = width}><span style:width={`${Math.min(width + 2, 13)}px`} style:height={`${Math.min(width + 2, 13)}px`}></span></button>{/each}</div><span class="width-label">{tool === 'eraser' ? 'Stroke eraser' : `${tool === 'highlighter' ? size * 5 : size} px`}</span>{/if}
    {/if}
    <button class="paper-button" aria-label="Paper settings" onclick={() => paperModal = true}><span class="tiny-paper" data-paper={page.paper}></span><span>{PAPER_LABELS[page.paper]}</span><Icon name="down" size={13}/></button>
  </div>
  <div class="editor-body">
    {#if showPages}<aside class="page-sidebar" aria-label="Pages"><div class="page-sidebar-heading"><span>Pages</span><span>{notebook.pages.length}</span></div><div class="page-list">{#each notebook.pages as p, index (p.id)}<button class="page-thumbnail" class:current={index === pageIndex} aria-label={`Go to page ${index + 1}`} aria-pressed={index === pageIndex} onclick={() => changePage(index)}><PagePreview page={p}/><span>{String(index + 1).padStart(2, '0')}</span></button>{/each}<button class="add-page-thumbnail" onclick={addPage}><Icon name="plus" size={24}/><span>Add page</span></button></div></aside>{/if}
    <div class="canvas-viewport" bind:this={viewport}>
      <div class="paper-stage" style:min-width={`${paperWidth + 64}px`}>
        <div class="paper-sheet" style:width={`${paperWidth}px`}>
          {#key page.id}<NotebookCanvas bind:this={canvasView} {page} {tool} {color} {size} {shape} {stylusOnly} onchange={commit} ontext={point => { textPoint = point; textValue = ''; }} onpan={(dx, dy) => viewport.scrollBy(-dx, -dy)} onzoom={zoomBy} onselect={count => selectedCount = count}/>{/key}
        </div>
        <button class="add-page-inline" onclick={addPage}><Icon name="plus" size={18}/>A little more room · Add page</button>
      </div>
    </div>
  </div>
  <footer class="editor-footer"><div class="page-stepper"><button class="icon-button small" aria-label="Previous page" disabled={pageIndex === 0} onclick={() => changePage(pageIndex - 1)}><Icon name="arrow" size={16}/></button><span>Page <strong>{pageIndex + 1}</strong> of {notebook.pages.length}</span><button class="icon-button small" aria-label="Next page" disabled={pageIndex === notebook.pages.length - 1} onclick={() => changePage(pageIndex + 1)}><Icon name="chevron" size={16}/></button><button class="icon-button small" aria-label="Add page" onclick={addPage}><Icon name="plus" size={18}/></button></div><span class="footer-tip">{stylusOnly ? 'Stylus writes. Fingers move.' : 'A space for every thought.'}</span><div class="zoom-control"><button class="icon-button small" aria-label="Zoom out" onclick={() => zoomBy(.9)}><Icon name="minus" size={16}/></button><button class="zoom-percent" aria-label="Fit page width" title="Fit page width" onclick={() => zoom = 1}>{Math.round(zoom * 100)}%</button><button class="icon-button small" aria-label="Zoom in" onclick={() => zoomBy(1.1)}><Icon name="plus" size={16}/></button><span class="divider"></span><button class="icon-button small" aria-label="Fit page" onclick={() => zoom = 1}><Icon name="expand" size={17}/></button></div></footer>
</div>
<input bind:this={imageInput} type="file" class="hidden-input" accept="image/png,image/jpeg,image/webp" aria-label="Add image" onchange={e => { const file = e.currentTarget.files?.[0]; if (file) void importImage(file); e.currentTarget.value = ''; }}/>
{#if paperModal}<Modal title="Make it your page" onclose={() => paperModal = false}><div class="field-label">Paper style<div class="paper-options">{#each Object.entries(PAPER_LABELS) as [value, label]}<button class:chosen={page.paper === value} onclick={() => setPaper(value as Paper)}><span class="paper-swatch" data-paper={value}></span>{label}</button>{/each}</div></div><div class="field-label">Page colour<div class="page-colours">{#each ['#fffefb', '#ffffff', '#f7f2e6', '#eff5ef', '#edf4fb', '#f7eef2'] as c}<button class:chosen={page.color === c} style:background={c} aria-label={`Paper colour ${c}`} onclick={() => { const next = clone(page); next.color = c; commit(next); }}>{#if page.color === c}<Icon name="check" size={19}/>{/if}</button>{/each}</div></div>{#if page.background}<p class="fine-print">This page has a PDF or image background. Paper patterns appear on pages without imported backgrounds.</p>{/if}<button class="primary-button full-width" onclick={() => paperModal = false}>Done</button></Modal>{/if}
{#if renameModal}<Modal title="Notebook name" onclose={() => renameModal = false}><form onsubmit={e => { e.preventDefault(); notebook.title = title.trim() || 'Untitled notebook'; notebook.updated = Date.now(); renameModal = false; }}><label class="field-label">Name<input class="form-input" bind:value={title} maxlength="120" required/></label><button class="primary-button full-width" type="submit">Save name</button></form></Modal>{/if}
{#if textPoint}<Modal title="A thought in words" onclose={() => textPoint = null}><form onsubmit={e => { e.preventDefault(); addText(); }}><label class="field-label">Text<textarea class="form-input" rows="4" bind:value={textValue} placeholder="Write what's on your mind…" maxlength="5000" required></textarea></label><div class="text-format-options"><label>Size<select class="form-input" bind:value={textSize}>{#each [18, 24, 28, 36, 48, 64] as s}<option value={s}>{s} px</option>{/each}</select></label><label class="checkbox-label"><input type="checkbox" bind:checked={handwriting}/>Handwritten font</label></div><button class="primary-button full-width" type="submit">Add to page</button></form></Modal>{/if}
{#if shortcutsModal}<Modal title="A few little tips" onclose={() => shortcutsModal = false}><div class="tips"><p><strong>Write naturally.</strong> Pen pressure controls ink thickness when your stylus provides it.</p><p><strong>Make space.</strong> Use two fingers to zoom and pan. Enable stylus only mode to let a single finger pan.</p><p><strong>Move an idea.</strong> Circle strokes or text with Lasso, then drag the selection.</p><p><strong>Keyboard shortcuts.</strong> P pen · H highlight · E erase · L lasso · S shapes · T text · V pan. Ctrl+Z undoes; Ctrl+Shift+Z redoes.</p><p><strong>Keep a copy.</strong> Export your notebook as a PDF or back up all notebooks in Settings.</p></div></Modal>{/if}
