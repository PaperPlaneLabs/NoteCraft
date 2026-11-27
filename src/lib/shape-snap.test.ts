import { expect, it } from 'vitest';
import type { Point, Stroke } from './model';
import { snapHeldStroke } from './shape-snap';

const pen = (points: Point[]): Stroke => ({ id: 'pen', tool: 'pen', color: '#293444', size: 4, pressure: true, points });

it('converts a complete circle and a two-sided arrowhead into editable shapes', () => {
  const circle = pen(Array.from({ length: 17 }, (_, i) => {
    const angle = i * Math.PI / 8;
    return [60 + 24 * Math.cos(angle), 60 + 25 * Math.sin(angle), .5];
  }));
  expect(snapHeldStroke(circle)).toMatchObject({ id: 'pen', tool: 'ellipse', size: 4, points: [[35.5, 35.5, .5], [84.5, 84.5, .5]] });
  const arrow = pen([[5, 55, .5], [45, 54, .5], [105, 55, .5], [83, 43, .5], [104, 55, .5], [85, 68, .5]]);
  expect(snapHeldStroke(arrow)).toMatchObject({ tool: 'arrow', points: [arrow.points[0], arrow.points[2]] });
});

it('leaves an ambiguous freehand stroke with its original geometry', () => {
  const stroke = pen([[10, 10, .5], [30, 55, .5], [60, 20, .5], [100, 65, .5]]);
  expect(snapHeldStroke(stroke)).toBe(stroke);
});
