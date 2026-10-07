export const PAGE_WIDTH = 820;
export const PAGE_HEIGHT = 1160;
export type Paper = 'blank' | 'ruled' | 'grid' | 'dotted';
export type Tool = 'pen' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text' | 'hand';
export type Shape = 'line' | 'rectangle' | 'ellipse';
export type Point = [number, number, number];
export interface Stroke {
  id: string;
  tool: 'pen' | 'highlighter' | Shape;
  points: Point[];
  color: string;
  size: number;
  pressure: boolean;
}
export interface TextItem {
  id: string;
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  handwritten: boolean;
}
export interface Page {
  id: string;
  paper: Paper;
  color: string;
  strokes: Stroke[];
  texts: TextItem[];
  background?: string;
}
export interface Notebook {
  id: string;
  title: string;
  color: string;
  folder: string;
  favorite: boolean;
  deleted: boolean;
  updated: number;
  pages: Page[];
}
export interface Library {
  version: 1;
  notebooks: Notebook[];
  folders: string[];
}
export const COLORS = ['#293444', '#2586ed', '#e55f68', '#edb943', '#579b79', '#9b79cd'];
export const COVER_COLORS = ['#719c89', '#6b8fad', '#c99785', '#a49bbd', '#d8b969', '#7e8f97'];
export const PAPER_LABELS: Record<Paper, string> = { blank: 'Blank', ruled: 'Lined', grid: 'Squared', dotted: 'Dotted' };
export const uid = () => crypto.randomUUID();
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
export function createPage(paper: Paper = 'dotted', color = '#fffefb'): Page {
  return { id: uid(), paper, color, strokes: [], texts: [] };
}
export function createNotebook(title: string, color: string, paper: Paper, folder = ''): Notebook {
  return { id: uid(), title: title.trim() || 'Untitled notebook', color, folder, favorite: false, deleted: false, updated: Date.now(), pages: [createPage(paper)] };
}

// Reject malformed backups before they can replace or enter the local library.
export function validateLibrary(value: unknown): Library {
  const fail = (): never => { throw new Error('This file is not a valid Notetaker backup.'); };
  const obj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object';
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const color = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
  const text = (v: unknown): v is string => typeof v === 'string';
  if (!obj(value) || value.version !== 1 || !Array.isArray(value.folders) || !value.folders.every(text) || !Array.isArray(value.notebooks)) fail();
  const lib = value as unknown as Library;
  const ids = new Set<string>();
  const id = (v: unknown) => { if (!text(v) || !v || ids.has(v)) fail(); ids.add(v as string); };
  for (const n of lib.notebooks) {
    if (!obj(n) || !text(n.title) || !color(n.color) || !text(n.folder) || !finite(n.updated) || typeof n.favorite !== 'boolean' || typeof n.deleted !== 'boolean' || !Array.isArray(n.pages) || n.pages.length === 0) fail();
    id(n.id);
    for (const p of n.pages) {
      if (!obj(p) || !['blank', 'ruled', 'grid', 'dotted'].includes(p.paper) || !color(p.color) || !Array.isArray(p.strokes) || !Array.isArray(p.texts) || (p.background !== undefined && (!text(p.background) || !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(p.background)))) fail();
      id(p.id);
      for (const s of p.strokes) {
        if (!obj(s) || !['pen', 'highlighter', 'line', 'rectangle', 'ellipse'].includes(s.tool) || !color(s.color) || !finite(s.size) || s.size <= 0 || s.size > 100 || typeof s.pressure !== 'boolean' || !Array.isArray(s.points) || !s.points.length || !s.points.every(pt => Array.isArray(pt) && pt.length === 3 && pt.every(finite))) fail();
        id(s.id);
      }
      for (const t of p.texts) {
        if (!obj(t) || !text(t.text) || !color(t.color) || !finite(t.x) || !finite(t.y) || !finite(t.size) || t.size < 1 || t.size > 200 || typeof t.handwritten !== 'boolean') fail();
        id(t.id);
      }
    }
  }
  return lib;
}

export class PageHistory {
  private past: Page[] = [];
  private future: Page[] = [];
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  record(page: Page) { this.past.push(clone(page)); if (this.past.length > 60) this.past.shift(); this.future = []; }
  undo(current: Page) { const previous = this.past.pop(); if (!previous) return; this.future.push(clone(current)); return previous; }
  redo(current: Page) { const next = this.future.pop(); if (!next) return; this.past.push(clone(current)); return next; }
}
