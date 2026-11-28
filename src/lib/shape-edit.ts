import { strokeHit } from './geometry';
import type { Point, Shape, Stroke } from './model';

export type ShapeStroke = Stroke & { tool: Shape };
const shapeTools: Shape[] = ['rectangle', 'ellipse', 'line', 'triangle', 'arrow'];

export function isShapeStroke(stroke: Stroke): stroke is ShapeStroke {
  return shapeTools.some(tool => tool === stroke.tool);
}

export function isSegmentShape(stroke: ShapeStroke) {
  return stroke.tool === 'line' || stroke.tool === 'arrow';
}

export function shapeBounds(stroke: ShapeStroke) {
  const start = stroke.points[0], end = stroke.points.at(-1)!;
  return {
    left: Math.min(start[0], end[0]), right: Math.max(start[0], end[0]),
    top: Math.min(start[1], end[1]), bottom: Math.max(start[1], end[1]),
  };
}

export function shapeHit(stroke: ShapeStroke, point: Point, tolerance: number) {
  return strokeHit(isSegmentShape(stroke) || stroke.filled ? stroke : { ...stroke, filled: true }, point, tolerance);
}

export type ShapeHandle = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'start' | 'end';
type PageSize = { width: number; height: number };

// Existing shapes may already extend past the page. Allow dragging them back in.
function limitDelta(delta: number, min: number, max: number) {
  return Math.max(Math.min(min, 0), Math.min(delta, Math.max(max, 0)));
}

export function moveShape(stroke: ShapeStroke, dx: number, dy: number, size: PageSize): ShapeStroke {
  const { left, right, top, bottom } = shapeBounds(stroke);
  dx = limitDelta(dx, -left, size.width - right);
  dy = limitDelta(dy, -top, size.height - bottom);
  return { ...stroke, points: stroke.points.map(([x, y, pressure]) => [x + dx, y + dy, pressure]) };
}

export function resizeShape(stroke: ShapeStroke, handle: ShapeHandle, dx: number, dy: number, size: PageSize): ShapeStroke {
  if (!dx && !dy) return stroke;
  if (handle === 'start' || handle === 'end') {
    const start = stroke.points[0], end = stroke.points.at(-1)!;
    const [x, y, pressure] = handle === 'start' ? start : end;
    const moved: Point = [x + limitDelta(dx, -x, size.width - x), y + limitDelta(dy, -y, size.height - y), pressure];
    return { ...stroke, points: handle === 'start' ? [moved, end] : [start, moved] };
  }
  let { left, right, top, bottom } = shapeBounds(stroke);
  if (handle.endsWith('left')) left += limitDelta(dx, -left, right - left - 1);
  else right += limitDelta(dx, left - right + 1, size.width - right);
  if (handle.startsWith('top')) top += limitDelta(dy, -top, bottom - top - 1);
  else bottom += limitDelta(dy, top - bottom + 1, size.height - bottom);
  return { ...stroke, points: [[left, top, .5], [right, bottom, .5]] };
}

export function sameShapeGeometry(first: ShapeStroke, second: ShapeStroke) {
  if (isSegmentShape(first)) {
    return [first.points[0], first.points.at(-1)!].every(([x, y], index) => {
      const p = index === 0 ? second.points[0] : second.points.at(-1)!;
      return x === p[0] && y === p[1];
    });
  }
  const a = shapeBounds(first), b = shapeBounds(second);
  return a.left === b.left && a.right === b.right && a.top === b.top && a.bottom === b.bottom;
}
