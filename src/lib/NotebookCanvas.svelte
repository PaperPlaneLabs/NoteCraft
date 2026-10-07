<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { clone, uid, PAGE_WIDTH, PAGE_HEIGHT, type Page, type Point, type Stroke, type Shape, type Tool } from './model';
  import { renderPage, drawStroke } from './render';
  import { insidePolygon, strokeHit, textHit } from './geometry';

  let { page, tool, color, size, shape, stylusOnly, onchange, ontext, onpan, onzoom, onselect }:
    { page: Page; tool: Tool; color: string; size: number; shape: Shape; stylusOnly: boolean;
      onchange: (page: Page) => void; ontext: (point: Point) => void;
      onpan: (dx: number, dy: number) => void; onzoom: (factor: number) => void; onselect: (count: number) => void } = $props();

  let canvas: HTMLCanvasElement;
  let base: HTMLCanvasElement;
  let ratio = 1;
  let activePointer: number | null = null;
  let live: Stroke | null = null;
  let lasso: Point[] = [];
  let selected: string[] = [];
  let working: Page | null = null;
  let moveStart: Point | null = null;
  let lastClient: [number, number] = [0, 0];
  let lastPen = -10000;
  let lastPinch = 0;
  let gesturing = false;
  let raf = 0;
  let workingVersion = 0;
  const touches = new Map<number, [number, number]>();

  onMount(() => {
    ratio = Math.min(window.devicePixelRatio || 1, 2);
    base = document.createElement('canvas');
    canvas.width = PAGE_WIDTH * ratio; canvas.height = PAGE_HEIGHT * ratio;
    return () => cancelAnimationFrame(raf);
  });
  $effect(() => {
    const snapshot = $state.snapshot(page);
    let stale = false;
    document.fonts.ready.then(async () => {
      if (!base || stale) return;
      const buffer = document.createElement('canvas');
      await renderPage(buffer, snapshot, ratio);
      if (!stale) { base = buffer; paint(); }
    });
    return () => { stale = true; };
  });
  $effect(() => { tool; untrack(() => { selected = []; onselect(0); schedule(); }); });
  function position(event: PointerEvent): Point {
    const rect = canvas.getBoundingClientRect();
    return [(event.clientX - rect.left) * PAGE_WIDTH / rect.width, (event.clientY - rect.top) * PAGE_HEIGHT / rect.height, event.pointerType === 'pen' ? Math.max(.05, event.pressure) : .5];
  }
  function bounds() {
    const points: Point[] = [];
    const source = working || page;
    source.strokes.filter(s => selected.includes(s.id)).forEach(s => points.push(...s.points));
    source.texts.filter(t => selected.includes(t.id)).forEach(t => points.push([t.x, t.y, .5], [t.x + Math.max(...t.text.split('\n').map(l => l.length)) * t.size * .65, t.y + t.text.split('\n').length * t.size * 1.25, .5]));
    if (!points.length) return null;
    const box = points.reduce((b, p) => ({ x: Math.min(b.x, p[0]), y: Math.min(b.y, p[1]), right: Math.max(b.right, p[0]), bottom: Math.max(b.bottom, p[1]) }), { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity });
    return { x: box.x - 10, y: box.y - 10, right: box.right + 10, bottom: box.bottom + 10 };
  }
  function paint() {
    if (!canvas || !base) return;
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0); ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    if (live) drawStroke(ctx, live, false);
    if (lasso.length) {
      ctx.strokeStyle = '#2586ed'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]); ctx.beginPath();
      lasso.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); ctx.setLineDash([]);
    }
    const box = bounds();
    if (box) {
      ctx.fillStyle = '#2586ed0a'; ctx.fillRect(box.x, box.y, box.right - box.x, box.bottom - box.y);
      ctx.strokeStyle = '#2586ed'; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.strokeRect(box.x, box.y, box.right - box.x, box.bottom - box.y); ctx.setLineDash([]);
      for (const [x, y] of [[box.x, box.y], [box.right, box.y], [box.x, box.bottom], [box.right, box.bottom]]) { ctx.fillStyle = 'white'; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    }
  }
  function schedule() { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }
  async function drawWorking() {
    if (!working) return;
    const version = ++workingVersion;
    const snapshot = clone(working);
    const buffer = document.createElement('canvas');
    await renderPage(buffer, snapshot, ratio);
    if (working && version === workingVersion) { base = buffer; schedule(); }
  }
  function erase(point: Point) {
    working ??= clone(page);
    working.strokes = working.strokes.filter(s => !strokeHit(s, point, size * 3 + 8));
    working.texts = working.texts.filter(t => !textHit(t, point));
    void drawWorking();
  }
  function pointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (event.pointerType === 'pen') lastPen = performance.now();
    if (event.pointerType === 'touch') {
      if (performance.now() - lastPen < 800) return;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size >= 2) {
        live = null; lasso = []; working = null; activePointer = null; gesturing = true;
        const pts = [...touches.values()]; lastPinch = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        canvas.setPointerCapture(event.pointerId); schedule(); return;
      }
      if (stylusOnly && tool !== 'hand') { canvas.setPointerCapture(event.pointerId); return; }
    }
    if (activePointer !== null || gesturing) return;
    activePointer = event.pointerId; canvas.setPointerCapture(event.pointerId);
    const p = position(event); lastClient = [event.clientX, event.clientY];
    if (tool === 'text') { ontext(p); activePointer = null; return; }
    if (tool === 'eraser') { erase(p); return; }
    if (tool === 'lasso') {
      const box = bounds();
      if (box && p[0] >= box.x && p[0] <= box.right && p[1] >= box.y && p[1] <= box.bottom) { moveStart = p; working = clone(page); }
      else { selected = []; onselect(0); lasso = [p]; }
      schedule(); return;
    }
    if (tool === 'hand') return;
    live = { id: uid(), tool: tool === 'shape' ? shape : tool, color, size: tool === 'highlighter' ? size * 5 : size, pressure: event.pointerType === 'pen', points: [p] };
    schedule();
  }
  function pointerMove(event: PointerEvent) {
    if (event.pointerType === 'pen') lastPen = performance.now();
    if (event.pointerType === 'touch' && touches.has(event.pointerId)) {
      const old = touches.get(event.pointerId)!;
      touches.set(event.pointerId, [event.clientX, event.clientY]);
      if (touches.size >= 2) {
        const pts = [...touches.values()], distance = Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]);
        if (lastPinch > 0 && distance > 0) onzoom(distance / lastPinch);
        onpan((event.clientX - old[0]) / 2, (event.clientY - old[1]) / 2); lastPinch = distance; return;
      }
      if (stylusOnly && activePointer === null) { onpan(event.clientX - old[0], event.clientY - old[1]); return; }
    }
    if (activePointer !== event.pointerId) return;
    if (tool === 'hand') {
      onpan(event.clientX - lastClient[0], event.clientY - lastClient[1]); lastClient = [event.clientX, event.clientY]; return;
    }
    const p = position(event);
    if (tool === 'eraser') { erase(p); return; }
    if (tool === 'lasso') {
      if (moveStart && working) {
        const dx = p[0] - moveStart[0], dy = p[1] - moveStart[1];
        working = clone(page);
        working.strokes.filter(s => selected.includes(s.id)).forEach(s => s.points = s.points.map(pt => [pt[0] + dx, pt[1] + dy, pt[2]]));
        working.texts.filter(t => selected.includes(t.id)).forEach(t => { t.x += dx; t.y += dy; });
        void drawWorking();
      } else lasso.push(p);
    } else if (live) {
      if (tool === 'shape') live.points = [live.points[0], p];
      else {
        const events = event.getCoalescedEvents?.() || [];
        (events.length ? events : [event]).forEach(e => live!.points.push(position(e)));
      }
    }
    schedule();
  }
  function finish(event: PointerEvent) {
    touches.delete(event.pointerId);
    if (gesturing) { if (touches.size === 0) { gesturing = false; lastPinch = 0; } return; }
    if (activePointer !== event.pointerId) return;
    activePointer = null;
    workingVersion++;
    const cancelled = event.type === 'pointercancel';
    if (!cancelled && live) {
      const next = clone(page); next.strokes.push(live); onchange(next);
    } else if (!cancelled && working) onchange(working);
    else if (!cancelled && lasso.length > 2) {
      selected = [...page.strokes.filter(s => s.points.some(p => insidePolygon(p, lasso))).map(s => s.id), ...page.texts.filter(t => insidePolygon([t.x, t.y, .5], lasso)).map(t => t.id)];
      onselect(selected.length);
    }
    live = null; lasso = []; working = null; moveStart = null;
    if (cancelled) void renderPage(base, clone(page), ratio).then(paint);
    else schedule();
  }
  export function deleteSelection() {
    if (!selected.length) return;
    const next = clone(page); next.strokes = next.strokes.filter(s => !selected.includes(s.id)); next.texts = next.texts.filter(t => !selected.includes(t.id));
    selected = []; onselect(0); onchange(next);
  }
</script>

<canvas bind:this={canvas} class="ink-canvas" class:pan-cursor={tool === 'hand'} class:text-cursor={tool === 'text'}
  aria-label="Notebook page. Draw with your stylus or mouse; use two fingers to zoom and pan."
  data-testid="ink-canvas" onpointerdown={pointerDown} onpointermove={pointerMove}
  onpointerup={finish} onpointercancel={finish} oncontextmenu={e => e.preventDefault()}></canvas>
