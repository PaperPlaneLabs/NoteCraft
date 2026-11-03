export type StylusSettings = {
  stabilization: number;
  pressureEnabled: boolean;
  pressureResponse: number;
  minimumPressure: number;
  shortcut: 'eraser' | 'none';
  // Screen-space CSS pixels, applied before converting input to page coordinates.
  offsetX: number;
  offsetY: number;
};
export const STYLUS_OFFSET_LIMIT = 20;
export const defaultStylus = (): StylusSettings => ({ stabilization: .15, pressureEnabled: true, pressureResponse: 1, minimumPressure: 0, shortcut: 'eraser', offsetX: 0, offsetY: 0 });
export function penPressure(pressure: number, settings: StylusSettings) {
  return Math.max(.05, Math.pow(Math.max(0, Math.min(1, pressure)), 1 / settings.pressureResponse));
}
export function penContact(event: Pick<PointerEvent, 'pressure' | 'buttons'>, settings: StylusSettings) {
  return (event.buttons & 33) !== 0 && event.pressure > settings.minimumPressure;
}

export type PaintArea = { x: number; y: number; right: number; bottom: number };
export function pointArea(points: readonly (readonly number[])[], padding: number): PaintArea | null {
  if (!points.length) return null;
  let x = Infinity, y = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of points) { x = Math.min(x, p[0]); y = Math.min(y, p[1]); right = Math.max(right, p[0]); bottom = Math.max(bottom, p[1]); }
  return { x: x - padding, y: y - padding, right: right + padding, bottom: bottom + padding };
}
export function unionArea(a: PaintArea | null, b: PaintArea | null): PaintArea | null {
  if (!a) return b; if (!b) return a;
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), right: Math.max(a.right, b.right), bottom: Math.max(a.bottom, b.bottom) };
}
