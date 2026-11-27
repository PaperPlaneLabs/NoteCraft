import { SMILEYS } from './smileys';

export const PAGE_WIDTH = 820;
export const PAGE_HEIGHT = 1160;
export type Paper = 'blank' | 'ruled' | 'grid' | 'dotted' | 'hexagonal' | 'cornell-a' | 'cornell-b' | 'legal' | 'engineering' | 'music' | 'tablature' | 'guitar';
export type PageFormat = 'a4' | 'a5' | 'letter' | 'legal' | 'square';
export type Tool = 'recolor' | 'pen' | 'brush' | 'highlighter' | 'eraser' | 'lasso' | 'shape' | 'text' | 'hand' | 'laser' | 'image' | 'sticky' | 'sticker' | 'table' | 'tape' | 'smiley';
export type Shape = 'line' | 'rectangle' | 'ellipse' | 'triangle' | 'arrow';
export type Point = [number, number, number];
export type InkGeometry = [number, number][][][]; // multipolygon: polygons -> rings -> vertices
export interface Stroke {
  id: string;
  tool: 'pen' | 'brush' | 'highlighter' | Shape;
  points: Point[];
  color: string;
  size: number;
  pressure: boolean;
  opacity?: number;
  smoothing?: number;
  streamline?: number;
  constantWidth?: boolean;
  glitter?: boolean;
  nib?: 'round' | 'calligraphy' | 'glitter';
  filled?: boolean;
  // Final Jetpack Ink geometry, in page coordinates. Shared by screen/export/editing.
  inkGeometry?: InkGeometry;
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
  format?: PageFormat;
  landscape?: boolean;
  density?: number;
  lineWidth?: number;
  lineColor?: string;
  background?: string;
  backgroundFit?: 'contain' | 'cover';
  bookmark?: string;
  pdfText?: readonly { readonly text: string; readonly y: number }[];
  objects?: PageObject[];
}
export const STICKERS = ['star', 'heart', 'check', 'flag', 'lightbulb', 'flower', 'smile', 'bookmark'] as const;
export type Sticker = typeof STICKERS[number] | typeof SMILEYS[number]['id'];
const stickerIds = new Set<Sticker>([...STICKERS, ...SMILEYS.map(smiley => smiley.id)]);
interface ObjectFrame { id: string; x: number; y: number; width: number; height: number; }
export type PageObject = ObjectFrame & (
  { kind: 'image'; source: string } |
  { kind: 'sticky'; text: string; color: string; fontSize: number } |
  { kind: 'sticker'; sticker: Sticker; color: string } |
  { kind: 'table'; cells: string[][]; color: string; fontSize: number } |
  { kind: 'tape'; color: string; revealed: boolean }
);
export interface NotebookSection { id: string; name: string; pageCount: number }
export const MAX_SECTION_NAME_LENGTH = 80;

export interface Notebook {
  id: string;
  title: string;
  color: string;
  folder: string;
  favorite: boolean;
  deleted: boolean;
  updated: number;
  pages: Page[];
  sections?: NotebookSection[];
}
export interface Library {
  version: 1;
  notebooks: Notebook[];
  folders: string[];
}
export const COLORS = ['#293444', '#2586ed', '#e55f68', '#edb943', '#579b79', '#9b79cd'];
export const COVER_COLORS = ['#719c89', '#6b8fad', '#c99785', '#a49bbd', '#d8b969', '#7e8f97'];
export const PAPER_LABELS: Record<Paper, string> = {
  blank: 'Blank', ruled: 'Rule', grid: 'Grid', dotted: 'Dot', hexagonal: 'Hexagonal Grid',
  'cornell-a': 'Cornell A', 'cornell-b': 'Cornell B', legal: 'Legal', engineering: 'Engineering Grid',
  music: 'Music Score', tablature: 'Guitar Tablature', guitar: 'Guitar Score',
};
export const uid = () => crypto.randomUUID();
export const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
// Completed page data is immutable. Frozen properties also let Svelte read
// point arrays directly without creating a reactive proxy for every coordinate.
export function immutablePage(page: Page): Page {
  if (Object.isFrozen(page)) return page;
  for (const stroke of page.strokes) if (!Object.isFrozen(stroke)) {
    for (const point of stroke.points) Object.freeze(point);
    if (stroke.inkGeometry) {
      for (const polygon of stroke.inkGeometry) {
        for (const ring of polygon) { ring.forEach(Object.freeze); Object.freeze(ring); }
        Object.freeze(polygon);
      }
      Object.freeze(stroke.inkGeometry);
    }
    Object.freeze(stroke.points); Object.freeze(stroke);
  }
  for (const text of page.texts) Object.freeze(text);
  for (const object of page.objects || []) if (!Object.isFrozen(object)) {
    if (object.kind === 'table') { object.cells.forEach(Object.freeze); Object.freeze(object.cells); }
    Object.freeze(object);
  }
  if (page.pdfText && !Object.isFrozen(page.pdfText)) {
    page.pdfText.forEach(Object.freeze);
    Object.freeze(page.pdfText);
  }
  Object.freeze(page.strokes); Object.freeze(page.texts); if (page.objects) Object.freeze(page.objects);
  return Object.freeze(page);
}
export function copyPage(page: Page): Page {
  return { ...page, strokes: [...page.strokes], texts: [...page.texts], ...(page.objects ? { objects: [...page.objects] } : {}) };
}
export function prepareLibrary(library: Library): Library {
  for (const notebook of library.notebooks) notebook.pages = notebook.pages.map(immutablePage);
  return library;
}
export function createPage(paper: Paper = 'dotted', color = '#fffefb'): Page {
  return { id: uid(), paper, color, strokes: [], texts: [], objects: [] };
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
  const image = (v: unknown) => text(v) && /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/.test(v);
  if (!obj(value) || value.version !== 1 || !Array.isArray(value.folders) || !value.folders.every(text) || !Array.isArray(value.notebooks)) fail();
  const lib = value as unknown as Library;
  const ids = new Set<string>();
  const id = (v: unknown) => { if (!text(v) || !v || ids.has(v)) fail(); ids.add(v as string); };
  for (const n of lib.notebooks) {
    if (!obj(n) || !text(n.title) || !color(n.color) || !text(n.folder) || !finite(n.updated) || typeof n.favorite !== 'boolean' || typeof n.deleted !== 'boolean' || !Array.isArray(n.pages) || n.pages.length === 0) fail();
    id(n.id);
    if (n.sections !== undefined) {
      if (!Array.isArray(n.sections)) fail();
      const sectionIds = new Set<string>();
      let remaining = n.pages.length;
      for (const section of n.sections) {
        if (!obj(section) || !text(section.id) || !section.id || sectionIds.has(section.id) ||
          !text(section.name) || !section.name.trim() || section.name.length > MAX_SECTION_NAME_LENGTH ||
          !Number.isSafeInteger(section.pageCount) || section.pageCount < 0 || section.pageCount > remaining) fail();
        sectionIds.add(section.id);
        remaining -= section.pageCount;
      }
    }
    for (const p of n.pages) {
      if (!obj(p) || !Object.hasOwn(PAPER_LABELS, p.paper) || !color(p.color) || !Array.isArray(p.strokes) || !Array.isArray(p.texts) || (p.background !== undefined && !image(p.background)) || (p.objects !== undefined && !Array.isArray(p.objects))) fail();
      if ((p.format !== undefined && !['a4', 'a5', 'letter', 'legal', 'square'].includes(p.format)) ||
        (p.landscape !== undefined && typeof p.landscape !== 'boolean') ||
        (p.density !== undefined && (!finite(p.density) || p.density < 1 || p.density > 10)) ||
        (p.lineWidth !== undefined && (!finite(p.lineWidth) || p.lineWidth < 1 || p.lineWidth > 10)) ||
        (p.lineColor !== undefined && !color(p.lineColor)) ||
        (p.backgroundFit !== undefined && !['contain', 'cover'].includes(p.backgroundFit)) ||
        (p.bookmark !== undefined && (!text(p.bookmark) || !p.bookmark.trim() || p.bookmark.length > 80)) ||
        (p.pdfText !== undefined && (!p.background || !Array.isArray(p.pdfText) || p.pdfText.length > 3000 ||
          !p.pdfText.every(line => obj(line) && text(line.text) && line.text.length <= 2000 && finite(line.y) && line.y >= 0 && line.y <= 1)))) fail();
      id(p.id);
      for (const s of p.strokes) {
        if (obj(s) && s.inkGeometry !== undefined) {
          const geometry = s.inkGeometry;
          if (!['pen', 'brush', 'highlighter'].includes(s.tool) || !Array.isArray(geometry) || !geometry.length ||
            !geometry.every(polygon => Array.isArray(polygon) && polygon.length && polygon.every((ring: unknown) => Array.isArray(ring) && ring.length >= 4 &&
              ring.every(pt => Array.isArray(pt) && pt.length === 2 && pt.every(finite)) && ring[0][0] === ring.at(-1)[0] && ring[0][1] === ring.at(-1)[1]))) fail();
        }
        if (obj(s) && ((s.streamline !== undefined && (!finite(s.streamline) || s.streamline < 0 || s.streamline > 1)) || (s.constantWidth !== undefined && typeof s.constantWidth !== 'boolean'))) fail();
        if (!obj(s) || !['pen', 'brush', 'highlighter', 'line', 'rectangle', 'ellipse', 'triangle', 'arrow'].includes(s.tool) || !color(s.color) || !finite(s.size) || s.size <= 0 || s.size > 100 || typeof s.pressure !== 'boolean' || !Array.isArray(s.points) || !s.points.length || !s.points.every(pt => Array.isArray(pt) && pt.length === 3 && pt.every(finite)) || (s.opacity !== undefined && (!finite(s.opacity) || s.opacity < 0 || s.opacity > 1)) || (s.smoothing !== undefined && (!finite(s.smoothing) || s.smoothing < 0 || s.smoothing > 1)) || (s.nib !== undefined && !['round', 'calligraphy', 'glitter'].includes(s.nib)) || (s.filled !== undefined && typeof s.filled !== 'boolean')) fail();
        if (s.glitter !== undefined && typeof s.glitter !== 'boolean') fail();
        id(s.id);
      }
      for (const t of p.texts) {
        if (!obj(t) || !text(t.text) || !color(t.color) || !finite(t.x) || !finite(t.y) || !finite(t.size) || t.size < 1 || t.size > 200 || typeof t.handwritten !== 'boolean') fail();
        id(t.id);
      }
      for (const o of p.objects || []) {
        if (!obj(o) || !finite(o.x) || !finite(o.y) || !finite(o.width) || !finite(o.height) || o.width < 1 || o.height < 1 || o.width > 10000 || o.height > 10000) fail();
        id(o.id);
        if (o.kind === 'image') { if (!image(o.source)) fail(); }
        else if (o.kind === 'sticker') { if (!stickerIds.has(o.sticker) || !color(o.color)) fail(); }
        else if (o.kind === 'sticky') { if (!text(o.text) || !color(o.color) || !finite(o.fontSize) || o.fontSize < 1 || o.fontSize > 200) fail(); }
        else if (o.kind === 'table') {
          if (!color(o.color) || !finite(o.fontSize) || o.fontSize < 1 || o.fontSize > 200 || !Array.isArray(o.cells) || !o.cells.length || o.cells.length > 12 || !Array.isArray(o.cells[0]) || !o.cells[0].length || o.cells[0].length > 8 || !o.cells.every(row => Array.isArray(row) && row.length === o.cells[0].length && row.every(text))) fail();
        } else if (o.kind === 'tape') { if (!color(o.color) || typeof o.revealed !== 'boolean') fail(); }
        else fail();
      }
    }
  }
  return lib;
}

type Entity = Stroke | TextItem | PageObject;
type ListChange = { before: { index: number; item: Entity }[]; after: { index: number; item: Entity }[] };
type PageMetadata = Omit<Page, 'strokes' | 'texts' | 'objects'>;
type PageChange = { before: PageMetadata; after: PageMetadata; beforeObjects: boolean; afterObjects: boolean; lists: Record<'strokes' | 'texts' | 'objects', ListChange> };
function pageMetadata(page: Page): PageMetadata { const { strokes, texts, objects, ...metadata } = page; return metadata; }
function pageChange(before: Page, after: Page): PageChange {
  const lists = {} as PageChange['lists'];
  for (const field of ['strokes', 'texts', 'objects'] as const) {
    const a = before[field] || [], b = after[field] || [];
    const old = new Map(a.map(item => [item.id, item])), next = new Map(b.map(item => [item.id, item]));
    const reordered = a.filter(item => next.has(item.id)).map(item => item.id).join() !== b.filter(item => old.has(item.id)).map(item => item.id).join();
    lists[field] = {
      before: a.flatMap((item, index) => reordered || next.get(item.id) !== item ? [{ index, item }] : []),
      after: b.flatMap((item, index) => reordered || old.get(item.id) !== item ? [{ index, item }] : []),
    };
  }
  return { before: pageMetadata(before), after: pageMetadata(after), beforeObjects: before.objects !== undefined, afterObjects: after.objects !== undefined, lists };
}
function applyPageChange(current: Page, change: PageChange, side: 'before' | 'after'): Page {
  const page = { ...change[side] } as Page;
  for (const field of ['strokes', 'texts', 'objects'] as const) {
    if (field === 'objects' && !(side === 'before' ? change.beforeObjects : change.afterObjects)) continue;
    const edit = change.lists[field], ids = new Set([...edit.before, ...edit.after].map(e => e.item.id));
    const result = (current[field] || []).filter(item => !ids.has(item.id)) as Entity[];
    for (const { index, item } of edit[side]) result.splice(index, 0, item);
    (page[field] as Entity[]) = result;
  }
  return immutablePage(page);
}
export class PageHistory {
  private past: (PageChange | Page)[] = [];
  private future: PageChange[] = [];
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  record(page: Page, next?: Page) {
    const before = Object.isFrozen(page) ? page : immutablePage(clone(page));
    this.past.push(next ? pageChange(before, next) : before);
    if (this.past.length > 60) this.past.shift(); this.future = [];
  }
  undo(current: Page) {
    const previous = this.past.pop(); if (!previous) return;
    const edit = 'lists' in previous ? previous : pageChange(previous, current);
    this.future.push(edit); return applyPageChange(current, edit, 'before');
  }
  redo(current: Page) { const edit = this.future.pop(); if (!edit) return; this.past.push(edit); return applyPageChange(current, edit, 'after'); }
}
