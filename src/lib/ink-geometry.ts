import clipping from 'polygon-clipping';
import { uid, type InkGeometry, type Point, type Stroke } from './model';

type XY = [number, number];
export function normalizeInkOutlines(outlines: XY[][]): InkGeometry {
  const rings = outlines.filter(ring => ring.length >= 3).map(ring => {
    const closed = ring.map(p => [...p] as XY);
    if (closed[0][0] !== closed.at(-1)![0] || closed[0][1] !== closed.at(-1)![1]) closed.push([...closed[0]]);
    return [closed];
  });
  return rings.length ? clipping.union(rings[0], ...rings.slice(1)) : [];
}
function inside(p: readonly number[], ring: readonly XY[]) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
export function inkGeometryHit(geometry: InkGeometry, p: Point, radius: number) {
  for (const polygon of geometry) {
    if (inside(p, polygon[0]) && !polygon.slice(1).some(ring => inside(p, ring))) return true;
    for (const ring of polygon) for (let i = 1; i < ring.length; i++) {
      const a = ring[i - 1], b = ring[i], dx = b[0] - a[0], dy = b[1] - a[1];
      const t = dx || dy ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy))) : 0;
      if (Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) <= radius) return true;
    }
  }
  return false;
}
export function eraseInkGeometry(stroke: Stroke, p: Point, radius: number): Stroke[] {
  if (radius <= 0 || !inkGeometryHit(stroke.inkGeometry!, p, radius)) return [stroke];
  const circle: XY[] = Array.from({ length: 49 }, (_, i) => [p[0] + radius * Math.cos(i * Math.PI / 24), p[1] + radius * Math.sin(i * Math.PI / 24)]);
  circle[48] = [...circle[0]];
  const remaining = clipping.difference(stroke.inkGeometry!, [circle]);
  return remaining.map(polygon => {
    const points = stroke.points.filter(point => inkGeometryHit([polygon], point, 0));
    return { ...stroke, id: uid(), points: points.length ? points : [[...polygon[0][0], .5] as Point], inkGeometry: [polygon] };
  });
}
export function strokeGeometryPoints(stroke: Stroke): readonly (readonly number[])[] {
  return stroke.inkGeometry ? stroke.inkGeometry.flat(2) : stroke.points;
}
