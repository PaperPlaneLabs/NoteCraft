import { expect, it } from 'vitest';
import { createPage, PageHistory, type Stroke } from './model';
import { recolorSweep, recolorTargets } from './recolor';

function fixture() {
  const page = createPage('blank');
  page.strokes = (['pen', 'brush', 'highlighter', 'rectangle'] as const).map((tool, i) => ({
    id: tool, tool, color: '#293444', size: 10, pressure: true, opacity: tool === 'highlighter' ? .3 : 1,
    points: [[100 + i * 100, 80, .5], [100 + i * 100, 120, .8]],
  }));
  page.strokes[0].inkGeometry = [[[[95, 80], [105, 80], [105, 120], [95, 120]]]];
  page.strokes[1].nib = 'glitter';
  page.texts = [{ id: 'text', text: 'Hello', x: 500, y: 80, size: 24, color: '#293444', handwritten: false }];
  return page;
}
it.each(recolorTargets)('recolours only $label across a sparse sweep, preserving geometry and opacity', ({ value }) => {
  const before = fixture();
  const after = recolorSweep(before, [0, 100, .5], [650, 100, .5], 12, '#fa535d', value);
  after.strokes.forEach((stroke, i) => {
    const shouldChange = value === 'all' || value === (stroke.tool === 'rectangle' ? 'shape' : stroke.tool);
    expect(stroke.color).toBe(shouldChange ? '#fa535d' : '#293444');
    expect({ ...stroke, color: '#293444' }).toEqual(before.strokes[i]);
    expect(stroke.points).toBe(before.strokes[i].points);
    expect(stroke.inkGeometry).toBe(before.strokes[i].inkGeometry);
  });
  expect(after.texts[0].color).toBe(value === 'all' || value === 'text' ? '#fa535d' : '#293444');
  expect(before.strokes.every(s => s.color === '#293444')).toBe(true);
});
it('does nothing on misses and already matching colours, and supports undo/redo', () => {
  const page = fixture();
  expect(recolorSweep(page, [0, 0, .5], [650, 0, .5], 12, '#fa535d', 'all')).toBe(page);
  expect(recolorSweep(page, [0, 100, .5], [650, 100, .5], 12, '#293444', 'all')).toBe(page);
  const next = recolorSweep(page, [0, 100, .5], [650, 100, .5], 12, '#fa535d', 'all');
  const history = new PageHistory(); history.record(page, next);
  expect(history.undo(next)).toEqual(page); expect(history.redo(page)).toEqual(next);
});
it.each(['rectangle', 'ellipse', 'triangle', 'line', 'arrow'] as const)('recolours an existing %s', tool => {
  const page = createPage();
  page.strokes = [{ id: tool, tool, color: '#293444', size: 4, pressure: false, points: [[100, 100, .5], [200, 200, .5]] } as Stroke];
  expect(recolorSweep(page, [50, 100, .5], [250, 100, .5], 12, '#9959f5', 'shape').strokes[0].color).toBe('#9959f5');
});
