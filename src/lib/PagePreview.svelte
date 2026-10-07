<script lang="ts">
  import { renderPage } from './render';
  import type { Page } from './model';
  let { page }: { page: Page } = $props();
  let canvas: HTMLCanvasElement;
  $effect(() => {
    const snapshot = $state.snapshot(page);
    let cancelled = false;
    document.fonts.ready.then(() => { if (!cancelled && canvas) void renderPage(canvas, snapshot, .4); });
    return () => { cancelled = true; };
  });
</script>
<canvas bind:this={canvas} class="page-preview" aria-hidden="true"></canvas>
