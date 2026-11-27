import { expect, it } from 'vitest';
import { createCanvas } from '@napi-rs/canvas';
import { glitterParticles } from './glitter';
import { drawStroke } from './render';
import { validateLibrary, type Stroke } from './model';
import { seedLibrary } from './seed';
import { eraseStroke } from './geometry';

const stroke: Stroke = { id: 'glitter', tool: 'brush', nib: 'glitter', color: '#9959f5', size: 12, pressure: false, points: [[20, 30, .5], [180, 30, .5]] };
it.each(['round', 'calligraphy', 'native', 'highlighter'] as const)('clips static and animated glitter inside the %s stroke', kind => {
  const plain: Stroke = { ...stroke, tool: kind === 'highlighter' ? 'highlighter' : 'brush', opacity: kind === 'highlighter' ? .3 : 1, nib: kind === 'calligraphy' ? 'calligraphy' : 'round', size: 20, pressure: true,
    points: [[20, 30, .1], [60, 40, .8], [110, 20, .2], [180, 35, .05]],
    ...(kind === 'native' ? { inkGeometry: [[[[20, 25], [180, 25], [180, 35], [20, 35], [20, 25]]]] as Stroke['inkGeometry'] } : {}) };
  const canvas = createCanvas(220, 80), ctx = canvas.getContext('2d') as unknown as CanvasRenderingContext2D;
  drawStroke(ctx, plain); const base = canvas.data();
  ctx.clearRect(0, 0, 220, 80); drawStroke(ctx, { ...plain, glitter: true }); const decorated = canvas.data();
  expect(decorated).not.toEqual(base);
  const exaggerated = [{ x: 100, y: 30, radius: 50, light: true }];
  drawStroke(ctx, { ...plain, glitter: true }, true, { particles: exaggerated, phase: 0 });
  const animated = canvas.data();
  for (let i = 3; i < base.length; i += 4) if (!base[i]) {
    expect(decorated[i]).toBe(0); expect(animated[i]).toBe(0);
  }
});
it('keeps glitter pixels and colour stable through backup round trips', () => {
  const library = seedLibrary(); library.notebooks[0].pages[0].strokes = [stroke];
  const restored = validateLibrary(JSON.parse(JSON.stringify(library))).notebooks[0].pages[0].strokes[0];
  const pixels = (s: Stroke) => { const canvas = createCanvas(220, 80); drawStroke(canvas.getContext('2d') as unknown as CanvasRenderingContext2D, s); return canvas.data(); };
  expect(pixels(restored)).toEqual(pixels(stroke));
  expect(pixels(stroke)).not.toEqual(pixels({ ...stroke, color: '#fa535d' }));
  expect(pixels(stroke).some(value => value !== 0)).toBe(true);
});
it('bounds particle allocation without truncating long strokes', () => {
  const particles = glitterParticles({ ...stroke, points: [[0, 0, .5], [1e6, 0, .5]] });
  expect(particles.length).toBeLessThanOrEqual(4096);
  expect(particles.at(-1)!.x).toBeGreaterThan(999000);
  expect(glitterParticles(stroke, 48).length).toBeLessThanOrEqual(48);
  expect(glitterParticles({ ...stroke, points: [[30, 30, .5]] })).toHaveLength(1);
});
it('keeps glitter editable with partial and whole erasing', () => {
  const fragments = eraseStroke(stroke, [100, 30, .5], 12);
  expect(fragments.length).toBe(2);
  expect(fragments.every(s => s.nib === 'glitter')).toBe(true);
});
