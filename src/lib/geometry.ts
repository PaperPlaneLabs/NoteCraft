import type { Point, Stroke, TextItem } from './model';

export function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
export function strokeHit(stroke: Stroke, point: Point, radius: number): boolean {
  const pts = stroke.points;
  const r = radius + stroke.size / 2;
  if (stroke.tool === 'rectangle' || stroke.tool === 'ellipse') {
    const a = pts[0], b = pts[pts.length - 1];
    const left = Math.min(a[0], b[0]), right = Math.max(a[0], b[0]);
    const top = Math.min(a[1], b[1]), bottom = Math.max(a[1], b[1]);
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
  const lines = text.text.split('\n');
  return p[0] >= text.x && p[0] <= text.x + Math.max(...lines.map(l => l.length)) * text.size * .65 && p[1] >= text.y && p[1] <= text.y + lines.length * text.size * 1.25;
}
