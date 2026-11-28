<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { copyPage, uid, type Page, type Point, type Stroke, type Shape, type Tool } from './model';
  import { pageDimensions } from './templates';
  import { renderPage, drawStroke } from './render';
  import { glitterParticles, type GlitterParticle } from './glitter';
  import { insidePolygon, strokeHit, textHit, objectHit, eraseStroke, textBounds } from './geometry';
  import { selectionBounds, transformSelection, copySelection, pasteSelection, type Clipping } from './selection';
  import { preferences, type InkSettings } from './preferences.svelte';
  import { attachNativeInk, refreshNativeInk } from './native-ink';
  import { strokeGeometryPoints } from './ink-geometry';
  import { canvasRenderScale } from './canvas-resolution';
  import { defaultStylus, penContact, penPressure, pointArea, unionArea, type StylusSettings, type PaintArea } from './stylus';

  import { recolorSweep, type RecolorTarget } from './recolor';
  import { SHAPE_HOLD_MS, SHAPE_HOLD_TOLERANCE, snapHeldStroke } from './shape-snap';
  import ShapeEditOverlay from './ShapeEditOverlay.svelte';
  import { isShapeStroke, shapeHit, moveShape, resizeShape, sameShapeGeometry, type ShapeHandle, type ShapeStroke } from './shape-edit';

  let { page, tool, ink, shape, filled, stylusOnly, stylus = defaultStylus(), readOnly, zoom = 1, eraseMode, eraseTarget, recolorTarget = 'all', onchange, oninsert, onedit, onpan, onzoom, onselect, onshapeselection, ontouchcontact }:
    { page: Page; tool: Tool; ink: InkSettings; shape: Shape; filled: boolean; stylusOnly: boolean; readOnly: boolean;
      stylus?: StylusSettings; zoom?: number; recolorTarget?: RecolorTarget; eraseMode: 'stroke' | 'partial'; eraseTarget: 'ink' | 'highlighter' | 'all';
      ontouchcontact?: (pointerId: number, accepted: boolean) => void;
      onshapeselection?: (canEdit: boolean) => void;
      onchange: (page: Page) => void; oninsert: (point: Point) => void; onedit: (id: string) => void;
      onpan: (dx: number, dy: number) => void; onzoom: (factor: number, anchor?: [number, number], pan?: [number, number]) => void; onselect: (count: number) => void } = $props();

  let canvas: HTMLCanvasElement;
  let base: HTMLCanvasElement;
  let ratio = 1, activePointer: number | null = null, live: Stroke | null = null, working: Page | null = null;
  let lasso: Point[] = [], selected: string[] = [], moveStart: Point | null = null;
  let selectedShapeId = $state<string | null>(null);
  let shapeDraft = $state.raw<ShapeStroke | null>(null), shapeOriginal = $state.raw<ShapeStroke | null>(null);
  let shapeMove: { start: Point; stroke: ShapeStroke } | null = null;
  let resizeStart: ShapeStroke | null = null;
  let touchShapeTap: { id: number; start: Point } | null = null;
  const selectedShape = $derived(page.strokes.find(stroke => stroke.id === selectedShapeId && isShapeStroke(stroke)) as ShapeStroke | undefined);
  let baseExcludedShape: string | null = null;
  let recolorPoint: Point | null = null, eraserPoint: Point | null = null;
  function recolor(point: Point) {
    const source = working || page;
    const next = recolorSweep(source, recolorPoint || point, point, ink.size / 2, ink.color, recolorTarget);
    recolorPoint = point;
    if (next !== source) working = next;
    return next !== source;
  }
  let lastClient: [number, number] = [0, 0], lastPinch = 0, gesturing = false;
  let penPointer: number | null = null, nativePenDown = false;
  let smileyPoint: Point | null = null;
  let shapeHold: { x: number; y: number; since: number } | null = null;
  function trackShapeHold(event: PointerEvent) {
    if (!shapeHold || Math.hypot(event.clientX - shapeHold.x, event.clientY - shapeHold.y) > SHAPE_HOLD_TOLERANCE) {
      shapeHold = { x: event.clientX, y: event.clientY, since: event.timeStamp };
    }
  }
  let raf = 0, workingVersion = 0, laser: { p: Point; time: number }[] = [], laserTimer: ReturnType<typeof setTimeout>;
  let fullPaint = true, previousArea: PaintArea | null = null, renderedPage: Page | null = null, pendingPen: number | null = null;
  let appendHint: { source: Page; count: number; id: string } | null = null;
  const glitterDuration = 3000, glitterInterval = 125;
  type SparkleGroup = { stroke: Stroke; particles: GlitterParticle[] };
  let sparkleGroups: SparkleGroup[] = [], sparkleUntil = 0;
  let sparkleTimer: ReturnType<typeof setTimeout>, glitterRestart: ReturnType<typeof setTimeout>;
  let glitterVisible = false, reducedMotion = false, glitterMounted = false;
  function stopGlitter() {
    sparkleGroups = []; clearTimeout(sparkleTimer); clearTimeout(glitterRestart); schedule();
  }
  function canTwinkle() { return glitterMounted && glitterVisible && !document.hidden && !reducedMotion; }
  function restartPageGlitter() {
    stopGlitter();
    if (!canTwinkle()) return;
    // Wait for scrolling/zooming to settle; never run effects during a gesture.
    glitterRestart = setTimeout(() => {
      if (!canTwinkle() || activePointer !== null || working || !canvas || renderedPage !== page) return;
      const rect = canvas.getBoundingClientRect(), viewport = canvas.closest('.canvas-viewport')?.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const left = Math.max(0, viewport?.left ?? 0, rect.left), top = Math.max(0, viewport?.top ?? 0, rect.top);
      const right = Math.min(window.innerWidth, viewport?.right ?? window.innerWidth, rect.right);
      const bottom = Math.min(window.innerHeight, viewport?.bottom ?? window.innerHeight, rect.bottom);
      if (right <= left || bottom <= top) return;
      const visible = { x: (left - rect.left) * dimensions.width / rect.width, y: (top - rect.top) * dimensions.height / rect.height,
        right: (right - rect.left) * dimensions.width / rect.width, bottom: (bottom - rect.top) * dimensions.height / rect.height };
      // Bound both particle work and envelope reconstruction. Very complex strokes
      // retain static glitter instead of creating a periodic rendering load.
      const first = Math.max(0, page.strokes.length - 256);
      if (!page.strokes.slice(first).some(s => s.glitter || s.nib === 'glitter')) return;
      const covers = page.strokes.slice(first).map(s => pointArea(strokeGeometryPoints(s), s.size + 5));
      for (let i = page.strokes.length - 1; i >= first && sparkleGroups.length < 4; i--) {
        const stroke = page.strokes[i];
        if (!(stroke.glitter || stroke.nib === 'glitter') || stroke.points.length > 2048 || stroke.inkGeometry) continue;
        const particles = glitterParticles(stroke, 12).filter(p => p.x >= visible.x && p.x <= visible.right && p.y >= visible.y && p.y <= visible.bottom
          && !page.texts.some(t => { const b = textBounds(t); return p.x + 5 >= b.x && p.x - 5 <= b.right && p.y + 5 >= b.y && p.y - 5 <= b.bottom; })
          && !page.objects?.some(o => o.kind === 'tape' && p.x + 5 >= o.x && p.x - 5 <= o.x + o.width && p.y + 5 >= o.y && p.y - 5 <= o.y + o.height)
          && !covers.slice(i + 1 - first).some(b => b && p.x >= b.x && p.x <= b.right && p.y >= b.y && p.y <= b.bottom));
        if (particles.length) sparkleGroups.push({ stroke, particles });
      }
      if (sparkleGroups.length) { sparkleUntil = performance.now() + glitterDuration; schedule(); }
    }, 150);
  }
  function updateGlitter() {
    if (!live || !(live.glitter || live.nib === 'glitter') || !canTwinkle()) return;
    clearTimeout(glitterRestart);
    sparkleGroups = [{ stroke: live, particles: glitterParticles({ ...live, points: live.points.slice(-12) }, 48) }];
    sparkleUntil = performance.now() + glitterDuration;
  }
  const touches = new Map<number, [number, number]>();
  const effectiveTool = $derived(readOnly ? 'hand' : tool);
  const dimensions = $derived(pageDimensions(page));
  let deviceRatio = $state(1);
  let rasterZoom = $state(untrack(() => zoom));
  const renderScale = $derived(canvasRenderScale(dimensions.width, dimensions.height, rasterZoom, deviceRatio));
  // Scale the existing bitmap during a pinch; refresh its resolution once zoom settles.
  $effect(() => {
    const target = zoom;
    if (target === untrack(() => rasterZoom)) return;
    const timer = setTimeout(() => rasterZoom = target, 120);
    return () => clearTimeout(timer);
  });

  onMount(() => {
    glitterMounted = true;
    const updateDeviceRatio = () => deviceRatio = window.devicePixelRatio || 1;
    updateDeviceRatio(); ratio = renderScale; base = document.createElement('canvas');
    canvas.width = dimensions.width * ratio; canvas.height = dimensions.height * ratio;
    window.addEventListener('resize', updateDeviceRatio);
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motionChanged = () => { reducedMotion = motion.matches; if (reducedMotion) stopGlitter(); else restartPageGlitter(); };
    const visibilityChanged = () => { if (document.hidden) stopGlitter(); else restartPageGlitter(); };
    motionChanged(); motion.addEventListener('change', motionChanged);
    document.addEventListener('visibilitychange', visibilityChanged);
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      glitterVisible = entries.some(entry => entry.isIntersecting); if (!glitterVisible) stopGlitter(); else restartPageGlitter();
    });
    observer?.observe(canvas);
    if (!observer) { glitterVisible = true; restartPageGlitter(); }
    const viewport = canvas.closest('.canvas-viewport');
    viewport?.addEventListener('scroll', restartPageGlitter, { passive: true });
    window.addEventListener('resize', restartPageGlitter);
    const detachInk = attachNativeInk(canvas, nativeSettings, acceptNativeStroke, active => {
      canvas.dispatchEvent(new CustomEvent('notetaker-native-ink-activity', { bubbles: true, detail: { active } }));
    });
    const inputListeners = new AbortController();
    const capture = { capture: true, signal: inputListeners.signal };
    window.addEventListener('pointerdown', penDown, capture);
    window.addEventListener('pointerup', penEnd, capture);
    window.addEventListener('pointercancel', penEnd, capture);
    window.addEventListener('lostpointercapture', penEnd, capture);
    window.addEventListener('notetaker-native-ink-started', nativePenStart, capture);
    window.addEventListener('notetaker-native-ink-contact-ended', nativePenEnd, capture);
    window.addEventListener('blur', resetPen, { signal: inputListeners.signal });
    return () => { inputListeners.abort(); glitterMounted = false; clearTimeout(glitterRestart); viewport?.removeEventListener('scroll', restartPageGlitter); window.removeEventListener('resize', restartPageGlitter); detachInk(); observer?.disconnect(); motion.removeEventListener('change', motionChanged); document.removeEventListener('visibilitychange', visibilityChanged); window.removeEventListener('resize', updateDeviceRatio); cancelAnimationFrame(raf); clearTimeout(laserTimer); clearTimeout(sparkleTimer); };
  });
  function nativeSettings() {
    return { enabled: preferences.nativeInk && !readOnly, pageId: page.id, width: dimensions.width, height: dimensions.height,
      tool: effectiveTool, ink: { ...ink }, stylus: { ...stylus } };
  }
  $effect(() => { nativeSettings(); refreshNativeInk(); });
  async function acceptNativeStroke(stroke: Stroke) {
    const next = copyPage(page); next.strokes.push(stroke);
    const append = !baseExcludedShape && renderedPage === page && page.texts.length === 0 && !page.objects?.some(object => object.kind === 'tape');
    if (append) {
      const ctx = base.getContext('2d')!; ctx.save(); ctx.setTransform(ratio, 0, 0, ratio, 0, 0); drawStroke(ctx, stroke); ctx.restore();
      appendHint = { source: page, count: page.strokes.length, id: stroke.id };
      previousArea = unionArea(previousArea, pointArea(strokeGeometryPoints(stroke), 2));
    }
    onchange(next);
    await tick();
    if (append && renderedPage === next) { paint(); return; }
    const buffer = document.createElement('canvas'); await renderPage(buffer, next, ratio);
    // The native layer remains visible until the committed stroke or snapped shape has been painted.
    if (canvas?.isConnected && page.id === next.id) {
      base = buffer; renderedPage = next; baseExcludedShape = null; fullPaint = true; paint();
    }
  }
  $effect(() => {
    const source = page, scale = renderScale, excludedShape = shapeOriginal?.id ?? null; let stale = false;
    const allIds = [...source.strokes, ...source.texts, ...(source.objects || [])].map(o => o.id);
    untrack(() => { selected = selected.filter(id => allIds.includes(id)); onselect(selected.length); });
    const append = appendHint; appendHint = null;
    if (append && !excludedShape && !baseExcludedShape && renderedPage === append.source && scale === ratio && source.strokes.length === append.count + 1 && source.strokes.at(-1)?.id === append.id) {
      renderedPage = source; schedule(); return;
    }
    const snapshot = excludedShape ? { ...source, strokes: source.strokes.filter(stroke => stroke.id !== excludedShape) } : source;
    document.fonts.ready.then(async () => {
      if (!base || stale) return;
      const buffer = document.createElement('canvas'); await renderPage(buffer, snapshot, scale);
      if (!stale) { ratio = scale; base = buffer; renderedPage = source; baseExcludedShape = excludedShape; fullPaint = true; canvas.width = buffer.width; canvas.height = buffer.height; paint(); restartPageGlitter(); }
    });
    return () => { stale = true; };
  });
  $effect(() => { effectiveTool; ink.nib; ink.glitter; untrack(() => { stopGlitter(); }); });
  $effect(() => { page; zoom; untrack(restartPageGlitter); });
  $effect(() => { effectiveTool; untrack(() => { selected = []; onselect(0); laser = []; eraserPoint = null; clearTimeout(laserTimer); schedule(); }); });
  $effect(() => { if (effectiveTool === 'eraser') { ink.size; schedule(); } });
  $effect(() => { if (effectiveTool !== 'shape') untrack(clearShapeEditing); });
  $effect(() => {
    if (shapeOriginal && shapeOriginal !== selectedShape) cancelShapeDraft();
  });
  $effect(() => {
    const canEdit = effectiveTool === 'shape' && !shapeDraft && !!selectedShape;
    untrack(() => onshapeselection?.(canEdit));
  });

  function pickShape(point: Point) {
    selectedShapeId = null;
    for (let index = page.strokes.length - 1; index >= 0; index--) {
      const stroke = page.strokes[index];
      if (isShapeStroke(stroke) && shapeHit(stroke, point, 10 / zoom)) {
        selectedShapeId = stroke.id;
        break;
      }
    }
  }
  function setShapeDraft(stroke: ShapeStroke | null) {
    shapeDraft = stroke;
    schedule();
  }
  export function hasShapeDraft() { return !!shapeDraft; }
  export function editShape() {
    if (effectiveTool !== 'shape' || !selectedShape || shapeDraft) return;
    shapeOriginal = selectedShape;
    setShapeDraft(selectedShape);
  }
  export function cancelShapeDraft() {
    if (!shapeDraft) return;
    shapeOriginal = null;
    shapeMove = null;
    resizeStart = null;
    setShapeDraft(null);
  }
  export function clearShapeEditing() {
    cancelShapeDraft();
    selectedShapeId = null;
    touchShapeTap = null;
    if (live && isShapeStroke(live)) { live = null; schedule(); }
  }
  function applyShapeDraft() {
    const draft = shapeDraft, original = shapeOriginal;
    if (!draft || shapeMove || resizeStart) return;
    cancelShapeDraft();
    if (original && (original !== selectedShape || sameShapeGeometry(draft, original))) return;
    const next = copyPage(page);
    if (original) next.strokes = next.strokes.map(stroke => stroke.id === draft.id ? draft : stroke);
    else next.strokes.push(draft);
    selectedShapeId = draft.id;
    onchange(next);
  }
  function resizeDraft(handle: ShapeHandle, dx: number, dy: number, first: boolean) {
    if (first && !shapeMove) resizeStart = shapeDraft;
    if (resizeStart) setShapeDraft(resizeShape(resizeStart, handle, dx, dy, dimensions));
  }
  function finishResize(cancelled: boolean) {
    if (cancelled && resizeStart) setShapeDraft(resizeStart);
    resizeStart = null;
  }
  function position(event: PointerEvent): Point {
    const rect = canvas.getBoundingClientRect();
    const pen = event.pointerType === 'pen';
    return [(event.clientX - rect.left + (pen ? stylus.offsetX : 0)) * dimensions.width / rect.width,
      (event.clientY - rect.top + (pen ? stylus.offsetY : 0)) * dimensions.height / rect.height,
      pen ? penPressure(event.pressure, stylus) : .5];
  }
  function shapePoint(point: Point): Point {
    return [Math.max(0, Math.min(dimensions.width, point[0])), Math.max(0, Math.min(dimensions.height, point[1])), point[2]];
  }
  function bounds() { return selectionBounds(working || page, selected); }
  function paint() {
    if (!canvas || !base) return;
    clearTimeout(laserTimer);
    clearTimeout(sparkleTimer);
    const now = performance.now(); laser = laser.filter(p => now - p.time < 900);
    if (now >= sparkleUntil || !canTwinkle()) sparkleGroups = [];
    const box = bounds();
    const draft = effectiveTool === 'shape' && (!shapeOriginal || baseExcludedShape === shapeOriginal.id) ? shapeDraft : null;
    let area = unionArea(live ? pointArea(live.points, Math.max(20, live.size * 5)) : null, pointArea(lasso, 5));
    if (draft) area = unionArea(area, pointArea(strokeGeometryPoints(draft), Math.max(20, draft.size * 5)));
    area = unionArea(area, pointArea(laser.map(p => p.p), ink.size + 24));
    area = unionArea(area, pointArea(sparkleGroups.flatMap(group => group.particles.map(p => [p.x, p.y, .5] as Point)), 6));
    if (effectiveTool === 'recolor' && recolorPoint) area = unionArea(area, pointArea([recolorPoint], ink.size / 2 + 3));
    const eraser = effectiveTool === 'eraser' ? eraserPoint : null;
    const eraserRadius = ink.size / 2, dotScale = Math.min(1 / zoom, eraserRadius / 3);
    if (eraser) area = unionArea(area, pointArea([eraser], eraserRadius + dotScale * 2 + 1));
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
    if (draft) drawStroke(ctx, draft);
    if (effectiveTool === 'recolor' && recolorPoint) {
      ctx.save(); ctx.strokeStyle = ink.color; ctx.lineWidth = 1; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(recolorPoint[0], recolorPoint[1], ink.size / 2, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (eraser) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.setLineDash([0, 4 * dotScale]);
      ctx.beginPath(); ctx.arc(eraser[0], eraser[1], eraserRadius, 0, Math.PI * 2);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3 * dotScale; ctx.stroke();
      ctx.strokeStyle = '#202632'; ctx.lineWidth = 1.5 * dotScale; ctx.stroke();
      ctx.restore();
    }
    if (sparkleGroups.length) {
      for (const group of sparkleGroups) drawStroke(ctx, group.stroke, true, { particles: group.particles, phase: Math.floor(now / glitterInterval) });
      sparkleTimer = setTimeout(schedule, glitterInterval);
    }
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
    if (version === workingVersion && !shapeOriginal) { base = buffer; renderedPage = source; baseExcludedShape = null; fullPaint = true; schedule(); }
  }
  async function drawWorking() {
    if (!working) return;
    renderedPage = null;
    const version = ++workingVersion, snapshot = copyPage(working), buffer = document.createElement('canvas');
    await renderPage(buffer, snapshot, ratio);
    if (working && version === workingVersion) { base = buffer; fullPaint = true; schedule(); }
  }
  function erase(point: Point) {
    previewEraser(point);
    working ??= copyPage(page);
    working.strokes = working.strokes.flatMap(s => {
      if (eraseTarget === 'highlighter' && s.tool !== 'highlighter') return [s];
      return eraseMode === 'partial' ? eraseStroke(s, point, ink.size / 2) : strokeHit(s, point, ink.size / 2) ? [] : [s];
    });
    if (eraseTarget === 'all') { working.texts = working.texts.filter(t => !textHit(t, point)); working.objects = working.objects?.filter(o => !objectHit(o, point)); }
    void drawWorking();
  }
  function previewEraser(point: Point | null) {
    if (!point && !eraserPoint) return;
    eraserPoint = point && point[0] >= 0 && point[0] <= dimensions.width && point[1] >= 0 && point[1] <= dimensions.height ? point : null;
    schedule();
  }
  function rejectCurrentTouches() {
    touchShapeTap = null;
    if (!touches.size) return;
    // A contact admitted before the pen stays rejected until a new pointerdown.
    const touchPointer = activePointer !== null && touches.has(activePointer) ? activePointer : null;
    for (const id of touches.keys()) ontouchcontact?.(id, false);
    touches.clear();
    gesturing = false;
    lastPinch = 0;
    if (touchPointer !== null) finish({ pointerId: touchPointer, pointerType: 'touch', type: 'pointercancel' } as PointerEvent);
  }
  function isInkCanvas(target: EventTarget | null) {
    return target instanceof HTMLCanvasElement && target.classList.contains('ink-canvas');
  }
  function penDown(event: PointerEvent) {
    if (event.pointerType !== 'pen' || !isInkCanvas(event.target)) return;
    penPointer = event.pointerId;
    rejectCurrentTouches();
  }
  function penEnd(event: PointerEvent) {
    if (penPointer === event.pointerId) penPointer = null;
  }
  function nativePenStart() {
    nativePenDown = true;
    rejectCurrentTouches();
  }
  function nativePenEnd() { nativePenDown = false; }
  function resetPen() {
    penPointer = null;
    nativePenDown = false;
    rejectCurrentTouches();
  }
  function pointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.pointerType === 'pen') {
      if (!penContact(event, stylus)) {
        if (event.buttons & 33) { pendingPen = event.pointerId; canvas.setPointerCapture(event.pointerId); }
        return;
      }
      pendingPen = null;
    }
    if (event.pointerType === 'touch') {
      if (penPointer !== null || nativePenDown) return;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      ontouchcontact?.(event.pointerId, true);
      if (touches.size >= 2) {
        previewEraser(null); shapeHold = null;
        if (shapeMove) setShapeDraft(shapeMove.stroke);
        shapeMove = null; touchShapeTap = null;
        live = null; lasso = []; working = null; recolorPoint = null; smileyPoint = null; activePointer = null; gesturing = true;
        if (!shapeDraft) void restoreBase();
        const pts = [...touches.values()]; lastPinch = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        canvas.setPointerCapture(event.pointerId); schedule(); return;
      }
      if (stylusOnly && effectiveTool !== 'hand') {
        canvas.setPointerCapture(event.pointerId);
        const point = position(event);
        if (effectiveTool === 'shape' && !shapeDraft) touchShapeTap = { id: event.pointerId, start: point };
        if (effectiveTool !== 'shape' || !shapeDraft || !shapeHit(shapeDraft, point, 10 / zoom)) return;
      }
    }
    if (activePointer !== null || gesturing) return;
    stopGlitter();
    activePointer = event.pointerId; canvas.setPointerCapture(event.pointerId);
    const p = position(event); lastClient = [event.clientX, event.clientY];
    if (effectiveTool === 'shape' && shapeDraft) {
      if (!resizeStart && shapeHit(shapeDraft, p, 10 / zoom)) shapeMove = { start: p, stroke: shapeDraft };
      return;
    }
    if (effectiveTool === 'smiley') { smileyPoint = p; return; }
    const tape = [...(page.objects || [])].reverse().find(o => o.kind === 'tape' && objectHit(o, p));
    if (tape && ['hand', 'tape'].includes(effectiveTool)) { const next = copyPage(page); next.objects = next.objects?.map(o => o.id === tape.id && o.kind === 'tape' ? { ...o, revealed: !o.revealed } : o); onchange(next); activePointer = null; return; }
    if (['text', 'sticky', 'sticker', 'table'].includes(effectiveTool)) {
      const existing = [...(page.objects || []), ...page.texts].reverse().find(o => 'kind' in o ? o.kind === effectiveTool && objectHit(o, p) : effectiveTool === 'text' && textHit(o, p));
      if (existing) onedit(existing.id); else oninsert(p); activePointer = null; return;
    }
    if (effectiveTool === 'image') { oninsert(p); activePointer = null; return; }
    if (effectiveTool === 'laser') { laser.push({ p, time: performance.now() }); schedule(); return; }
    if (effectiveTool === 'eraser') { erase(p); return; }
    if (effectiveTool === 'recolor') { recolorPoint = null; if (recolor(p)) void drawWorking(); schedule(); return; }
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
    live = { id: uid(), tool: effectiveTool === 'shape' ? shape : effectiveTool as Stroke['tool'], color: ink.color, size: ink.size, opacity: ink.opacity, smoothing: ink.smoothing, nib: ink.nib, glitter: ['pen', 'brush', 'highlighter'].includes(effectiveTool) && ink.glitter === true, filled, pressure: event.pointerType === 'pen' && stylus.pressureEnabled, streamline: event.pointerType === 'pen' ? stylus.stabilization : ink.smoothing * .54, constantWidth: event.pointerType === 'pen' && !stylus.pressureEnabled, points: [p] };
    if (live.tool === 'pen') trackShapeHold(event);
    updateGlitter();
    schedule();
  }
  function pointerMove(event: PointerEvent) {
    if (event.pointerType === 'pen' && pendingPen === event.pointerId && penContact(event, stylus)) pointerDown(event);
    if (event.pointerType === 'pen' && activePointer === event.pointerId && !penContact(event, stylus)) {
      if (effectiveTool !== 'smiley') finish(event);
      return;
    }
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      const old = touches.get(event.pointerId)!; touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touchShapeTap?.id === event.pointerId) {
        const p = position(event);
        if (Math.hypot(p[0] - touchShapeTap.start[0], p[1] - touchShapeTap.start[1]) * zoom > 5) touchShapeTap = null;
      }
      if (touches.size >= 2) {
        const pts = [...touches.values()], distance = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        if (lastPinch > 0 && distance > 0) onzoom(distance / lastPinch,
          [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2],
          [(event.clientX - old[0]) / 2, (event.clientY - old[1]) / 2]);
        lastPinch = distance; return;
      }
      if (stylusOnly && activePointer === null) { onpan(event.clientX - old[0], event.clientY - old[1]); return; }
    }
    if (activePointer !== event.pointerId) {
      if (activePointer === null && !gesturing && effectiveTool === 'eraser' && event.pointerType !== 'touch') previewEraser(position(event));
      return;
    }
    if (effectiveTool === 'smiley') {
      const dx = event.clientX - lastClient[0], dy = event.clientY - lastClient[1];
      if (smileyPoint && Math.hypot(dx, dy) <= 8) return;
      smileyPoint = null;
      if (event.pointerType === 'touch') onpan(dx, dy);
      lastClient = [event.clientX, event.clientY];
      return;
    }
    if (effectiveTool === 'hand') { onpan(event.clientX - lastClient[0], event.clientY - lastClient[1]); lastClient = [event.clientX, event.clientY]; return; }
    const p = position(event);
    if (effectiveTool === 'shape' && shapeDraft) {
      if (shapeMove) setShapeDraft(moveShape(shapeMove.stroke, p[0] - shapeMove.start[0], p[1] - shapeMove.start[1], dimensions));
      return;
    }
    if (effectiveTool === 'laser') { laser.push({ p, time: performance.now() }); schedule(); return; }
    if (effectiveTool === 'eraser') { erase(p); return; }
    if (effectiveTool === 'recolor') {
      const events = event.getCoalescedEvents?.() || [];
      let changed = false;
      for (const sample of events.length ? events : [event]) changed = recolor(position(sample)) || changed;
      if (changed) void drawWorking();
      schedule();
      return;
    }
    if (effectiveTool === 'lasso') {
      if (moveStart && working) { working = transformSelection(page, selected, p[0] - moveStart[0], p[1] - moveStart[1]); void drawWorking(); }
      else lasso.push(p);
    } else if (effectiveTool === 'tape') lasso = [lasso[0], p];
    else if (live) {
      if (effectiveTool === 'shape') live.points = [live.points[0], shapePoint(p)];
      else {
        const events = event.getCoalescedEvents?.() || [];
        for (const sample of events.length ? events : [event]) {
          if (sample.pointerType === 'pen' && !penContact(sample, stylus)) continue;
          live.points.push(position(sample));
          if (live.tool === 'pen') trackShapeHold(sample);
        }
      }
    }
    updateGlitter(); schedule();
  }
  function finish(event: PointerEvent) {
    if (pendingPen === event.pointerId) pendingPen = null;
    touches.delete(event.pointerId);
    if (gesturing) { if (touches.size === 0) { gesturing = false; lastPinch = 0; } return; }
    if (touchShapeTap?.id === event.pointerId) {
      const { start } = touchShapeTap;
      touchShapeTap = null;
      if (event.type === 'pointerup' && effectiveTool === 'shape' && !shapeDraft) pickShape(start);
    }
    if (activePointer !== event.pointerId) return;
    activePointer = null; workingVersion++;
    if (effectiveTool === 'shape') {
      const cancelled = event.type !== 'pointerup';
      if (shapeMove) {
        const { start, stroke } = shapeMove;
        if (cancelled) setShapeDraft(stroke);
        else if (Number.isFinite(event.clientX)) {
          const end = position(event);
          setShapeDraft(moveShape(stroke, end[0] - start[0], end[1] - start[1], dimensions));
        }
        shapeMove = null;
      } else if (!cancelled && live && isShapeStroke(live)) {
        const start = live.points[0];
        const end = Number.isFinite(event.clientX) ? position(event) : live.points.at(-1)!;
        if (Math.hypot(end[0] - start[0], end[1] - start[1]) * zoom <= 5) pickShape(start);
        else { selectedShapeId = null; setShapeDraft({ ...live, points: [shapePoint(start), shapePoint(end)] }); }
      }
      live = null;
      schedule();
      return;
    }
    const placement = smileyPoint;
    smileyPoint = null;
    if (effectiveTool === 'smiley' && placement && event.type === 'pointerup' &&
        Math.hypot(event.clientX - lastClient[0], event.clientY - lastClient[1]) <= 8) oninsert(placement);
    const cancelled = event.type === 'pointercancel';
    const held = !cancelled && shapeHold && event.timeStamp - shapeHold.since >= SHAPE_HOLD_MS &&
      Math.hypot(event.clientX - shapeHold.x, event.clientY - shapeHold.y) <= SHAPE_HOLD_TOLERANCE;
    shapeHold = null;
    if (held && live) live = snapHeldStroke(live);
    if (effectiveTool === 'eraser' && (cancelled || !['mouse', 'pen'].includes(event.pointerType))) previewEraser(null);
    if (cancelled) stopGlitter();
    if (!cancelled && live) {
      const next = copyPage(page); next.strokes.push(live);
      // Text and study tape render above ink; appending directly would cover them.
      if (!baseExcludedShape && renderedPage === page && page.texts.length === 0 && !page.objects?.some(object => object.kind === 'tape')) {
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
    live = null; lasso = []; working = null; moveStart = null; recolorPoint = null;
    if (cancelled) void restoreBase(); else { restartPageGlitter(); schedule(); }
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
  onpointerenter={pointerMove} onpointerleave={() => previewEraser(null)}
  onpointerup={finish} onpointercancel={finish}
  onlostpointercapture={event => finish({ pointerId: event.pointerId, pointerType: event.pointerType, type: 'pointercancel' } as PointerEvent)}
  oncontextmenu={e => e.preventDefault()}></canvas>
{#if effectiveTool === 'shape' && (shapeDraft || selectedShape)}
  <ShapeEditOverlay stroke={(shapeDraft || selectedShape)!} editing={!!shapeDraft} {zoom}
    onresize={resizeDraft} onresizeend={finishResize} oncancel={cancelShapeDraft} onapply={applyShapeDraft}/>
{/if}
