import { getStroke } from 'perfect-freehand';
import { drawGlitter, glitterParticles, type GlitterParticle } from './glitter';
import { type Page, type Stroke, type PageObject } from './model';
import { drawPaper } from './paper';
import { SMILEYS, SMILEY_FACE, SMILEY_OUTLINE } from './smileys';
import { pageDimensions } from './templates';
export { drawPaper } from './paper';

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
export function drawBackground(ctx: CanvasRenderingContext2D, image: HTMLImageElement, page: Page) {
  const { width, height } = pageDimensions(page);
  if (!page.backgroundFit) { ctx.drawImage(image, 0, 0, width, height); return; }
  const scale = (page.backgroundFit === 'cover' ? Math.max : Math.min)(width / image.naturalWidth, height / image.naturalHeight);
  ctx.save(); ctx.beginPath(); ctx.rect(0, 0, width, height); ctx.clip();
  ctx.drawImage(image, (width - image.naturalWidth * scale) / 2, (height - image.naturalHeight * scale) / 2, image.naturalWidth * scale, image.naturalHeight * scale);
  ctx.restore();
}
export function drawStroke(ctx: CanvasRenderingContext2D, stroke: Stroke, complete = true, sparkle?: { particles: GlitterParticle[]; phase: number }) {
  if (!stroke.points.length) return;
  ctx.save(); ctx.fillStyle = stroke.color; ctx.strokeStyle = stroke.color;
  ctx.globalAlpha = stroke.opacity ?? (stroke.tool === 'highlighter' ? .3 : 1);
  ctx.lineWidth = stroke.size; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const glitter = stroke.glitter || stroke.nib === 'glitter';
  const particles = sparkle?.particles ?? (glitter ? glitterParticles(stroke) : []);
  const fill = (rule: CanvasFillRule = 'nonzero') => {
    if (!sparkle) ctx.fill(rule);
    if (glitter) { ctx.save(); ctx.clip(rule); drawGlitter(ctx, particles, stroke.color, sparkle?.phase); ctx.restore(); }
  };
  if (stroke.inkGeometry) {
    ctx.beginPath();
    for (const polygon of stroke.inkGeometry) for (const ring of polygon) {
      ring.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
    }
    fill('evenodd'); ctx.restore(); return;
  }
  if (['line', 'rectangle', 'ellipse', 'triangle', 'arrow'].includes(stroke.tool)) {
    const a = stroke.points[0], b = stroke.points[stroke.points.length - 1];
    ctx.beginPath();
    if (stroke.tool === 'rectangle') ctx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
    else if (stroke.tool === 'ellipse') ctx.ellipse((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(b[0] - a[0]) / 2, Math.abs(b[1] - a[1]) / 2, 0, 0, Math.PI * 2);
    else if (stroke.tool === 'triangle') { ctx.moveTo((a[0] + b[0]) / 2, Math.min(a[1], b[1])); ctx.lineTo(Math.max(a[0], b[0]), Math.max(a[1], b[1])); ctx.lineTo(Math.min(a[0], b[0]), Math.max(a[1], b[1])); ctx.closePath(); }
    else { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); }
    if (stroke.filled && ['rectangle', 'ellipse', 'triangle'].includes(stroke.tool)) ctx.fill();
    ctx.stroke();
    if (stroke.tool === 'arrow') {
      const angle = Math.atan2(b[1] - a[1], b[0] - a[0]), length = Math.max(14, stroke.size * 4);
      ctx.beginPath(); ctx.moveTo(b[0] - length * Math.cos(angle - .5), b[1] - length * Math.sin(angle - .5)); ctx.lineTo(b[0], b[1]); ctx.lineTo(b[0] - length * Math.cos(angle + .5), b[1] - length * Math.sin(angle + .5)); ctx.stroke();
    }

  } else if (stroke.nib === 'calligraphy') {
    // Build one envelope so glitter clipping stays linear in points + particles.
    ctx.beginPath();
    if (stroke.points.length === 1) { const p = stroke.points[0]; ctx.ellipse(p[0], p[1], stroke.size * .6, stroke.size * .15, -Math.PI / 4, 0, Math.PI * 2); ctx.closePath(); }
    for (let i = 0; i < stroke.points.length; i++) {
      const a = stroke.points[Math.max(0, i - 1)], b = stroke.points[i];
      const wa = stroke.size * (stroke.pressure ? .25 + a[2] * .75 : .7) / 2, wb = stroke.size * (stroke.pressure ? .25 + b[2] * .75 : .7) / 2;
      ctx.moveTo(a[0] - wa, a[1] + wa); ctx.lineTo(a[0] + wa, a[1] - wa); ctx.lineTo(b[0] + wb, b[1] - wb); ctx.lineTo(b[0] - wb, b[1] + wb); ctx.closePath();
    }
    fill();
  } else {
    const outline = getStroke(stroke.points, {
      size: stroke.size, thinning: stroke.constantWidth || stroke.tool === 'highlighter' ? 0 : stroke.tool === 'brush' ? .85 : .45,
      smoothing: stroke.smoothing ?? .65, streamline: stroke.streamline ?? (stroke.smoothing ?? .65) * .54, simulatePressure: !stroke.pressure, last: complete,
    });
    if (outline.length) {
      // Midpoint quadratic curves keep the outline tangent continuous instead
      // of exposing polygon corners, especially on thin ink at tablet zoom.
      const first = outline[0], last = outline[outline.length - 1];
      ctx.beginPath(); ctx.moveTo((last[0] + first[0]) / 2, (last[1] + first[1]) / 2);
      for (let i = 0; i < outline.length; i++) {
        const point = outline[i], next = outline[(i + 1) % outline.length];
        ctx.quadraticCurveTo(point[0], point[1], (point[0] + next[0]) / 2, (point[1] + next[1]) / 2);
      }
      ctx.closePath(); fill();
    }
  }
  ctx.restore();
}
function wrappedText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, width: number, height: number, size: number) {
  let lineY = y;
  const drawLine = (line: string) => { if (lineY + size <= y + height) ctx.fillText(line, x, lineY); lineY += size * 1.35; };
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/)) {
      const candidate = line ? line + ' ' + word : word;
      if (line && ctx.measureText(candidate).width > width) { drawLine(line); line = ''; }
      if (ctx.measureText(word).width > width) {
        for (const char of word) { if (line && ctx.measureText(line + char).width > width) { drawLine(line); line = ''; } line += char; }
      } else line = line ? line + ' ' + word : word;
    }
    drawLine(line);
  }
}
const stickerPaths: Record<string, string> = {
  star: 'M12 1 15 8 23 9 17 15 19 23 12 19 5 23 7 15 1 9 9 8Z',
  heart: 'M12 22C-6 11 2-5 12 4 22-5 30 11 12 22Z',
  check: 'M3 12 9 18 21 5', flag: 'M5 23V2H21L17 7 21 12H5',
  lightbulb: 'M8 17C-4 4 7-3 16 2 24 7 14 16 16 17Z M8 20H16 M10 23H14',
  flower: 'M12 5C5-5-4 5 5 12-5 19 5 29 12 19 19 29 29 19 19 12 29 5 19-5 12 5Z',
  smile: 'M12 1A11 11 0 1 0 12 23 11 11 0 0 0 12 1 M7 9H8 M16 9H17 M6 14Q12 23 18 14',
  bookmark: 'M5 2H19V23L12 18 5 23Z',
};
export function drawObject(ctx: CanvasRenderingContext2D, o: PageObject, image?: HTMLImageElement) {
  ctx.save(); ctx.translate(o.x, o.y); ctx.textBaseline = 'top';
  if (o.kind === 'image') { if (image) ctx.drawImage(image, 0, 0, o.width, o.height); }
  else if (o.kind === 'sticky') {
    ctx.fillStyle = '#00000012'; ctx.fillRect(4, 6, o.width, o.height); ctx.fillStyle = o.color; ctx.fillRect(0, 0, o.width, o.height);
    ctx.fillStyle = '#00000012'; ctx.beginPath(); ctx.moveTo(o.width - 24, o.height); ctx.lineTo(o.width, o.height - 24); ctx.lineTo(o.width, o.height); ctx.fill();
    ctx.fillStyle = '#293444'; ctx.font = `400 ${o.fontSize}px Inter, sans-serif`;
    wrappedText(ctx, o.text, 16, 18, o.width - 32, o.height - 36, o.fontSize);
  } else if (o.kind === 'table') {
    const rows = o.cells.length, columns = o.cells[0].length, w = o.width / columns, h = o.height / rows;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, o.width, o.height); ctx.fillStyle = o.color + '22'; ctx.fillRect(0, 0, o.width, h);
    ctx.strokeStyle = o.color; ctx.lineWidth = 1.5; ctx.strokeRect(0, 0, o.width, o.height); ctx.beginPath();
    for (let r = 1; r < rows; r++) { ctx.moveTo(0, r * h); ctx.lineTo(o.width, r * h); }
    for (let c = 1; c < columns; c++) { ctx.moveTo(c * w, 0); ctx.lineTo(c * w, o.height); } ctx.stroke();
    o.cells.forEach((row, r) => row.forEach((value, c) => { ctx.fillStyle = '#293444'; ctx.font = `${r ? 400 : 600} ${o.fontSize}px Inter, sans-serif`; wrappedText(ctx, value, c * w + 10, r * h + 10, w - 20, h - 16, o.fontSize); }));
  } else if (o.kind === 'tape') {
    ctx.globalAlpha = o.revealed ? .12 : 1; ctx.fillStyle = o.color; ctx.fillRect(0, 0, o.width, o.height);
    ctx.strokeStyle = '#ffffff50'; ctx.lineWidth = 1; ctx.beginPath();
    for (let x = 0; x < o.width; x += 12) { ctx.moveTo(x, 0); ctx.lineTo(Math.min(o.width, x + o.height), o.height); } ctx.stroke();
  } else {
    ctx.scale(o.width / 24, o.height / 24); ctx.lineWidth = 1.5; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = o.color; ctx.fillStyle = o.color + '25';
    const smiley = SMILEYS.find(face => face.id === o.sticker);
    if (smiley) {
      const face = new Path2D(SMILEY_FACE);
      ctx.fillStyle = o.color; ctx.strokeStyle = SMILEY_OUTLINE;
      ctx.fill(face); ctx.stroke(face); ctx.stroke(new Path2D(smiley.path));
    } else {
      const path = new Path2D(stickerPaths[o.sticker]); if (o.sticker !== 'check') ctx.fill(path); ctx.stroke(path);
    }
  }
  ctx.restore();
}
export async function renderPage(canvas: HTMLCanvasElement, page: Page, scale = 1) {
  await ensureFonts();
  const background = page.background ? await loadImage(page.background) : null;
  const objectImages = new Map(await Promise.all((page.objects || []).filter(o => o.kind === 'image').map(async o => [o.id, await loadImage(o.source)] as const)));
  const ctx = canvas.getContext('2d')!;
  const { width, height } = pageDimensions(page);
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale); drawPaper(ctx, page);
  if (background) drawBackground(ctx, background, page);
  for (const o of page.objects || []) if (o.kind !== 'tape') drawObject(ctx, o, objectImages.get(o.id));
  for (const stroke of page.strokes) drawStroke(ctx, stroke);
  for (const text of page.texts) {
    ctx.fillStyle = text.color; ctx.font = `${text.handwritten ? 600 : 400} ${text.size}px ${text.handwritten ? 'Caveat, Inter, sans-serif' : 'Inter, sans-serif'}`;
    ctx.textBaseline = 'top';
    text.text.split('\n').forEach((line, i) => ctx.fillText(line, text.x, text.y + i * text.size * 1.25));
  }
  for (const o of page.objects || []) if (o.kind === 'tape') drawObject(ctx, o);
}
