import { clone, uid, type Page, type PageObject, type Point, type Stroke } from './model';
import { textBounds } from './geometry';
export interface Bounds { x: number; y: number; right: number; bottom: number }
export function selectionBounds(page: Page, selected: string[]): Bounds | null {
  const b: Bounds = { x: Infinity, y: Infinity, right: -Infinity, bottom: -Infinity };
  const point = (x: number, y: number) => { b.x = Math.min(b.x, x); b.y = Math.min(b.y, y); b.right = Math.max(b.right, x); b.bottom = Math.max(b.bottom, y); };
  for (const s of page.strokes) if (selected.includes(s.id)) for (const p of s.points) { point(p[0] - s.size / 2, p[1] - s.size / 2); point(p[0] + s.size / 2, p[1] + s.size / 2); }
  for (const t of page.texts) if (selected.includes(t.id)) { const box = textBounds(t); point(box.x, box.y); point(box.right, box.bottom); }
  for (const o of page.objects || []) if (selected.includes(o.id)) { point(o.x, o.y); point(o.x + o.width, o.y + o.height); }
  return b.x === Infinity ? null : b;
}
export function transformSelection(page: Page, ids: string[], dx: number, dy: number, scale = 1, origin: Point = [0, 0, .5]): Page {
  const next = clone(page);
  const x = (v: number) => origin[0] + (v - origin[0]) * scale + dx;
  const y = (v: number) => origin[1] + (v - origin[1]) * scale + dy;
  for (const s of next.strokes) if (ids.includes(s.id)) { s.points = s.points.map(p => [x(p[0]), y(p[1]), p[2]]); s.size = Math.max(1, Math.min(100, s.size * scale)); }
  for (const t of next.texts) if (ids.includes(t.id)) { t.x = x(t.x); t.y = y(t.y); t.size = Math.max(1, Math.min(200, t.size * scale)); }
  for (const o of next.objects || []) if (ids.includes(o.id)) { o.x = x(o.x); o.y = y(o.y); o.width *= scale; o.height *= scale; if (o.kind === 'sticky' || o.kind === 'table') o.fontSize = Math.max(1, Math.min(200, o.fontSize * scale)); }
  return next;
}
export type Clipping = { strokes: Stroke[]; texts: Page['texts']; objects: PageObject[] };
export function copySelection(page: Page, ids: string[]): Clipping {
  return clone({ strokes: page.strokes.filter(s => ids.includes(s.id)), texts: page.texts.filter(t => ids.includes(t.id)), objects: (page.objects || []).filter(o => ids.includes(o.id)) });
}
export function pasteSelection(page: Page, clipping: Clipping, offset = 24): { page: Page; ids: string[] } {
  const copied = clone(clipping), ids: string[] = [];
  for (const item of [...copied.strokes, ...copied.texts, ...copied.objects]) { item.id = uid(); ids.push(item.id); }
  const next = clone(page); next.strokes.push(...copied.strokes); next.texts.push(...copied.texts); (next.objects ??= []).push(...copied.objects);
  return { page: transformSelection(next, ids, offset, offset), ids };
}
