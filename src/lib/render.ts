import { getStroke } from 'perfect-freehand';
import { PAGE_WIDTH, PAGE_HEIGHT, type Page, type Stroke } from './model';

const images = new Map<string, Promise<HTMLImageElement>>();
let fontReady: Promise<unknown> | undefined;
function ensureFonts() {
  // Canvas text does not repaint when a font finishes loading later.
  return fontReady ??= Promise.all([document.fonts.load('600 24px Caveat'), document.fonts.load('400 24px Inter')]).catch(() => {});
}
export function loadImage(source: string): Promise<HTMLImageElement> {
  if (!images.has(source)) images.set(source, new Promise((resolve, reject) => {
    const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error('Unable to read this image.')); image.src = source;
  }));
  return images.get(source)!;
}
export function drawPaper(ctx: CanvasRenderingContext2D, page: Page) {
  ctx.fillStyle = page.color; ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  ctx.strokeStyle = '#dce2e7'; ctx.lineWidth = .7;
  if (page.paper === 'ruled' || page.paper === 'grid') {
    const step = page.paper === 'grid' ? 28 : 36;
    ctx.beginPath();
    for (let y = page.paper === 'ruled' ? 80 : 0; y < PAGE_HEIGHT; y += step) { ctx.moveTo(0, y); ctx.lineTo(PAGE_WIDTH, y); }
    if (page.paper === 'grid') for (let x = 0; x < PAGE_WIDTH; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, PAGE_HEIGHT); }
    ctx.stroke();
  } else if (page.paper === 'dotted') {
    ctx.fillStyle = '#d3dce4';
    for (let x = 22; x < PAGE_WIDTH; x += 28) for (let y = 22; y < PAGE_HEIGHT; y += 28) { ctx.beginPath(); ctx.arc(x, y, .85, 0, Math.PI * 2); ctx.fill(); }
  }
}
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, complete = true) {
  if (!stroke.points.length) return;
  ctx.save(); ctx.fillStyle = stroke.color; ctx.strokeStyle = stroke.color;
  ctx.globalAlpha = stroke.tool === 'highlighter' ? .3 : 1;
  ctx.lineWidth = stroke.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (['line', 'rectangle', 'ellipse'].includes(stroke.tool)) {
    const a = stroke.points[0], b = stroke.points[stroke.points.length - 1];
    ctx.beginPath();
    if (stroke.tool === 'rectangle') ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    else if (stroke.tool === 'ellipse') ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
    else { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    ctx.stroke();
  } else {
    const outline = getStroke(stroke.points, {
      size: stroke.size, thinning: stroke.tool === 'highlighter' ? 0 : .45,
      smoothing: .65, streamline: .35, simulatePressure: !stroke.pressure, last: complete,
    });
    if (outline.length) {
      ctx.beginPath(); ctx.moveTo(outline[0][0], outline[0][1]);
      for (const point of outline.slice(1)) ctx.lineTo(point[0], point[1]);
      ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}
export async function renderPage(canvas: HTMLCanvasElement, page: Page, scale = 1) {
  await ensureFonts();
  const background = page.background ? await loadImage(page.background) : null;
  const ctx = canvas.getContext('2d')!;
  canvas.width = Math.round(PAGE_WIDTH * scale); canvas.height = Math.round(PAGE_HEIGHT * scale);
  ctx.scale(scale, scale); drawPaper(ctx, page);
  if (background) ctx.drawImage(background, 0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  for (const stroke of page.strokes) drawStroke(ctx, stroke);
  for (const text of page.texts) {
    ctx.fillStyle = text.color; ctx.font = `${text.handwritten ? 600 : 400} ${text.size}px ${text.handwritten ? 'Caveat, Inter, sans-serif' : 'Inter, sans-serif'}`;
    ctx.textBaseline = 'top';
    text.text.split('\n').forEach((line, i) => ctx.fillText(line, text.x, text.y + i * text.size * 1.25));
  }
}
