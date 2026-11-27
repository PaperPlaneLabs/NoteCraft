import { copyPage, type Page, type Point } from './model';
import { strokeHit, textBounds } from './geometry';

export const recolorTargets = [
  { value: 'all', label: 'All ink, shapes & text' },
  { value: 'pen', label: 'Pen only' }, { value: 'highlighter', label: 'Highlighter only' },
  { value: 'brush', label: 'Brush only' }, { value: 'shape', label: 'Shapes only' },
  { value: 'text', label: 'Text only' },
] as const;
export type RecolorTarget = typeof recolorTargets[number]['value'];

// Interpolate across sparse input events so a fast sweep does not skip ink.
// Only changed items are copied; opacity, geometry and all other metadata survive.
export function recolorSweep(page: Page, from: Point, to: Point, radius: number, color: string, target: RecolorTarget): Page {
  const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / Math.max(1, radius / 2)));
  const hits = (test: (point: Point) => boolean) => {
    for (let i = 0; i <= steps; i++) {
      if (test([from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps, .5])) return true;
    }
    return false;
  };
  let changed = false;
  const strokes = page.strokes.map(stroke => {
    const kind = ['pen', 'brush', 'highlighter'].includes(stroke.tool) ? stroke.tool : 'shape';
    if (stroke.color.toLowerCase() === color.toLowerCase() || (target !== 'all' && target !== kind) || !hits(p => strokeHit(stroke, p, radius))) return stroke;
    changed = true; return { ...stroke, color };
  });
  const texts = page.texts.map(text => {
    if ((target !== 'all' && target !== 'text') || text.color.toLowerCase() === color.toLowerCase()) return text;
    const box = textBounds(text);
    if (!hits(p => Math.hypot(p[0] - Math.max(box.x, Math.min(box.right, p[0])), p[1] - Math.max(box.y, Math.min(box.bottom, p[1]))) <= radius)) return text;
    changed = true; return { ...text, color };
  });
  return changed ? { ...copyPage(page), strokes, texts } : page;
}
