import { uid, type Point, type Stroke, type TextItem, type PageObject } from './model';
import { inkGeometryHit, eraseInkGeometry } from './ink-geometry';

export function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function strokeHit(stroke: Stroke, point: Point, radius: number): boolean {
  if (stroke.inkGeometry) return inkGeometryHit(stroke.inkGeometry, point, radius);
  const pts = stroke.points;
  const r = radius + stroke.size / 2;
  if (stroke.tool === 'arrow' && pts.length > 1) {
    const a = pts[0], b = pts[pts.length - 1], angle = Math.atan2(b[1] - a[1], b[0] - a[0]), length = Math.max(14, stroke.size * 4);
    const wing = (offset: number): Point => [b[0] - length * Math.cos(angle + offset), b[1] - length * Math.sin(angle + offset), .5];
    return segmentDistance(point, a, b) <= r || segmentDistance(point, b, wing(-.5)) <= r || segmentDistance(point, b, wing(.5)) <= r;
  }
  if (stroke.tool === 'rectangle' || stroke.tool === 'ellipse' || stroke.tool === 'triangle') {
    const a = pts[0], b = pts[pts.length - 1];
    const left = Math.min(a[0], b[0]), right = Math.max(a[0], b[0]);
    const top = Math.min(a[1], b[1]), bottom = Math.max(a[1], b[1]);
    if (stroke.filled && point[0] >= left && point[0] <= right && point[1] >= top && point[1] <= bottom) {
      if (stroke.tool === 'rectangle') return true;
      if (stroke.tool === 'triangle' && insidePolygon(point, [[(left + right) / 2, top, .5], [right, bottom, .5], [left, bottom, .5]])) return true;
      if (stroke.tool === 'ellipse' && Math.hypot((point[0] - (left + right) / 2) / ((right - left) / 2), (point[1] - (top + bottom) / 2) / ((bottom - top) / 2)) <= 1) return true;
    }
    if (stroke.tool === 'triangle') {
      const corners: Point[] = [[(left + right) / 2, top, .5], [right, bottom, .5], [left, bottom, .5]];
      return corners.some((c, i) => segmentDistance(point, c, corners[(i + 1) % 3]) <= r);
    }
    if (stroke.tool === 'ellipse') {
      const rx = (right - left) / 2, ry = (bottom - top) / 2;
      if (!rx || !ry) return segmentDistance(point, a, b) <= r;
      const norm = Math.hypot((point[0] - (left + right) / 2) / rx, (point[1] - (top + bottom) / 2) / ry);
      return Math.abs(norm - 1) * Math.min(rx, ry) <= r;
    }
    const corners: Point[] = [[left, top, .5], [right, top, .5], [right, bottom, .5], [left, bottom, .5]];
    return corners.some((c, i) => segmentDistance(point, c, corners[(i + 1) % 4]) <= r);
  }
  if (pts.length === 1) return segmentDistance(point, pts[0], pts[0]) <= r;
  return pts.slice(1).some((pt, i) => segmentDistance(point, pts[i], pt) <= r);
}
export function insidePolygon(p: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
export function textHit(text: TextItem, p: Point): boolean {
  const b = textBounds(text);
  return p[0] >= b.x && p[0] <= b.right && p[1] >= b.y && p[1] <= b.bottom;
}
export function textBounds(text: TextItem) {
  const lines = text.text.split('\n');
  return { x: text.x, y: text.y, right: text.x + Math.max(...lines.map(l => l.length)) * text.size * .65, bottom: text.y + lines.length * text.size * 1.25 };
}
export function objectHit(o: PageObject, p: Point) { return p[0] >= o.x && p[0] <= o.x + o.width && p[1] >= o.y && p[1] <= o.y + o.height; }
// Split freehand ink at the actual circle intersection, including sparse samples.
export function eraseStroke(stroke: Stroke, p: Point, radius: number): Stroke[] {
  if (stroke.inkGeometry) return eraseInkGeometry(stroke, p, radius);
  if (!strokeHit(stroke, p, radius)) return [stroke];
  if (!['pen', 'brush', 'highlighter'].includes(stroke.tool) || stroke.points.length === 1) return [];
  const r = radius + stroke.size / 2, parts: Point[][] = []; let current: Point[] = [];
  const flush = () => { if (current.length >= 2) parts.push(current); current = []; };
  for (let i = 1; i < stroke.points.length; i++) {
    const a = stroke.points[i - 1], b = stroke.points[i];
    const dx = b[0] - a[0], dy = b[1] - a[1], ax = a[0] - p[0], ay = a[1] - p[1];
    const A = dx * dx + dy * dy, B = 2 * (ax * dx + ay * dy), C = ax * ax + ay * ay - r * r;
    const discriminant = B * B - 4 * A * C;
    const cuts = [0, 1];
    if (A && discriminant > 0) for (const t of [(-B - Math.sqrt(discriminant)) / (2 * A), (-B + Math.sqrt(discriminant)) / (2 * A)]) if (t > 0 && t < 1) cuts.push(t);
    cuts.sort((a, b) => a - b);
    const lerp = (t: number): Point => [a[0] + dx * t, a[1] + dy * t, a[2] + (b[2] - a[2]) * t];
    for (let j = 1; j < cuts.length; j++) {
      const start = cuts[j - 1], end = cuts[j], mid = lerp((start + end) / 2);
      if (Math.hypot(mid[0] - p[0], mid[1] - p[1]) >= r) { if (!current.length) current.push(lerp(start)); current.push(lerp(end)); }
      else flush();
    }
  }
  flush();
  return parts.map(points => ({ ...stroke, id: uid(), points }));
}
