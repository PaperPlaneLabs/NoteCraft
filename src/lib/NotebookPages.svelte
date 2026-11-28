<script lang="ts">
  import { onMount, tick } from 'svelte';
  import NotebookCanvas from './NotebookCanvas.svelte';
  import { pageDimensions } from './templates';
  import type { Page, Point, Shape, Tool } from './model';
  import type { InkSettings } from './preferences.svelte';
  import type { Clipping } from './selection';
  import type { StylusSettings } from './stylus';
  import type { PagePosition } from './notebook-position';

  import type { RecolorTarget } from './recolor';

  let { pages, pageIndex = $bindable(0), viewport, topInset = 0, zoom, tool, ink, shape, filled, stylusOnly, stylus, readOnly, dimmed,
    eraseMode, eraseTarget, recolorTarget = 'all', onchange, oninsert, onedit, onpan, onzoom, onselect, onshapeselection }:
    { pages: Page[]; pageIndex?: number; viewport: HTMLDivElement; topInset?: number; zoom: number; tool: Tool; ink: InkSettings;
      shape: Shape; filled: boolean; stylusOnly: boolean; stylus: StylusSettings; readOnly: boolean; dimmed: boolean;
      recolorTarget?: RecolorTarget; eraseMode: 'stroke' | 'partial'; eraseTarget: 'ink' | 'highlighter' | 'all';
      onchange: (page: Page) => void; oninsert: (point: Point) => void; onedit: (id: string) => void;
      onpan: (dx: number, dy: number) => void; onzoom: (factor: number, anchor?: [number, number], pan?: [number, number]) => void;
      onselect: (count: number) => void; onshapeselection: (canEdit: boolean) => void } = $props();

  type CanvasView = ReturnType<typeof NotebookCanvas>;
  const canvases = $state<Record<string, CanvasView | undefined>>({});
  const sections = $state<Record<string, HTMLElement | undefined>>({});
  const sheets = $state<Record<string, HTMLDivElement | undefined>>({});
  const pointers = new Map<number, string>();
  const nativePages = new Map<string, number>();
  let visibleIds = $state<string[]>([]), pinnedIds = $state<string[]>([]);
  let frame = 0, selectOnFrame = false;
  const widest = $derived(Math.max(...pages.map(p => pageDimensions(p).width)) * zoom);
  const active = () => canvases[pages[pageIndex]?.id];
  onMount(() => {
    const nativeActivity = (event: Event) => {
      const section = (event.target as HTMLElement).closest('[data-page-id]') as HTMLElement | null;
      const index = pages.findIndex(p => p.id === section?.dataset.pageId);
      if (index >= 0) {
        const id = pages[index].id, delta = (event as CustomEvent<{ active: boolean }>).detail.active ? 1 : -1;
        if (delta > 0) activate(index);
        const count = (nativePages.get(id) || 0) + delta;
        if (count > 0) nativePages.set(id, count); else nativePages.delete(id);
        pinnedIds = [...new Set([...pointers.values(), ...nativePages.keys()])];
      }
    };
    document.addEventListener('notetaker-native-ink-activity', nativeActivity);
    return () => document.removeEventListener('notetaker-native-ink-activity', nativeActivity);
  });

  function activate(index: number) {
    if (index === pageIndex) return;
    active()?.clearShapeEditing(); onshapeselection(false);
    active()?.select([]); pageIndex = index; active()?.select([]); onselect(0);
  }
  function trackPointer(pointerId: number, index: number) {
    activate(index); pointers.set(pointerId, pages[index].id); pinnedIds = [...new Set([...pointers.values(), ...nativePages.keys()])];
  }
  function releasePointer(pointerId: number) {
    if (!pointers.delete(pointerId)) return;
    pinnedIds = [...new Set([...pointers.values(), ...nativePages.keys()])]; schedule(false);
  }
  function pointerEnd(event: PointerEvent) {
    releasePointer(event.pointerId);
  }
  function updateVisible(selectCurrent = true) {
    if (!viewport || viewport.clientHeight <= 0) return;
    const root = viewport.getBoundingClientRect(), target = root.top + Math.max(topInset + 40, Math.min(160, viewport.clientHeight / 4));
    let nearest = pageIndex, distance = Infinity;
    const visible: string[] = [];
    pages.forEach((p, index) => {
      const rect = sections[p.id]?.getBoundingClientRect(); if (!rect) return;
      if (rect.bottom >= root.top - 400 && rect.top <= root.bottom + 400) visible.push(p.id);
      const gap = target < rect.top ? rect.top - target : target > rect.bottom ? target - rect.bottom : 0;
      if (gap < distance) { distance = gap; nearest = index; }
    });
    if (visible.join() !== visibleIds.join()) visibleIds = visible;
    if (selectCurrent && !active()?.hasShapeDraft()) activate(nearest);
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
    viewport.scrollTo({ top: Math.max(0, viewport.scrollTop + section.getBoundingClientRect().top - viewport.getBoundingClientRect().top - Math.max(24, topInset)), left: 0 });
    updateVisible(false);
  }
  export function viewPosition(): PagePosition | null {
    if (!viewport || viewport.clientHeight <= 0) return null;
    const root = viewport.getBoundingClientRect(), target = root.top + topInset + Math.min(40, viewport.clientHeight / 4);
    let nearest: PagePosition | null = null, distance = Infinity;
    pages.forEach((page, index) => {
      const rect = sheets[page.id]?.getBoundingClientRect(); if (!rect || rect.width <= 0 || rect.height <= 0) return;
      const gap = target < rect.top ? rect.top - target : target > rect.bottom ? target - rect.bottom : 0;
      if (gap < distance) {
        distance = gap;
        nearest = { pageId: page.id, pageIndex: index, x: (root.left - rect.left) / zoom, y: (root.top + topInset - rect.top) / zoom };
      }
    });
    return nearest;
  }
  export async function restorePosition(position: PagePosition) {
    const found = pages.findIndex(page => page.id === position.pageId);
    const index = found >= 0 ? found : Math.min(position.pageIndex, pages.length - 1);
    activate(index); await tick();
    const sheet = sheets[pages[index]?.id]; if (!viewport || !sheet) return;
    const root = viewport.getBoundingClientRect(), rect = sheet.getBoundingClientRect(), size = pageDimensions(pages[index]);
    const x = Math.max(-viewport.clientWidth / zoom, Math.min(size.width, position.x));
    const y = Math.max(-viewport.clientHeight / zoom, Math.min(size.height, position.y));
    viewport.scrollTo({
      left: Math.max(0, viewport.scrollLeft + rect.left + x * zoom - root.left),
      top: Math.max(0, viewport.scrollTop + rect.top + y * zoom - root.top - topInset),
    });
    updateVisible(false);
  }
  export function sheetAt(x: number, y: number) {
    return Object.values(sheets).find(sheet => {
      if (!sheet) return false; const rect = sheet.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    }) || sheets[pages[pageIndex]?.id];
  }
  export function deleteSelection() { active()?.deleteSelection(); }
  export function finishInteraction() { active()?.finishInteraction(); }
  export function copy() { return active()?.copy(); }
  export function paste(clipping: Clipping) { active()?.paste(clipping); }
  export function resizeSelection(factor: number) { active()?.resizeSelection(factor); }
  export function editSelection() { active()?.editSelection(); }
  export function editShape() { active()?.editShape(); }
  export function cancelShapeDraft() {
    const canvas = active();
    if (!canvas?.hasShapeDraft()) return false;
    canvas.cancelShapeDraft();
    return true;
  }
  export function select(ids: string[]) { active()?.select(ids); }
</script>

<div class="paper-stage continuous-pages" style:min-width={widest + 48 + 'px'}>
  {#each pages as p, index (p.id)}
    {@const size = pageDimensions(p)}
    <section bind:this={sections[p.id]} class="notebook-page" role="group" aria-label={'Page ' + (index + 1)}
      data-testid="notebook-page" data-page-id={p.id} data-active={index === pageIndex}
      style:width={size.width * zoom + 'px'} onpointerdowncapture={event => { if (event.pointerType !== 'touch') trackPointer(event.pointerId, index); }}
      onpointerup={pointerEnd} onpointercancel={pointerEnd} onlostpointercapture={pointerEnd}>
      <div class="page-label" class:current={index === pageIndex}>Page {index + 1}</div>
      <div bind:this={sheets[p.id]} class="paper-sheet" class:dimmed style:position="relative" style:background={p.color} style:height={size.height * zoom + 'px'}>
        {#if index === pageIndex || visibleIds.includes(p.id) || pinnedIds.includes(p.id)}
          <NotebookCanvas bind:this={canvases[p.id]} page={p} {tool} {ink} {shape} {filled} {stylusOnly} {stylus} {readOnly} {zoom}
            {eraseMode} {eraseTarget} {recolorTarget} {onchange} oninsert={point => { activate(index); oninsert(point); }}
            onedit={id => { activate(index); onedit(id); }} {onpan} {onzoom}
            ontouchcontact={(id, accepted) => accepted ? trackPointer(id, index) : releasePointer(id)}
            onshapeselection={canEdit => { if (index === pageIndex) onshapeselection(canEdit); }}
            onselect={count => { if (index === pageIndex) onselect(count); }}/>
        {/if}
      </div>
    </section>
  {/each}
</div>
