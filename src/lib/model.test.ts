import { describe, expect, it } from 'vitest';
import { clone, copyPage, createPage, immutablePage, PageHistory, validateLibrary } from './model';
import { seedLibrary } from './seed';
import { insidePolygon, segmentDistance, strokeHit } from './geometry';

describe('editable notebook backups', () => {
  it('round-trips all editable sample content', () => {
    const library = seedLibrary();
    expect(validateLibrary(JSON.parse(JSON.stringify(library)))).toEqual(library);
  });
  it('rejects damaged backups without modifying the valid library', () => {
    const library = seedLibrary(), before = clone(library);
    const damaged = clone(library); damaged.notebooks[0].pages = [];
    expect(() => validateLibrary(damaged)).toThrow('valid Notetaker backup');
    expect(library).toEqual(before);
  });
  it('rejects duplicate page IDs and non-image background data', () => {
    const library = seedLibrary(); library.notebooks[0].pages[1].id = library.notebooks[0].pages[0].id;
    expect(() => validateLibrary(library)).toThrow();
    const fresh = seedLibrary(); fresh.notebooks[0].pages[0].background = 'javascript:alert(1)';
    expect(() => validateLibrary(fresh)).toThrow();
  });
  it('rejects non-finite point coordinates and unknown drawing tools', () => {
    const library = seedLibrary(); library.notebooks[0].pages[0].strokes[0].points[0][0] = NaN;
    expect(() => validateLibrary(library)).toThrow();
    const malformed = clone(seedLibrary()) as unknown as { notebooks: { pages: { strokes: { tool: string }[] }[] }[] };
    malformed.notebooks[0].pages[0].strokes[0].tool = 'script';
    expect(() => validateLibrary(malformed)).toThrow();
  });
});

describe('page history', () => {
  it('reuses unchanged ink and reverses only added, replaced or removed objects', () => {
    const page = createPage(); page.strokes = [
      {id:'kept',tool:'pen',color:'#293444',size:4,pressure:true,points:[[1,2,.5]]},
      {id:'erased',tool:'pen',color:'#293444',size:4,pressure:true,points:[[3,4,.5]]},
    ];
    const before = immutablePage(page), changed = copyPage(before);
    changed.strokes = [before.strokes[0], { ...before.strokes[1], id:'replacement' }];
    const after = immutablePage(changed), history = new PageHistory(); history.record(before, after);
    const undone = history.undo(after)!;
    expect(undone).toEqual(before); expect(undone.strokes[0]).toBe(before.strokes[0]);
    expect(undone.strokes[0].points).toBe(after.strokes[0].points);
    const redone = history.redo(undone)!;
    expect(redone).toEqual(after); expect(redone.strokes[1]).toBe(after.strokes[1]);
    expect(() => redone.strokes[0].points.push([7,8,.5])).toThrow();
  });
  it('keeps independent page histories and clears redo after a new edit', () => {
    const first = createPage(), second = createPage('grid');
    const a = new PageHistory(), b = new PageHistory();
    a.record(first); const changed = { ...first, color: '#edf4fb' };
    expect(a.undo(changed)).toEqual(first); expect(a.canRedo).toBe(true);
    expect(b.undo(second)).toBeUndefined();
    a.record(first); expect(a.canRedo).toBe(false);
  });
  it('stores a snapshot so later mutations cannot change an undo target', () => {
    const page = createPage(); const history = new PageHistory(); history.record(page);
    page.color = '#eff5ef';
    expect(history.undo(page)?.color).toBe('#fffefb');
    expect(history.redo(createPage())?.color).toBe('#eff5ef');
  });
});

describe('eraser and selection geometry', () => {
  it('hits the segment between widely spaced samples', () => {
    expect(segmentDistance([50, 2, .5], [0, 0, .5], [100, 0, .5])).toBe(2);
    const stroke = { id: 'line', tool: 'pen' as const, points: [[0, 0, .5], [100, 0, .5]] as [number, number, number][], size: 4, color: '#2586ed', pressure: true };
    expect(strokeHit(stroke, [50, 3, .5], 2)).toBe(true);
    expect(strokeHit(stroke, [50, 30, .5], 2)).toBe(false);
  });
  it('erases a shape at its outline without treating the empty interior as ink', () => {
    const stroke = { id: 'box', tool: 'rectangle' as const, points: [[10, 10, .5], [110, 110, .5]] as [number, number, number][], size: 3, color: '#2586ed', pressure: false };
    expect(strokeHit(stroke, [60, 10, .5], 3)).toBe(true);
    expect(strokeHit(stroke, [60, 60, .5], 3)).toBe(false);
    expect(strokeHit({ ...stroke, tool: 'ellipse' }, [60, 10, .5], 3)).toBe(true);
    expect(strokeHit({ ...stroke, tool: 'ellipse' }, [60, 60, .5], 3)).toBe(false);
  });
  it('handles a concave lasso', () => {
    const polygon: [number, number, number][] = [[0, 0, .5], [100, 0, .5], [100, 100, .5], [50, 50, .5], [0, 100, .5]];
    expect(insidePolygon([50, 25, .5], polygon)).toBe(true);
    expect(insidePolygon([50, 85, .5], polygon)).toBe(false);
  });
});
