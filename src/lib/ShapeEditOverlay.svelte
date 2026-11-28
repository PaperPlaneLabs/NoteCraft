<script lang="ts">
  import { onMount } from 'svelte';
  import Icon from './Icon.svelte';
  import { isSegmentShape, shapeBounds, type ShapeHandle, type ShapeStroke } from './shape-edit';

  let { stroke, editing, zoom, onresize, onresizeend, oncancel, onapply }: {
    stroke: ShapeStroke;
    editing: boolean;
    zoom: number;
    onresize: (handle: ShapeHandle, dx: number, dy: number, first: boolean) => void;
    onresizeend: (cancelled: boolean) => void;
    oncancel: () => void;
    onapply: () => void;
  } = $props();

  let layer: HTMLDivElement;
  let visible = $state({ left: 0, top: 0, right: 0, bottom: 0 });
  let drag: { id: number; handle: ShapeHandle; x: number; y: number; zoom: number } | null = null;
  const segment = $derived(isSegmentShape(stroke));
  const box = $derived.by(() => {
    const { left, top, right, bottom } = shapeBounds(stroke);
    return { left: left * zoom, top: top * zoom, right: right * zoom, bottom: bottom * zoom };
  });
  const handles = $derived.by((): { name: ShapeHandle; label: string; x: number; y: number }[] => {
    if (segment) {
      const a = stroke.points[0], b = stroke.points.at(-1)!;
      const dx = (b[0] - a[0]) * zoom, dy = (b[1] - a[1]) * zoom;
      const length = Math.hypot(dx, dy);
      const pad = Math.max(0, (44 - length) / 2);
      const px = length ? pad * dx / length : pad, py = length ? pad * dy / length : 0;
      return [
        { name: 'start', label: 'Move start point', x: a[0] * zoom - px, y: a[1] * zoom - py },
        { name: 'end', label: 'Move end point', x: b[0] * zoom + px, y: b[1] * zoom + py },
      ];
    }
    const px = Math.max(0, (44 - (box.right - box.left)) / 2), py = Math.max(0, (44 - (box.bottom - box.top)) / 2);
    return [
      { name: 'top-left', label: 'Resize top left', x: box.left - px, y: box.top - py },
      { name: 'top-right', label: 'Resize top right', x: box.right + px, y: box.top - py },
      { name: 'bottom-left', label: 'Resize bottom left', x: box.left - px, y: box.bottom + py },
      { name: 'bottom-right', label: 'Resize bottom right', x: box.right + px, y: box.bottom + py },
    ];
  });

  const actionWidth = 94, actionHeight = 46;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  const actionX = $derived(clamp(Math.max(...handles.map(handle => handle.x)) - actionWidth + 18, visible.left + 4, visible.right - actionWidth - 4));
  const actionY = $derived.by(() => {
    const above = Math.min(...handles.map(handle => handle.y)) - actionHeight - 24;
    const below = Math.max(...handles.map(handle => handle.y)) + 24;
    const min = visible.top + 4, max = visible.bottom - actionHeight - 4;
    return clamp(above >= min ? above : below <= max ? below : min, min, max);
  });

  onMount(() => {
    const viewport = layer.closest('.canvas-viewport');
    const editor = layer.closest('.tablet-editor');
    const dock = editor?.querySelector('.toolbar-dock');
    const updateVisible = () => {
      const paper = layer.getBoundingClientRect();
      const view = viewport?.getBoundingClientRect() ?? paper;
      const bar = dock?.getBoundingClientRect();
      const dockedBottom = editor?.classList.contains('toolbar-bottom');
      visible = {
        left: Math.max(0, view.left - paper.left),
        right: Math.min(paper.width, view.right - paper.left),
        top: Math.max(0, (bar && !dockedBottom ? Math.max(view.top, bar.bottom) : view.top) - paper.top),
        bottom: Math.min(paper.height, (bar && dockedBottom ? Math.min(view.bottom, bar.top) : view.bottom) - paper.top),
      };
    };
    updateVisible();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateVisible);
    observer?.observe(layer);
    if (viewport) observer?.observe(viewport);
    if (dock) observer?.observe(dock);
    viewport?.addEventListener('scroll', updateVisible, { passive: true });
    return () => { observer?.disconnect(); viewport?.removeEventListener('scroll', updateVisible); };
  });

  function start(event: PointerEvent, handle: ShapeHandle) {
    if (drag || event.button !== 0) return;
    drag = { id: event.pointerId, handle, x: event.clientX, y: event.clientY, zoom };
    (event.currentTarget as HTMLButtonElement).setPointerCapture(event.pointerId);
    onresize(handle, 0, 0, true);
  }

  function move(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    onresize(drag.handle, (event.clientX - drag.x) / drag.zoom, (event.clientY - drag.y) / drag.zoom, false);
  }

  function finish(event: PointerEvent) {
    if (drag?.id !== event.pointerId) return;
    const cancelled = event.type !== 'pointerup';
    if (!cancelled) move(event);
    drag = null;
    onresizeend(cancelled);
  }

  function nudge(event: KeyboardEvent, handle: ShapeHandle) {
    const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
    const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
    if (drag || (!dx && !dy)) return;
    event.preventDefault();
    const step = (event.shiftKey ? 10 : 1) / zoom;
    onresize(handle, dx * step, dy * step, true);
    onresizeend(false);
  }
</script>

<div class="shape-overlay" bind:this={layer}>
  {#if !segment}
    <div class="shape-bounds" aria-hidden="true" class:selection={!editing}
      style:left={box.left + 'px'} style:top={box.top + 'px'}
      style:width={Math.max(1, box.right - box.left) + 'px'} style:height={Math.max(1, box.bottom - box.top) + 'px'}></div>
  {/if}
  {#each handles as handle (handle.name)}
    {#if editing}
      <button type="button" class="shape-handle" class:diagonal={handle.name === 'top-left' || handle.name === 'bottom-right'}
        class:segment aria-label={handle.label}
        style:left={handle.x + 'px'} style:top={handle.y + 'px'}
        onpointerdown={event => start(event, handle.name)} onpointermove={move} onpointerup={finish}
        onpointercancel={finish} onlostpointercapture={finish} onkeydown={event => nudge(event, handle.name)}></button>
    {:else if segment}
      <span class="endpoint-marker" aria-hidden="true" style:left={handle.x + 'px'} style:top={handle.y + 'px'}></span>
    {/if}
  {/each}
  {#if editing && visible.right - visible.left >= actionWidth && visible.bottom - visible.top >= actionHeight}
    <div class="shape-actions" role="group" aria-label="Shape changes" style:left={actionX + 'px'} style:top={actionY + 'px'}>
      <button type="button" class="icon-button" aria-label="Cancel shape changes" title="Cancel shape changes" onclick={oncancel}><Icon name="close" size={19}/></button>
      <button type="button" class="icon-button shape-apply" aria-label="Apply shape changes" title="Apply shape changes" onclick={onapply}><Icon name="check" size={20}/></button>
    </div>
  {/if}
</div>

<style>
  .shape-overlay { position: absolute; inset: 0; pointer-events: none; }
  .shape-bounds { position: absolute; outline: 1px dashed var(--accent); }
  .shape-bounds.selection { outline-offset: 4px; }
  .shape-handle, .endpoint-marker { position: absolute; transform: translate(-50%, -50%); }
  .shape-handle {
    width: 44px; height: 44px; background: transparent; border: 0; padding: 0;
    pointer-events: auto; touch-action: none; cursor: nesw-resize;
  }
  .shape-handle.diagonal { cursor: nwse-resize; }
  .shape-handle.segment { cursor: move; }
  .shape-handle::after, .endpoint-marker {
    width: 12px; height: 12px; box-sizing: border-box; background: var(--panel);
    border: 2px solid var(--accent); border-radius: 3px;
  }
  .shape-handle::after { content: ''; position: absolute; inset: 16px; }
  .endpoint-marker { width: 8px; height: 8px; border-radius: 50%; }
  .shape-actions {
    position: absolute; display: flex; gap: 4px; pointer-events: auto; touch-action: none;
    border: 1px solid var(--border); border-radius: 12px; background: var(--toolbar); box-shadow: var(--shadow);
  }
  .shape-actions button.icon-button { border-radius: 10px; }
  .shape-actions button.shape-apply { color: var(--accent); background: var(--active); }
</style>
