<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { copyPage, uid, type Page, type Point, type Stroke, type Shape, type Tool } from './model';
  import { pageDimensions } from './templates';
  import { renderPage, drawStroke } from './render';
  import { insidePolygon, strokeHit, textHit, objectHit, eraseStroke, textBounds } from './geometry';
  import { selectionBounds, transformSelection, copySelection, pasteSelection, type Clipping } from './selection';
  import { preferences, type InkSettings } from './preferences.svelte';
  import { attachNativeInk, refreshNativeInk } from './native-ink';
  import { strokeGeometryPoints } from './ink-geometry';
  import { canvasRenderScale } from './canvas-resolution';
  import { defaultStylus, penContact, penPressure, pointArea, unionArea, type StylusSettings, type PaintArea } from './stylus';

  let { page, tool, ink, shape, filled, stylusOnly, stylus = defaultStylus(), readOnly, zoom = 1, eraseMode, eraseTarget, onchange, oninsert, onedit, onpan, onzoom, onselect }:
    { page: Page; tool: Tool; ink: InkSettings; shape: Shape; filled: boolean; stylusOnly: boolean; readOnly: boolean;
      stylus?: StylusSettings; zoom?: number; eraseMode: 'stroke' | 'partial'; eraseTarget: 'ink' | 'highlighter' | 'all';
      onchange: (page: Page) => void; oninsert: (point: Point) => void; onedit: (id: string) => void;
      onpan: (dx: number, dy: number) => void; onzoom: (factor: number, anchor?: [number, number]) => void; onselect: (count: number) => void } = $props();

  let canvas: HTMLCanvasElement;
  let base: HTMLCanvasElement;
  let ratio = 1, activePointer: number | null = null, live: Stroke | null = null, working: Page | null = null;
  let lasso: Point[] = [], selected: string[] = [], moveStart: Point | null = null;
  let lastClient: [number, number] = [0, 0], lastPen = -10000, lastPinch = 0, gesturing = false;
  let raf = 0, workingVersion = 0, laser: { p: Point; time: number }[] = [], laserTimer: ReturnType<typeof setTimeout>;
  let fullPaint = true, previousArea: PaintArea | null = null, renderedPage: Page | null = null, pendingPen: number | null = null;
  let appendHint: { source: Page; count: number; id: string } | null = null;
  const touches = new Map<number, [number, number]>();
  const effectiveTool = $derived(readOnly ? 'hand' : tool);
  const dimensions = $derived(pageDimensions(page));
  let deviceRatio = $state(1);
  const renderScale = $derived(canvasRenderScale(dimensions.width, dimensions.height, zoom, deviceRatio));

  onMount(() => {
    const updateDeviceRatio = () => deviceRatio = window.devicePixelRatio || 1;
    updateDeviceRatio(); ratio = renderScale; base = document.createElement('canvas');
    canvas.width = dimensions.width * ratio; canvas.height = dimensions.height * ratio;
    window.addEventListener('resize', updateDeviceRatio);
    const detachInk = attachNativeInk(canvas, nativeSettings, acceptNativeStroke, active => {
      lastPen = performance.now();
      canvas.dispatchEvent(new CustomEvent('notetaker-native-ink-activity', { bubbles: true, detail: { active } }));
    });
    return () => { detachInk(); window.removeEventListener('resize', updateDeviceRatio); cancelAnimationFrame(raf); clearTimeout(laserTimer); };
  });
  function nativeSettings() {
    return { enabled: preferences.nativeInk && !readOnly, pageId: page.id, width: dimensions.width, height: dimensions.height,
      tool: effectiveTool, ink: { ...ink }, stylus: { ...stylus } };
  }
  $effect(() => { nativeSettings(); refreshNativeInk(); });
  async function acceptNativeStroke(stroke: Stroke) {
    const next = copyPage(page); next.strokes.push(stroke);
    const append = renderedPage === page && page.texts.length === 0 && !page.objects?.some(object => object.kind === 'tape');
    if (append) {
      const ctx = base.getContext('2d')!; ctx.save(); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); drawStroke(ctx, stroke); ctx.restore();
      appendHint = { source: page, count: page.strokes.length, id: stroke.id };
      previousArea = unionArea(previousArea, pointArea(strokeGeometryPoints(stroke), 2));
    }
    onchange(next);
    await tick();
    if (append && renderedPage === next) { paint(); return; }
    const buffer = document.createElement('canvas'); await renderPage(buffer, next, ratio);
    // The native layer remains visible until these exact outlines have been painted.
    if (canvas?.isConnected && page.id === next.id) {
      base = buffer; renderedPage = next; fullPaint = true; paint();
    }
  }
  $effect(() => {
    const source = page, scale = renderScale; let stale = false;
    const allIds = [...source.strokes, ...source.texts, ...(source.objects || [])].map(o => o.id);
    untrack(() => { selected = selected.filter(id => allIds.includes(id)); onselect(selected.length); });
    const append = appendHint; appendHint = null;
    if (append && renderedPage === append.source && scale === ratio && source.strokes.length === append.count + 1 && source.strokes.at(-1)?.id === append.id) {
      renderedPage = source; schedule(); return;
    }
    const snapshot = source;
    document.fonts.ready.then(async () => {
      if (!base || stale) return;
      const buffer = document.createElement('canvas'); await renderPage(buffer, snapshot, scale);
      if (!stale) { ratio = scale; base = buffer; renderedPage = source; fullPaint = true; canvas.width = buffer.width; canvas.height = buffer.height; paint(); }
    });
    return () => { stale = true; };
  });
  $effect(() => { effectiveTool; untrack(() => { selected = []; onselect(0); laser = []; clearTimeout(laserTimer); schedule(); }); });
  function position(event: PointerEvent): Point {
    const rect = canvas.getBoundingClientRect();
    const pen = event.pointerType === 'pen';
    return [(event.clientX - rect.left + (pen ? stylus.offsetX : 0)) * dimensions.width / rect.width,
      (event.clientY - rect.top + (pen ? stylus.offsetY : 0)) * dimensions.height / rect.height,
      pen ? penPressure(event.pressure, stylus) : .5];
  }
  function bounds() { return selectionBounds(working || page, selected); }
  function paint() {
    if (!canvas || !base) return;
    clearTimeout(laserTimer);
    const now = performance.now(); laser = laser.filter(p => now - p.time < 900);
    const box = bounds();
    let area = unionArea(live ? pointArea(live.points, Math.max(20, live.size * 5)) : null, pointArea(lasso, 5));
    area = unionArea(area, pointArea(laser.map(p => p.p), ink.size + 24));
    if (box) area = unionArea(area, { x: box.x - 12, y: box.y - 12, right: box.right + 12, bottom: box.bottom + 12 });
    const dirty = unionArea(previousArea, area); previousArea = area;
    if (!fullPaint && !dirty) return;
    const x = fullPaint ? 0 : Math.max(0, Math.floor(dirty!.x * ratio)), y = fullPaint ? 0 : Math.max(0, Math.floor(dirty!.y * ratio));
    const right = fullPaint ? canvas.width : Math.min(canvas.width, Math.ceil(dirty!.right * ratio)), bottom = fullPaint ? canvas.height : Math.min(canvas.height, Math.ceil(dirty!.bottom * ratio));
    fullPaint = false;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (right > x && bottom > y) { ctx.clearRect(x, y, right - x, bottom - y); ctx.drawImage(base, x, y, right - x, bottom - y, x, y, right - x, bottom - y); }
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (live) drawStroke(ctx, live);
    if (effectiveTool === 'tape' && lasso.length === 2) {
      const a = lasso[0], b = lasso[1]; ctx.save(); ctx.globalAlpha = .65; ctx.fillStyle = ink.color; ctx.fillRect(a[0], a[1], b[0] - a[0], b[1] - a[1]); ctx.restore();
    } else if (lasso.length) {
      ctx.strokeStyle = '#2586ed'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]); ctx.beginPath();
      lasso.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); ctx.setLineDash([]);
    }
    if (box) {
      ctx.fillStyle = '#2586ed0a'; ctx.fillRect(box.x - 8, box.y - 8, box.right - box.x + 16, box.bottom - box.y + 16);
      ctx.strokeStyle = '#2586ed'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeRect(box.x - 8, box.y - 8, box.right - box.x + 16, box.bottom - box.y + 16); ctx.setLineDash([]);
    }
    for (let i = 1; i < laser.length; i++) {
      ctx.save(); ctx.globalAlpha = 1 - (now - laser[i].time) / 900; ctx.strokeStyle = ink.color; ctx.lineWidth = ink.size; ctx.lineCap = 'round'; ctx.shadowColor = ink.color; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(laser[i - 1].p[0], laser[i - 1].p[1]); ctx.lineTo(laser[i].p[0], laser[i].p[1]); ctx.stroke(); ctx.restore();
    }
    if (laser.length) {
      const last = laser[laser.length - 1]; ctx.save(); ctx.globalAlpha = 1 - (now - last.time) / 900; ctx.fillStyle = ink.color; ctx.shadowColor = ink.color; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(last.p[0], last.p[1], ink.size, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      laserTimer = setTimeout(schedule, 30);
    }
  }
  function schedule() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  async function restoreBase() {
    renderedPage = null;
    const source = page, version = ++workingVersion, buffer = document.createElement('canvas'); await renderPage(buffer, source, ratio);
    if (version === workingVersion) { base = buffer; renderedPage = source; fullPaint = true; schedule(); }
  }
  async function drawWorking() {
    if (!working) return;
    renderedPage = null;
    const version = ++workingVersion, snapshot = copyPage(working), buffer = document.createElement('canvas');
    await renderPage(buffer, snapshot, ratio);
    if (working && version === workingVersion) { base = buffer; fullPaint = true; schedule(); }
  }
  function erase(point: Point) {
    working ??= copyPage(page);
    working.strokes = working.strokes.flatMap(s => {
      if (eraseTarget === 'highlighter' && s.tool !== 'highlighter') return [s];
      return eraseMode === 'partial' ? eraseStroke(s, point, ink.size / 2) : strokeHit(s, point, ink.size / 2) ? [] : [s];
    });
    if (eraseTarget === 'all') { working.texts = working.texts.filter(t => !textHit(t, point)); working.objects = working.objects?.filter(o => !objectHit(o, point)); }
    void drawWorking();
  }
  function pointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.pointerType === 'pen') {
      lastPen = performance.now();
      if (!penContact(event, stylus)) {
        if (event.buttons & 33) { pendingPen = event.pointerId; canvas.setPointerCapture(event.pointerId); }
        return;
      }
      pendingPen = null;
    }
    if (event.pointerType === 'touch') {
      if (performance.now() - lastPen < 800) return;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size >= 2) {
        live = null; lasso = []; working = null; activePointer = null; gesturing = true; void restoreBase();
        const pts = [...touches.values()]; lastPinch = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        canvas.setPointerCapture(event.pointerId); schedule(); return;
      }
      if (stylusOnly && effectiveTool !== 'hand') { canvas.setPointerCapture(event.pointerId); return; }
    }
    if (activePointer !== null || gesturing) return;
    activePointer = event.pointerId; canvas.setPointerCapture(event.pointerId);
    const p = position(event); lastClient = [event.clientX, event.clientY];
    const tape = [...(page.objects || [])].reverse().find(o => o.kind === 'tape' && objectHit(o, p));
    if (tape && ['hand', 'tape'].includes(effectiveTool)) { const next = copyPage(page); next.objects = next.objects?.map(o => o.id === tape.id && o.kind === 'tape' ? { ...o, revealed: !o.revealed } : o); onchange(next); activePointer = null; return; }
    if (['text', 'sticky', 'sticker', 'table'].includes(effectiveTool)) {
      const existing = [...(page.objects || []), ...page.texts].reverse().find(o => 'kind' in o ? o.kind === effectiveTool && objectHit(o, p) : effectiveTool === 'text' && textHit(o, p));
      if (existing) onedit(existing.id); else oninsert(p); activePointer = null; return;
    }
    if (effectiveTool === 'image') { oninsert(p); activePointer = null; return; }
    if (effectiveTool === 'laser') { laser.push({ p, time: performance.now() }); schedule(); return; }
    if (effectiveTool === 'eraser') { erase(p); return; }
    if (effectiveTool === 'lasso') {
      const box = bounds();
      if (box && p[0] >= box.x - 8 && p[0] <= box.right + 8 && p[1] >= box.y - 8 && p[1] <= box.bottom + 8) { moveStart = p; working = copyPage(page); }
      else {
        selected = []; onselect(0); lasso = [p];
        const hit = [...(page.objects || [])].reverse().find(o => objectHit(o, p)) || [...page.texts].reverse().find(t => textHit(t, p));
        if (hit) { selected = [hit.id]; onselect(1); moveStart = p; working = copyPage(page); lasso = []; }
      }
      schedule(); return;
    }
    if (effectiveTool === 'hand') return;
    if (effectiveTool === 'tape') { lasso = [p]; schedule(); return; }
    live = { id: uid(), tool: effectiveTool === 'shape' ? shape : effectiveTool as Stroke['tool'], color: ink.color, size: ink.size, opacity: ink.opacity, smoothing: ink.smoothing, nib: ink.nib, filled, pressure: event.pointerType === 'pen' && stylus.pressureEnabled, streamline: event.pointerType === 'pen' ? stylus.stabilization : ink.smoothing * .54, constantWidth: event.pointerType === 'pen' && !stylus.pressureEnabled, points: [p] };
    schedule();
  }
  function pointerMove(event: PointerEvent) {
    if (event.pointerType === 'pen') lastPen = performance.now();
    if (event.pointerType === 'pen' && pendingPen === event.pointerId && penContact(event, stylus)) pointerDown(event);
    if (event.pointerType === 'pen' && activePointer === event.pointerId && !penContact(event, stylus)) { finish(event); return; }
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      const old = touches.get(event.pointerId)!; touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size >= 2) {
        const pts = [...touches.values()], distance = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        if (lastPinch > 0 && distance > 0) onzoom(distance / lastPinch, [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2]);
        onpan((event.clientX - old[0]) / 2, (event.clientY - old[1]) / 2); lastPinch = distance; return;
      }
      if (stylusOnly && activePointer === null) { onpan(event.clientX - old[0], event.clientY - old[1]); return; }
    }
    if (activePointer !== event.pointerId) return;
    if (effectiveTool === 'hand') { onpan(event.clientX - lastClient[0], event.clientY - lastClient[1]); lastClient = [event.clientX, event.clientY]; return; }
    const p = position(event);
    if (effectiveTool === 'laser') { laser.push({ p, time: performance.now() }); schedule(); return; }
    if (effectiveTool === 'eraser') { erase(p); return; }
    if (effectiveTool === 'lasso') {
      if (moveStart && working) { working = transformSelection(page, selected, p[0] - moveStart[0], p[1] - moveStart[1]); void drawWorking(); }
      else lasso.push(p);
    } else if (effectiveTool === 'tape') lasso = [lasso[0], p];
    else if (live) {
      if (effectiveTool === 'shape') live.points = [live.points[0], p];
      else { const events = event.getCoalescedEvents?.() || []; (events.length ? events : [event]).forEach(e => { if (e.pointerType !== 'pen' || penContact(e, stylus)) live!.points.push(position(e)); }); }
    }
    schedule();
  }
  function finish(event: PointerEvent) {
    if (pendingPen === event.pointerId) pendingPen = null;
    touches.delete(event.pointerId);
    if (gesturing) { if (touches.size === 0) { gesturing = false; lastPinch = 0; } return; }
    if (activePointer !== event.pointerId) return;
    activePointer = null; workingVersion++;
    const cancelled = event.type === 'pointercancel';
    if (!cancelled && live) {
      const next = copyPage(page); next.strokes.push(live);
      // Text and study tape render above ink; appending directly would cover them.
      if (renderedPage === page && page.texts.length === 0 && !page.objects?.some(object => object.kind === 'tape')) {
        const ctx = base.getContext('2d')!; ctx.save(); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); drawStroke(ctx, live); ctx.restore();
        appendHint = { source: page, count: page.strokes.length, id: live.id };
      }
      onchange(next);
    }
    else if (!cancelled && working && (working.strokes.length !== page.strokes.length || working.strokes.some((s, i) => s !== page.strokes[i]) || working.texts.length !== page.texts.length || working.texts.some((t, i) => t !== page.texts[i]) || working.objects?.length !== page.objects?.length || working.objects?.some((o, i) => o !== page.objects?.[i]))) onchange(working);
    else if (!cancelled && effectiveTool === 'tape' && lasso.length === 2) {
      const a = lasso[0], b = lasso[1], next = copyPage(page);
      if (Math.abs(b[0] - a[0]) > 8 && Math.abs(b[1] - a[1]) > 8) { (next.objects ??= []).push({ id: uid(), kind: 'tape', x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), width: Math.abs(b[0] - a[0]), height: Math.abs(b[1] - a[1]), color: ink.color, revealed: false }); onchange(next); }
    } else if (!cancelled && lasso.length > 2) {
      const included = (x: number, y: number) => insidePolygon([x, y, .5], lasso);
      selected = [...page.strokes.filter(s => strokeGeometryPoints(s).some(p => insidePolygon([p[0], p[1], .5], lasso))).map(s => s.id), ...page.texts.filter(t => { const b = textBounds(t); return included((b.x + b.right) / 2, (b.y + b.bottom) / 2); }).map(t => t.id), ...(page.objects || []).filter(o => included(o.x + o.width / 2, o.y + o.height / 2)).map(o => o.id)];
      onselect(selected.length);
    }
    live = null; lasso = []; working = null; moveStart = null;
    if (cancelled) void restoreBase(); else schedule();
  }
  export function deleteSelection() {
    if (!selected.length) return;
    const next = copyPage(page); next.strokes = next.strokes.filter(s => !selected.includes(s.id)); next.texts = next.texts.filter(t => !selected.includes(t.id)); next.objects = next.objects?.filter(o => !selected.includes(o.id));
    selected = []; onselect(0); onchange(next);
  }
  export function finishInteraction() { window.NotetakerInk?.finish(); if (activePointer !== null) finish({ pointerId: activePointer, type: 'pointerup' } as PointerEvent); }
  export function copy(): Clipping { return copySelection(page, selected); }
  export function paste(clipping: Clipping) { const result = pasteSelection(page, clipping); selected = result.ids; onselect(selected.length); onchange(result.page); }
  export function resizeSelection(factor: number) { const b = bounds(); if (b) { onchange(transformSelection(page, selected, 0, 0, factor, [b.x, b.y, .5])); schedule(); } }
  export function editSelection() { if (selected.length === 1 && (page.texts.some(t => t.id === selected[0]) || page.objects?.some(o => o.id === selected[0] && ['sticky', 'table'].includes(o.kind)))) onedit(selected[0]); }
  export function select(ids: string[]) { selected = ids; onselect(ids.length); schedule(); }
</script>

<canvas bind:this={canvas} class="ink-canvas" class:pan-cursor={effectiveTool === 'hand'} class:text-cursor={effectiveTool === 'text'}
  aria-label="Notebook page. Draw with your stylus or mouse; use two fingers to zoom and pan."
  data-testid="ink-canvas" onpointerdown={pointerDown} onpointermove={pointerMove}
  onpointerup={finish} onpointercancel={finish} oncontextmenu={e => e.preventDefault()}></canvas>
