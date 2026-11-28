import { describe, expect, it } from 'vitest';
import { normalizeInkOutlines } from './ink-geometry';
import { eraseStroke, strokeHit } from './geometry';
import { copySelection, pasteSelection, selectionBounds, transformSelection } from './selection';
import { createNotebook, createPage, immutablePage, validateLibrary, type Library, type Stroke } from './model';

function nativeStroke(): Stroke {
  return { id: 'native', tool: 'pen', color: '#2586ed', size: 4, pressure: true,
    points: [[10, 15, .3], [50, 15, .7], [100, 15, .5]],
    inkGeometry: normalizeInkOutlines([[[10, 10], [100, 10], [100, 20], [10, 20]]]) };
}
describe('portable native ink geometry', () => {
  it('unions overlapping native outlines without punching a hole in overlaps', () => {
    const stroke = nativeStroke();
    stroke.inkGeometry = normalizeInkOutlines([[[0, 0], [20, 0], [20, 20], [0, 20]], [[10, 0], [30, 0], [30, 20], [10, 20]]]);
    expect(strokeHit(stroke, [15, 10, .5], 0)).toBe(true);
    expect(strokeHit(stroke, [35, 10, .5], 1)).toBe(false);
  });
  it('partially erases vectors and keeps remaining pieces in place with independent IDs', () => {
    const original = nativeStroke(), before = JSON.stringify(original);
    const parts = eraseStroke(original, [50, 15, .5], 8);
    expect(parts).toHaveLength(2);
    expect(new Set(parts.map(s => s.id)).size).toBe(2);
    expect(parts.some(s => strokeHit(s, [50, 15, .5], 1))).toBe(false);
    expect(parts.some(s => strokeHit(s, [20, 15, .5], 0))).toBe(true);
    expect(parts.some(s => strokeHit(s, [90, 15, .5], 0))).toBe(true);
    expect(JSON.stringify(original)).toBe(before);
    expect(eraseStroke(original, [50, 15, .5], 100)).toEqual([]);
  });
  it('preserves an erased hole during later hit testing', () => {
    const stroke = nativeStroke();
    stroke.inkGeometry = normalizeInkOutlines([[[0, 0], [100, 0], [100, 100], [0, 100]]]);
    const [cut] = eraseStroke(stroke, [50, 50, .5], 10);
    expect(cut.inkGeometry![0]).toHaveLength(2);
    expect(strokeHit(cut, [50, 50, .5], 1)).toBe(false);
    expect(strokeHit(cut, [60, 50, .5], 1)).toBe(true);
  });
  it('moves, resizes, copies, and freezes native outlines with their source points', () => {
    const page = immutablePage({ ...createPage(), strokes: [nativeStroke()] });
    const next = transformSelection(page, ['native'], 5, 7, 2);
    expect(selectionBounds(next, ['native'])).toEqual({ x: 25, y: 27, right: 205, bottom: 47 });
    expect(next.strokes[0].points[0]).toEqual([25, 37, .3]);
    const pasted = pasteSelection(next, copySelection(next, ['native']), 24);
    expect(selectionBounds(pasted.page, pasted.ids)).toEqual({ x: 49, y: 51, right: 229, bottom: 71 });
    expect(Object.isFrozen(page.strokes[0].inkGeometry![0][0][0])).toBe(true);
    expect(page.strokes[0].inkGeometry![0][0][0]).toEqual([10, 10]);
  });
  it('round-trips native geometry in backups and rejects damaged rings', () => {
    const notebook = createNotebook('Ink test', '#2586ed', 'blank'); notebook.pages[0].strokes = [nativeStroke()];
    const library: Library = { version: 1, notebooks: [notebook], folders: [] };
    expect(validateLibrary(JSON.parse(JSON.stringify(library)))).toEqual(library);
    notebook.pages[0].strokes[0].inkGeometry![0][0][0][0] = Number.NaN;
    expect(() => validateLibrary(library)).toThrow('valid NoteCraft backup');
  });
});
