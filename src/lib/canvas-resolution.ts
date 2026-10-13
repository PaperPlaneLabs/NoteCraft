// Keep one backing pixel per displayed device pixel, including page zoom.
// Bound full-page buffers so extreme zoom cannot allocate hundreds of MB.
export function canvasRenderScale(width: number, height: number, zoom: number, devicePixelRatio: number) {
  return Math.min(
    Math.max(1, zoom * devicePixelRatio),
    8192 / Math.max(width, height),
    Math.sqrt(12_000_000 / (width * height)),
  );
}
