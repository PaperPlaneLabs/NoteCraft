import { copyPage, createPage, type Page, type PageFormat, type Paper } from './model';
import { transformSelection } from './selection';

// Logical canvas pixels. Existing pages keep their original A4 dimensions.
export const PAGE_FORMATS: Record<PageFormat, { label: string; width: number; height: number; millimeters: [number, number] }> = {
  a4: { label: 'A4', width: 820, height: 1160, millimeters: [210, 297] },
  a5: { label: 'A5', width: 580, height: 820, millimeters: [148, 210] },
  letter: { label: 'Letter', width: 850, height: 1100, millimeters: [215.9, 279.4] },
  legal: { label: 'Legal', width: 850, height: 1400, millimeters: [215.9, 355.6] },
  square: { label: 'Square', width: 820, height: 820, millimeters: [210, 210] },
};
export const TEMPLATE_GROUPS: { label: string; papers: Paper[] }[] = [
  { label: 'Basic', papers: ['blank', 'ruled', 'grid', 'dotted'] },
  { label: 'Education', papers: ['hexagonal', 'cornell-a', 'cornell-b', 'legal', 'engineering'] },
  { label: 'Music', papers: ['music', 'tablature', 'guitar'] },
];
export const PAPER_COLORS = [
  { color: '#ffffff', label: 'White' }, { color: '#fbf8e9', label: 'Cream' },
  { color: '#ddc9a2', label: 'Sand' }, { color: '#dfe8f3', label: 'Blue' },
  { color: '#303030', label: 'Charcoal' }, { color: '#000000', label: 'Black' },
];
export type PageTemplate = Pick<Page, 'paper' | 'color' | 'format' | 'landscape' | 'density' | 'lineWidth' | 'lineColor' | 'background' | 'backgroundFit'>;
export function pageDimensions(page: Pick<Page, 'format' | 'landscape'>) {
  const f = PAGE_FORMATS[page.format ?? 'a4'];
  return page.landscape ? { width: f.height, height: f.width } : { width: f.width, height: f.height };
}
export function pageMillimeters(page: Pick<Page, 'format' | 'landscape'>): [number, number] {
  const [w, h] = PAGE_FORMATS[page.format ?? 'a4'].millimeters;
  return page.landscape ? [h, w] : [w, h];
}
export function isDarkPaper(color: string) {
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  return rgb[0] * .2126 + rgb[1] * .7152 + rgb[2] * .0722 < 110;
}
export function automaticLineColor(color: string) { return isDarkPaper(color) ? '#666d78' : '#b7c3cf'; }
export function templateOf(page: Page): PageTemplate {
  return { paper: page.paper, color: page.color, format: page.format, landscape: page.landscape,
    density: page.density, lineWidth: page.lineWidth, lineColor: page.lineColor,
    background: page.background, backgroundFit: page.backgroundFit };
}
export function blankPageFrom(page: Page): Page { return { ...createPage(), ...templateOf(page) }; }
export function applyTemplate(page: Page, template: PageTemplate, fitContent = true, keepBackground = false): Page {
  const old = pageDimensions(page), target = pageDimensions(template);
  let next = copyPage(page);
  if (fitContent && (old.width !== target.width || old.height !== target.height)) {
    const scale = Math.min(target.width / old.width, target.height / old.height);
    const ids = [...page.strokes, ...page.texts, ...(page.objects || [])].map(o => o.id);
    next = transformSelection(next, ids, (target.width - old.width * scale) / 2, (target.height - old.height * scale) / 2, scale);
    // Very small objects must still round-trip through backup validation.
    for (const o of next.objects || []) { o.width = Math.max(1, o.width); o.height = Math.max(1, o.height); }
  }
  const background = keepBackground ? { background: page.background, backgroundFit: page.backgroundFit } : {};
  const result = { ...next, ...template, ...background };
  if (result.background !== page.background || result.backgroundFit !== page.backgroundFit) delete result.pdfText;
  return result;
}
