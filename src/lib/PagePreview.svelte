<script lang="ts">
  import { renderPage } from './render';
  import type { Page } from './model';
  let { page }: { page: Page } = $props();
  let canvas: HTMLCanvasElement;
  $effect(() => {
    const snapshot = $state.snapshot(page);
    let cancelled = false;
    document.fonts.ready.then(async () => {
      if (cancelled || !canvas) return;
      const buffer = document.createElement('canvas'); await renderPage(buffer, snapshot, .4);
      if (!cancelled) { canvas.width = buffer.width; canvas.height = buffer.height; canvas.getContext('2d')!.drawImage(buffer, 0, 0); }
    });
    return () => { cancelled = true; };
  });
</script>
<canvas bind:this={canvas} class="page-preview" aria-hidden="true"></canvas>
