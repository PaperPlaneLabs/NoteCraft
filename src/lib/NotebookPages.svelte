<script lang="ts">
  import { tick } from 'svelte';
  import NotebookCanvas from './NotebookCanvas.svelte';
  import { pageDimensions } from './templates';
  import type { Page, Point, Shape, Tool } from './model';
  import type { InkSettings } from './preferences.svelte';
  import type { Clipping } from './selection';

  let { pages, pageIndex = $bindable(0), viewport, zoom, tool, ink, shape, filled, stylusOnly, readOnly, dimmed,
    eraseMode, eraseTarget, onchange, oninsert, onedit, onpan, onzoom, onselect }:
    { pages: Page[]; pageIndex?: number; viewport: HTMLDivElement; zoom: number; tool: Tool; ink: InkSettings;
      shape: Shape; filled: boolean; stylusOnly: boolean; readOnly: boolean; dimmed: boolean;
      eraseMode: 'stroke' | 'partial'; eraseTarget: 'ink' | 'highlighter' | 'all';
      onchange: (page: Page) => void; oninsert: (point: Point) => void; onedit: (id: string) => void;
      onpan: (dx: number, dy: number) => void; onzoom: (factor: number, anchor?: [number, number]) => void;
      onselect: (count: number) => void } = $props();

  type CanvasView = ReturnType<typeof NotebookCanvas>;
  const canvases = $state<Record<string, CanvasView | undefined>>({});
  const sections = $state<Record<string, HTMLElement | undefined>>({});
  const sheets = $state<Record<string, HTMLDivElement | undefined>>({});
  const pointers = new Map<number, string>();
  let visibleIds = $state<string[]>([]), pinnedIds = $state<string[]>([]);
  let frame = 0, selectOnFrame = false;
  const widest = $derived(Math.max(...pages.map(p => pageDimensions(p).width)) * zoom);
  const active = () => canvases[pages[pageIndex]?.id];

  function activate(index: number) {
    if (index === pageIndex) return;
    active()?.select([]); pageIndex = index; active()?.select([]); onselect(0);
  }
  function pointerDown(event: PointerEvent, index: number) {
    activate(index); pointers.set(event.pointerId, pages[index].id); pinnedIds = [...new Set(pointers.values())];
  }
  function pointerEnd(event: PointerEvent) {
    pointers.delete(event.pointerId); pinnedIds = [...new Set(pointers.values())]; schedule(false);
  }
  function updateVisible(selectCurrent = true) {
    if (!viewport || viewport.clientHeight <= 0) return;
    const root = viewport.getBoundingClientRect(), target = root.top + Math.min(160, viewport.clientHeight / 4);
    let nearest = pageIndex, distance = Infinity;
    const visible: string[] = [];
    pages.forEach((p, index) => {
      const rect = sections[p.id]?.getBoundingClientRect(); if (!rect) return;
      if (rect.bottom >= root.top - 400 && rect.top <= root.bottom + 400) visible.push(p.id);
      const gap = target < rect.top ? rect.top - target : target > rect.bottom ? target - rect.bottom : 0;
      if (gap < distance) { distance = gap; nearest = index; }
    });
    if (visible.join() !== visibleIds.join()) visibleIds = visible;
    if (selectCurrent) activate(nearest);
  }
  function schedule(selectCurrent = true) {
    selectOnFrame ||= selectCurrent;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; const select = selectOnFrame; selectOnFrame = false; updateVisible(select); });
  }
  $effect(() => {
    const root = viewport; if (!root) return;
    const scrolled = () => schedule();
    const observer = new ResizeObserver(scrolled); observer.observe(root);
    root.addEventListener('scroll', scrolled, { passive: true }); schedule();
    return () => { observer.disconnect(); root.removeEventListener('scroll', scrolled); cancelAnimationFrame(frame); frame = 0; selectOnFrame = false; };
  });
  $effect(() => { pages.map(pageDimensions); zoom; void tick().then(() => schedule(false)); });

  export async function scrollToPage(index: number) {
    activate(index); await tick();
    const section = sections[pages[index]?.id]; if (!viewport || !section) return;
    viewport.scrollTo({ top: Math.max(0, viewport.scrollTop + section.getBoundingClientRect().top - viewport.getBoundingClientRect().top - 24), left: 0 });
    updateVisible(false);
  }
  export function sheetAt(x: number, y: number) {
    return Object.values(sheets).find(sheet => {
      if (!sheet) return false; const rect = sheet.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }) || sheets[pages[pageIndex]?.id];
  }
  export function deleteSelection() { active()?.deleteSelection(); }
  export function copy() { return active()?.copy(); }
  export function paste(clipping: Clipping) { active()?.paste(clipping); }
  export function resizeSelection(factor: number) { active()?.resizeSelection(factor); }
  export function editSelection() { active()?.editSelection(); }
  export function select(ids: string[]) { active()?.select(ids); }
</script>

<div class="paper-stage continuous-pages" style:min-width={widest + 48 + 'px'}>
  {#each pages as p, index (p.id)}
    {@const size = pageDimensions(p)}
    <section bind:this={sections[p.id]} class="notebook-page" role="group" aria-label={'Page ' + (index + 1)}
      data-testid="notebook-page" data-page-id={p.id} data-active={index === pageIndex}
      style:width={size.width * zoom + 'px'} onpointerdowncapture={event => pointerDown(event, index)}
      onpointerup={pointerEnd} onpointercancel={pointerEnd} onlostpointercapture={pointerEnd}>
      <div class="page-label" class:current={index === pageIndex}>Page {index + 1}</div>
      <div bind:this={sheets[p.id]} class="paper-sheet" class:dimmed style:background={p.color} style:height={size.height * zoom + 'px'}>
        {#if index === pageIndex || visibleIds.includes(p.id) || pinnedIds.includes(p.id)}
          <NotebookCanvas bind:this={canvases[p.id]} page={p} {tool} {ink} {shape} {filled} {stylusOnly} {readOnly} {zoom}
            {eraseMode} {eraseTarget} {onchange} oninsert={point => { activate(index); oninsert(point); }}
            onedit={id => { activate(index); onedit(id); }} {onpan} {onzoom}
            onselect={count => { if (index === pageIndex) onselect(count); }}/>
        {/if}
      </div>
    </section>
  {/each}
</div>
