import type { ZoomMode } from './zoom';

export type PagePosition = { pageId: string; pageIndex: number; x: number; y: number };
export type NotebookPosition = PagePosition & { zoomMode: ZoomMode; zoom: number; zoomLocked?: boolean };
const key = (notebookId: string) => `notetaker-position:${notebookId}`;

export function loadNotebookPosition(notebookId: string): NotebookPosition | null {
  try {
    const value = JSON.parse(localStorage.getItem(key(notebookId)) || 'null');
    if (!value || typeof value.pageId !== 'string' || !Number.isSafeInteger(value.pageIndex) || value.pageIndex < 0 ||
      ![value.x, value.y].every(n => Number.isFinite(n) && Math.abs(n) <= 1_000_000) ||
      !['page', 'width', 'custom'].includes(value.zoomMode) || !Number.isFinite(value.zoom) || value.zoom < .2 || value.zoom > 4) return null;
    return { ...value, zoomLocked: value.zoomLocked === true };
  } catch { return null; }
}

export function saveNotebookPosition(notebookId: string, position: NotebookPosition) {
  // View state is local to this device and does not modify the notebook or its backup.
  try { localStorage.setItem(key(notebookId), JSON.stringify(position)); } catch { /* Storage may be unavailable. */ }
}
