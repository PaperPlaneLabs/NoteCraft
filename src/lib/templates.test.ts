import { describe, expect, it, vi } from 'vitest';
import { clone, createNotebook, createPage, PAPER_LABELS, validateLibrary, PageHistory } from './model';
import { applyTemplate, blankPageFrom, templateOf, pageDimensions, pageMillimeters, isDarkPaper, automaticLineColor } from './templates';
import { fittedZoom } from './zoom';
import { drawPaper } from './paper';

describe('saved page templates', () => {
  it('round trips every template and old pages without template settings', () => {
    const notebook = createNotebook('Paper', '#2586ed', 'blank');
    notebook.pages = Object.keys(PAPER_LABELS).map(paper => ({ ...createPage(paper as keyof typeof PAPER_LABELS), color: '#000000', format: 'letter', landscape: true, density: 7, lineWidth: 8, lineColor: '#586573' }));
    const library = { version: 1 as const, folders: [], notebooks: [notebook] };
    expect(validateLibrary(JSON.parse(JSON.stringify(library)))).toEqual(library);
    notebook.pages.push(createPage('grid'));
    expect(validateLibrary(library).notebooks[0].pages).toHaveLength(13);
  });
  it.each([{ format: 'script' }, { density: 0 }, { density: Infinity }, { lineWidth: 11 }, { lineColor: 'red' }, { landscape: 'yes' }, { backgroundFit: 'stretch' }])('rejects invalid paper settings %j', settings => {
    const notebook = createNotebook('Paper', '#2586ed', 'blank'); Object.assign(notebook.pages[0], settings);
    expect(() => validateLibrary({ version: 1, folders: [], notebooks: [notebook] })).toThrow();
  });
  it('fits mixed editable content proportionally when changing orientation and undo restores it', () => {
    const page = createPage();
    page.strokes.push({ id: 'ink', tool: 'pen', color: '#293444', size: 5, pressure: true, points: [[100, 200, .6], [300, 400, .8]] });
    page.texts.push({ id: 'text', x: 80, y: 300, size: 28, text: 'Keep me', color: '#293444', handwritten: false });
    page.objects = [{ id: 'image', kind: 'image', x: 100, y: 100, width: 200, height: 100, source: 'data:image/png;base64,AAAA' }];
    const history = new PageHistory(); history.record(page);
    const next = applyTemplate(page, { ...templateOf(page), paper: 'cornell-b', format: 'a5', landscape: true });
    const scale = 580 / 1160, dx = (820 - 820 * scale) / 2;
    expect(next.strokes[0].points[0]).toEqual([100 * scale + dx, 200 * scale, .6]);
    expect(next.objects?.[0]).toMatchObject({ width: 100, height: 50 });
    expect(next.texts[0]).toMatchObject({ text: 'Keep me', size: 14 });
    expect(history.undo(next)).toEqual(page);
    expect(applyTemplate(page, { ...templateOf(page), format: 'a5' }, false).strokes).toEqual(page.strokes);
  });
  it('inherits the full custom template on a fresh page without copying its annotations', () => {
    const page = { ...createPage('music', '#000000'), format: 'a5' as const, landscape: true, density: 8, lineWidth: 7, lineColor: '#778899', background: 'data:image/png;base64,AAAA', backgroundFit: 'contain' as const };
    page.texts.push({ id: 'text', x: 10, y: 10, text: 'Only here', color: '#ffffff', size: 20, handwritten: false });
    const next = blankPageFrom(page);
    expect(templateOf(next)).toEqual(templateOf(page)); expect(next.id).not.toBe(page.id); expect(next.texts).toEqual([]);
  });
  it('can preserve existing imported backgrounds or replace them with built-in paper', () => {
    const page = { ...createPage(), background: 'data:image/png;base64,AAAA' };
    const template = { ...templateOf(page), paper: 'ruled' as const, background: undefined };
    expect(applyTemplate(page, template, true, true).background).toBe(page.background);
    expect(applyTemplate(page, template).background).toBeUndefined();
  });
  it('fits zoom to each page size and reports physical export dimensions', () => {
    expect(pageDimensions(createPage())).toEqual({ width: 820, height: 1160 });
    const page = { ...createPage(), format: 'letter' as const, landscape: true };
    expect(pageDimensions(page)).toEqual({ width: 1100, height: 850 });
    expect(pageMillimeters(page)).toEqual([279.4, 215.9]);
    expect(fittedZoom('page', 1280, 800, 1100, 850)).toBeCloseTo(752 / 850);
    expect(isDarkPaper('#ff00ff')).toBe(true); expect(isDarkPaper('#ffffff')).toBe(false);
    expect(automaticLineColor('#000000')).not.toBe(automaticLineColor('#ffffff'));
  });
});

describe('paper pattern rendering', () => {
  const context = () => ({ save: vi.fn(), restore: vi.fn(), fillRect: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(), arc: vi.fn(), fill: vi.fn() }) as unknown as CanvasRenderingContext2D;
  it('density increases ruled lines, width changes their thickness, and dark paper gets visible lines', () => {
    const sparse = context(), dense = context();
    drawPaper(sparse, { ...createPage('ruled'), density: 1, lineWidth: 1 });
    drawPaper(dense, { ...createPage('ruled', '#000000'), density: 10, lineWidth: 10 });
    expect(vi.mocked(dense.lineTo).mock.calls.length).toBeGreaterThan(vi.mocked(sparse.lineTo).mock.calls.length);
    expect(dense.lineWidth).toBeGreaterThan(sparse.lineWidth);
    expect(dense.strokeStyle).toBe('#666d78');
  });
  it('draws every education and music pattern within the selected canvas bounds', () => {
    for (const paper of Object.keys(PAPER_LABELS) as (keyof typeof PAPER_LABELS)[]) {
      const ctx = context(); drawPaper(ctx, { ...createPage(paper), format: 'a5', landscape: true });
      expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 820, 580); expect(ctx.clip).toHaveBeenCalled();
      if (paper !== 'blank' && paper !== 'dotted') expect(vi.mocked(ctx.lineTo).mock.calls.length).toBeGreaterThan(0);
      if (paper === 'dotted') expect(vi.mocked(ctx.arc).mock.calls.length).toBeGreaterThan(0);
    }
  });
});
