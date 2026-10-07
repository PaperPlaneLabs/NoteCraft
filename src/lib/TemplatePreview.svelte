<script lang="ts">
  import { drawPaper } from './paper';
  import { loadImage, drawBackground } from './render';
  import { pageDimensions, type PageTemplate } from './templates';
  import type { Page } from './model';
  let { template }: { template: PageTemplate } = $props();
  let canvas: HTMLCanvasElement;
  $effect(() => {
    const p: Page = { ...$state.snapshot(template), id: 'preview', strokes: [], texts: [] };
    let stale = false;
    const { width, height } = pageDimensions(p), scale = 360 / Math.max(width, height);
    canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
    // Keep the pattern legible at thumbnail size while retaining relative weights.
    const ctx = canvas.getContext('2d')!; ctx.scale(scale, scale); drawPaper(ctx, p, 4);
    if (p.background) void loadImage(p.background).then(image => { if (!stale) drawBackground(ctx, image, p); }).catch(() => {});
    return () => { stale = true; };
  });
</script>
<canvas bind:this={canvas} class="template-preview" aria-hidden="true"></canvas>
