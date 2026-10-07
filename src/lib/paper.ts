import type { Page } from './model';
import { pageDimensions, automaticLineColor } from './templates';

export function drawPaper(ctx: CanvasRenderingContext2D, page: Page, previewLineScale = 1) {
  const { width: w, height: h } = pageDimensions(page);
  const density = page.density ?? 5, factor = 1.65 - density * .13;
  const color = page.lineColor ?? automaticLineColor(page.color);
  const thickness = (.1 + (page.lineWidth ?? 5) * .12) * previewLineScale;
  ctx.save(); ctx.fillStyle = page.color; ctx.fillRect(0, 0, w, h);
  ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = thickness;
  const line = (x1: number, y1: number, x2: number, y2: number) => { ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); };
  const horizontal = (start: number, step: number, left = 0, right = w, bottom = h) => {
    for (let y = start; y < bottom; y += step) line(left, y, right, y);
  };
  const grid = (step: number, margin = 0) => {
    for (let y = margin; y <= h - margin; y += step) line(margin, y, w - margin, y);
    for (let x = margin; x <= w - margin; x += step) line(x, margin, x, h - margin);
  };
  ctx.beginPath();
  if (page.paper === 'ruled') horizontal(80, 36 * factor);
  else if (page.paper === 'grid') grid(28 * factor);
  else if (page.paper === 'dotted') {
    const step = 28 * factor;
    for (let x = 22; x < w; x += step) for (let y = 22; y < h; y += step) {
      ctx.beginPath(); ctx.arc(x, y, Math.max(.45, thickness * 1.2), 0, Math.PI * 2); ctx.fill();
    }
  } else if (page.paper === 'hexagonal') {
    const r = 22 * factor, dy = Math.sqrt(3) * r;
    // Every edge is drawn once, avoiding darker shared hexagon borders.
    for (let col = -1; col < w / (r * 1.5) + 1; col++) for (let row = -1; row < h / dy + 1; row++) {
      const x = col * r * 1.5, y = row * dy + (col % 2 ? dy / 2 : 0);
      for (let edge = 0; edge < 3; edge++) {
        const a = edge * Math.PI / 3, b = (edge + 1) * Math.PI / 3;
        line(x + r * Math.cos(a), y + r * Math.sin(a), x + r * Math.cos(b), y + r * Math.sin(b));
      }
    }
  } else if (page.paper === 'cornell-a' || page.paper === 'cornell-b') {
    const margin = 42, top = 82, bottom = h * .81, cue = w * (page.paper === 'cornell-a' ? .27 : .18);
    horizontal(top, 36 * factor, margin, w - margin, bottom);
    line(margin, top, w - margin, top); line(margin, bottom, w - margin, bottom);
    line(cue, top, cue, bottom);
    if (page.paper === 'cornell-b') { line(margin, top, margin, bottom); line(w - margin, top, w - margin, bottom); }
  } else if (page.paper === 'legal') {
    horizontal(70, 36 * factor); ctx.stroke(); ctx.beginPath(); ctx.strokeStyle = '#ce6970';
    line(w * .12, 0, w * .12, h); line(w * .12 + 5, 0, w * .12 + 5, h);
  } else if (page.paper === 'engineering') {
    const step = 14 * factor, margin = 48;
    ctx.globalAlpha = .55; grid(step, margin); ctx.stroke(); ctx.beginPath(); ctx.globalAlpha = 1;
    ctx.lineWidth = thickness * 1.7; grid(step * 5, margin); ctx.rect(margin, margin, w - margin * 2, h - margin * 2);
  } else if (['music', 'tablature', 'guitar'].includes(page.paper)) {
    const left = 64, right = w - 64, gap = 10 * factor;
    if (page.paper === 'guitar') {
      for (let top = 90; top + gap * 15 < h - 60; top += gap * 24) {
        for (let i = 0; i < 5; i++) line(left, top + i * gap, right, top + i * gap);
        for (let i = 0; i < 6; i++) line(left, top + (9 + i) * gap, right, top + (9 + i) * gap);
        line(left, top, left, top + gap * 14); line(right, top, right, top + gap * 14);
      }
    } else {
      const count = page.paper === 'music' ? 5 : 6;
      for (let top = 90; top + gap * (count - 1) < h - 60; top += gap * (count + 7)) {
        for (let i = 0; i < count; i++) line(left, top + i * gap, right, top + i * gap);
      }
    }
  }
  ctx.stroke(); ctx.restore();
}
