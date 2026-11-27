import type { Point, Stroke } from './model';

export const SHAPE_HOLD_MS = 550;
export const SHAPE_HOLD_TOLERANCE = 6;

export function snapHeldStroke(stroke: Stroke): Stroke {
  if (stroke.tool !== 'pen' || stroke.points.length < 2) return stroke;
  const points = stroke.points;
  const start = points[0], end = points[points.length - 1];
  let minX = start[0], maxX = start[0], minY = start[1], maxY = start[1];
  for (const [x, y] of points) {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }

  const width = maxX - minX, height = maxY - minY;
  const diameter = (width + height) / 2;
  if (Math.min(width, height) >= 18 && Math.min(width, height) >= .65 * Math.max(width, height) &&
      Math.hypot(end[0] - start[0], end[1] - start[1]) <= diameter * .24) {
    const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    let winding = 0;
    let previousAngle = Math.atan2(start[1] - cy, start[0] - cx);
    let onRing = true;
    for (const [x, y] of points) {
      const radius = Math.hypot((x - cx) / (width / 2), (y - cy) / (height / 2));
      if (radius < .66 || radius > 1.35) { onRing = false; break; }
      const angle = Math.atan2(y - cy, x - cx), delta = angle - previousAngle;
      winding += Math.atan2(Math.sin(delta), Math.cos(delta));
      previousAngle = angle;
    }
    if (onRing && Math.abs(winding) >= Math.PI * 1.7 && Math.abs(winding) <= Math.PI * 2.3) {
      return asShape(stroke, 'ellipse', [cx - diameter / 2, cy - diameter / 2, .5], [cx + diameter / 2, cy + diameter / 2, .5]);
    }
  }

  let tip = 0, length = 0;
  for (let i = 1; i < points.length; i++) {
    const distance = Math.hypot(points[i][0] - start[0], points[i][1] - start[1]);
    if (distance > length) { length = distance; tip = i; }
  }
  if (length < 20) return stroke;
  const peak = points[tip];
  const axisX = (peak[0] - start[0]) / length, axisY = (peak[1] - start[1]) / length;
  const across = ([x, y]: Point) => (y - start[1]) * axisX - (x - start[0]) * axisY;
  const along = ([x, y]: Point) => (x - start[0]) * axisX + (y - start[1]) * axisY;
  const straight = Math.max(3, length * .075);
  if (!points.slice(0, tip).every(point => Math.abs(across(point)) <= straight)) return stroke;
  const head = points.slice(tip + 1);
  if (head.every(point => Math.abs(across(point)) <= straight && along(point) >= length - straight)) {
    return asShape(stroke, 'line', start, peak);
  }
  if (head.length >= 3 && head.every(point => along(point) >= length * .60 && Math.abs(across(point)) <= length * .34) &&
      head.some(point => across(point) > straight && along(point) <= length - 4) &&
      head.some(point => across(point) < -straight && along(point) <= length - 4)) {
    return asShape(stroke, 'arrow', start, peak);
  }
  return stroke;
}

function asShape(stroke: Stroke, tool: 'ellipse' | 'line' | 'arrow', a: Point, b: Point): Stroke {
  const { inkGeometry: _inkGeometry, ...style } = stroke;
  return { ...style, tool, filled: false, pressure: false, points: [a, b] };
}
