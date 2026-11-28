import { expect, it } from 'vitest';
import { moveShape, resizeShape, sameShapeGeometry, type ShapeStroke } from './shape-edit';

const page = { width: 200, height: 200 };
const rectangle: ShapeStroke = {
  id: 'shape', tool: 'rectangle', color: '#293444', pressure: false, size: 4,
  points: [[90, 100, .5], [20, 30, .5]],
};

it('resizes the chosen corner of a rectangle drawn in reverse and anchors the opposite corner', () => {
  const resized = resizeShape(rectangle, 'top-right', 20, -10, page);

  expect(resized.points).toEqual([[20, 20, .5], [110, 100, .5]]);
  expect(sameShapeGeometry(resized, rectangle)).toBe(false);
  expect(sameShapeGeometry(resizeShape(resized, 'top-right', -20, 10, page), rectangle)).toBe(true);
  expect(rectangle.points).toEqual([[90, 100, .5], [20, 30, .5]]);
});

it('edits an arrow endpoint without moving the other endpoint or reversing the arrow', () => {
  const arrow: ShapeStroke = { ...rectangle, tool: 'arrow' };

  expect(resizeShape(arrow, 'end', 150, -80, page).points).toEqual([[90, 100, .5], [170, 0, .5]]);
  expect(resizeShape(arrow, 'start', 20, 10, page).points).toEqual([[110, 110, .5], [20, 30, .5]]);
  expect(sameShapeGeometry(arrow, { ...arrow, points: [...arrow.points].reverse() })).toBe(false);
});

it('keeps a shape within the page when moved and lets older out-of-bounds shapes move back in', () => {
  expect(moveShape(rectangle, -100, 200, page).points).toEqual([[70, 200, .5], [0, 130, .5]]);

  const offPage: ShapeStroke = { ...rectangle, points: [[-10, 90, .5], [60, 140, .5]] };
  expect(moveShape(offPage, 12, 0, page).points).toEqual([[2, 90, .5], [72, 140, .5]]);
});
