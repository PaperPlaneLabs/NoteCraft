import { PAGE_WIDTH, PAGE_HEIGHT } from './model';
export type ZoomMode = 'page' | 'width' | 'custom';
export const ZOOM_PRESETS = [50, 80, 100, 125, 150, 200];
export const clampZoom = (value: number) => Math.max(.2, Math.min(4, value));
// Percentages use logical paper pixels: 100% always means 820 px wide.
export function fittedZoom(mode: 'page' | 'width', width: number, height: number, pageWidth = PAGE_WIDTH, pageHeight = PAGE_HEIGHT) {
  const horizontal = Math.max(1, width - 48) / pageWidth;
  return clampZoom(mode === 'width' ? horizontal : Math.min(horizontal, Math.max(1, height - 48) / pageHeight));
}
