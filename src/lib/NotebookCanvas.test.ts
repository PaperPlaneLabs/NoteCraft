// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import NotebookCanvas from './NotebookCanvas.svelte';
import { createPage, type Page } from './model';
import { defaultStylus } from './stylus';

beforeAll(() => {
  Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  const context = Object.fromEntries(['scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'rect', 'clip', 'moveTo', 'lineTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'arc', 'ellipse', 'setLineDash'].map(name => [name, vi.fn()]));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});
afterEach(cleanup);

it.each([[200, 'pen'], [800, 'line']])('commits a pen gesture released at %d ms as %s', async (releaseTime, tool) => {
  const page = createPage('blank'), onchange = vi.fn();
  render(NotebookCanvas, props(page, onchange));
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 820, 1160);
  const pointer = (type: string, x: number, y: number, time: number) => {
    const event = new PointerEvent(type, { clientX: x, clientY: y, pointerType: 'mouse', pointerId: 9, bubbles: true });
    Object.defineProperty(event, 'timeStamp', { value: time });
    return fireEvent(canvas, event);
  };
  await pointer('pointerdown', 20, 30, 0);
  await pointer('pointermove', 60, 32, 50);
  await pointer('pointermove', 100, 30, 100);
  await pointer('pointerup', 100, 30, releaseTime);
  expect(onchange.mock.calls[0][0].strokes[0]).toMatchObject({ tool });
});

it.each(['pointerup', 'pointercancel'])('commits or cancels a colour sweep on %s without adding ink', async end => {
  const page = createPage('blank'), onchange = vi.fn();
  page.strokes = [
    { id: 'pen', tool: 'pen', color: '#2586ed', size: 4, pressure: false, points: [[150, 80, .5], [150, 120, .5]] },
    { id: 'highlight', tool: 'highlighter', color: '#ffca45', size: 24, opacity: .3, pressure: false, points: [[150, 80, .5], [150, 120, .5]] },
  ];
  render(NotebookCanvas, { ...props(page, onchange), tool: 'recolor', recolorTarget: 'highlighter' });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 3, buttons: 1, pressure: .5, clientX: 50, clientY: 100 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 3, buttons: 1, pressure: .5, clientX: 250, clientY: 100 });
  expect(onchange).not.toHaveBeenCalled();
  await fireEvent(canvas, new PointerEvent(end, { pointerType: 'pen', pointerId: 3, bubbles: true }));
  if (end === 'pointercancel') expect(onchange).not.toHaveBeenCalled();
  else {
    expect(onchange).toHaveBeenCalledTimes(1);
    expect(onchange.mock.calls[0][0].strokes).toEqual([page.strokes[0], { ...page.strokes[1], color: '#293444' }]);
  }
  expect(page.strokes[1].color).toBe('#ffca45');
});

function props(page: Page, onchange = vi.fn()) {
  return {
    page, tool: 'pen' as const,
    ink: { color: '#293444', size: 4, opacity: 1, smoothing: .65, nib: 'round' as const },
    shape: 'rectangle' as const, filled: false, stylusOnly: true, readOnly: false,
    eraseMode: 'stroke' as const, eraseTarget: 'ink' as const,
    onchange, oninsert: vi.fn(), onedit: vi.fn(), onpan: vi.fn(), onzoom: vi.fn(), onselect: vi.fn(),
  };
}

const shapeHits = [
  ['rectangle', 150, 100], ['ellipse', 150, 100], ['triangle', 150, 100],
  ['line', 150, 150], ['arrow', 185, 195],
] as const;

it('keeps a drawn shape out of the page until confirmed and discards it on cancel', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  const { component } = render(NotebookCanvas, { ...props(page, onchange), tool: 'shape' });
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 820, 1160);

  await fireEvent.pointerDown(canvas, { pointerType: 'mouse', pointerId: 1, clientX: 100, clientY: 100 });
  await fireEvent.pointerMove(canvas, { pointerType: 'mouse', pointerId: 1, clientX: 250, clientY: 200 });
  await fireEvent.pointerUp(canvas, { pointerType: 'mouse', pointerId: 1, clientX: 250, clientY: 200 });

  expect(component.hasShapeDraft()).toBe(true);
  expect(onchange).not.toHaveBeenCalled();
  component.cancelShapeDraft();
  expect(component.hasShapeDraft()).toBe(false);
  expect(page.strokes).toHaveLength(0);
  expect(onchange).not.toHaveBeenCalled();
});

const shapeEraseCases = (['stroke', 'partial'] as const).flatMap(eraseMode =>
  shapeHits.map(([shape, clientX, clientY]) => ({ eraseMode, shape, clientX, clientY })));

it.each(shapeEraseCases)('erases a $shape with the default eraser in $eraseMode mode', async ({ eraseMode, shape, clientX, clientY }) => {
  const page = createPage('blank'), onchange = vi.fn();
  page.strokes = [
    { id: 'shape', tool: shape, color: '#2586ed', size: 4, pressure: false, points: [[100, 100, .5], [200, 200, .5]] },
    { id: 'untouched', tool: shape, color: '#2586ed', size: 4, pressure: false, points: [[400, 400, .5], [500, 500, .5]] },
  ];
  render(NotebookCanvas, { ...props(page, onchange), tool: 'eraser', eraseMode });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .5, clientX: 50, clientY: 50 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .5, clientX, clientY });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 1 });
  expect(onchange).toHaveBeenCalledTimes(1);
  expect(onchange.mock.calls[0][0].strokes).toEqual([page.strokes[1]]);
  expect(page.strokes).toHaveLength(2);
});

it('keeps shapes when erasing only highlighter ink', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  page.strokes = [
    { id: 'shape', tool: 'rectangle', color: '#2586ed', size: 4, pressure: false, points: [[100, 100, .5], [200, 200, .5]] },
    { id: 'highlight', tool: 'highlighter', color: '#ffca45', size: 24, pressure: false, points: [[100, 100, .5], [200, 100, .5]] },
  ];
  render(NotebookCanvas, { ...props(page, onchange), tool: 'eraser', eraseTarget: 'highlighter' });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .5, clientX: 150, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 1 });
  expect(onchange).toHaveBeenCalledTimes(1);
  expect(onchange.mock.calls[0][0].strokes).toEqual([page.strokes[0]]);
});

it('rerenders at device resolution after zoom and keeps stylus coordinates in page units', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  const view = render(NotebookCanvas, { ...props(page, onchange), zoom: 1 });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  await view.rerender({ zoom: 1.5 });
  await waitFor(() => {
    expect(canvas.width).toBe(2460);
    expect(canvas.height).toBe(3480);
  });
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1230, height: 1740 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .4, clientX: 150, clientY: 150 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .8, clientX: 300, clientY: 300 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 1 });
  const saved = onchange.mock.calls[0][0] as Page;
  expect(saved.strokes[0].points).toEqual([[100, 100, .4], [200, 200, .8]]);
  await view.rerender({ page: saved, zoom: 1 });
  await waitFor(() => expect(canvas.width).toBe(1640));
  expect(saved.strokes[0].points).toEqual([[100, 100, .4], [200, 200, .8]]);
});

it('bounds backing buffers at maximum zoom and handles page size changes', async () => {
  const page = { ...createPage('blank'), format: 'legal' as const };
  const view = render(NotebookCanvas, { ...props(page), zoom: 4 });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBeGreaterThan(1640));
  expect(canvas.width * canvas.height).toBeLessThan(12_010_000);
  expect(Math.max(canvas.width, canvas.height)).toBeLessThanOrEqual(8192);
  await view.rerender({ page: { ...page, format: 'square' }, zoom: 1 });
  await waitFor(() => {
    expect(canvas.width).toBe(1640);
    expect(canvas.height).toBe(1640);
  });
});

it('keeps the existing bitmap through continuous zoom and sharpens only after it settles', async () => {
  const view = render(NotebookCanvas, { ...props(createPage('blank')), zoom: 1 });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    for (const zoom of [1.1, 1.2, 1.3]) {
      await view.rerender({ zoom });
      await vi.advanceTimersByTimeAsync(60);
      expect(canvas.width).toBe(1640);
    }
    await vi.advanceTimersByTimeAsync(59);
    expect(canvas.width).toBe(1640);
    await vi.advanceTimersByTimeAsync(1);
    expect(canvas.width).toBe(2132);
    expect(canvas.height).toBe(3016);
  } finally { vi.useRealTimers(); }
});

it('moves the pinch anchor with both fingers without also scrolling the page independently', async () => {
  const onzoom = vi.fn(), onpan = vi.fn();
  render(NotebookCanvas, { ...props(createPage('blank')), onzoom, onpan });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(canvas.width).toBe(1640));
  await fireEvent.pointerDown(canvas, { pointerType: 'touch', pointerId: 1, clientX: 100, clientY: 100 });
  await fireEvent.pointerDown(canvas, { pointerType: 'touch', pointerId: 2, clientX: 200, clientY: 100 });
  await fireEvent.pointerMove(canvas, { pointerType: 'touch', pointerId: 2, clientX: 220, clientY: 100 });
  expect(onzoom).toHaveBeenLastCalledWith(1.2, [160, 100], [10, 0]);
  expect(onpan).not.toHaveBeenCalled();
});

it.each(['canvas', 'native'])('keeps a palm-first gesture from interfering with %s pen input', async path => {
  const onzoom = vi.fn(), onpan = vi.fn(), onchange = vi.fn();
  render(NotebookCanvas, { ...props(createPage('blank'), onchange), onzoom, onpan });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 820, 1160);
  const palm = { pointerType: 'touch', pointerId: 1, clientX: 100, clientY: 100 };
  const pen = { pointerType: 'pen', pointerId: 2, button: 0, buttons: 1, pressure: .5, clientX: 140, clientY: 140 };
  const finger = { pointerType: 'touch', pointerId: 3, clientX: 200, clientY: 100 };
  const fresh = { ...finger, pointerId: 4 };
  await fireEvent.pointerDown(canvas, palm);
  if (path === 'native') await fireEvent(window, new Event('notetaker-native-ink-started'));
  else await fireEvent.pointerDown(canvas, pen);

  await fireEvent.pointerMove(canvas, { ...palm, clientX: 120 });
  await fireEvent.pointerDown(canvas, finger);
  await fireEvent.pointerMove(canvas, { ...finger, clientX: 220 });
  if (path === 'native') await fireEvent(window, new Event('notetaker-native-ink-contact-ended'));
  else {
    await fireEvent.pointerMove(canvas, { ...pen, clientX: 155 });
    await fireEvent.pointerUp(canvas, { ...pen, buttons: 0 });
    expect(onchange).toHaveBeenCalledOnce();
    expect(onchange.mock.calls[0][0].strokes[0].points).toHaveLength(2);
  }

  await fireEvent.pointerMove(canvas, { ...palm, clientX: 130 });
  await fireEvent.pointerMove(canvas, { ...finger, clientX: 230 });
  expect(onpan).not.toHaveBeenCalled();
  expect(onzoom).not.toHaveBeenCalled();
  await fireEvent.pointerDown(canvas, fresh);
  await fireEvent.pointerMove(canvas, { ...fresh, clientX: 220 });
  expect(onpan).toHaveBeenCalledWith(20, 0);
  expect(onzoom).not.toHaveBeenCalled();
  await fireEvent.pointerUp(canvas, palm);
  await fireEvent.pointerUp(canvas, finger);
  await fireEvent.pointerDown(canvas, palm);
  await fireEvent.pointerMove(canvas, { ...fresh, clientX: 240 });
  expect(onzoom).toHaveBeenCalledOnce();
});

it('allows intentional panning while the stylus hovers', async () => {
  const onpan = vi.fn();
  render(NotebookCanvas, { ...props(createPage('blank')), onpan });
  const canvas = screen.getByTestId('ink-canvas');
  const pen = { pointerType: 'pen', pointerId: 2, buttons: 0 };
  const touch = { pointerType: 'touch', pointerId: 1, clientX: 100, clientY: 100 };
  await fireEvent.pointerOver(canvas, pen);
  await fireEvent.pointerDown(canvas, touch);
  await fireEvent.pointerMove(canvas, { ...pen, clientX: 130 });
  await fireEvent.pointerMove(canvas, { ...touch, clientX: 125 });
  expect(onpan).toHaveBeenCalledWith(25, 0);
});

it.each([.5, 1, 2])('keeps the stylus correction fixed on screen at zoom %s, including coalesced samples', async zoom => {
  const page = createPage('blank'), onchange = vi.fn();
  render(NotebookCanvas, { ...props(page, onchange), zoom, stylus: { ...defaultStylus(), offsetX: 1, offsetY: -2 } });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 30, top: 50, width: 820 * zoom, height: 1160 * zoom } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .4, clientX: 130, clientY: 150 });
  const move = new PointerEvent('pointermove', { bubbles: true, pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .8, clientX: 230, clientY: 250 });
  Object.defineProperty(move, 'getCoalescedEvents', { value: () => [
    new PointerEvent('pointermove', { pointerType: 'pen', buttons: 1, pressure: .6, clientX: 180, clientY: 200 }),
    new PointerEvent('pointermove', { pointerType: 'pen', buttons: 1, pressure: .8, clientX: 230, clientY: 250 }),
  ] });
  await fireEvent(canvas, move);
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 1 });
  expect(onchange.mock.calls[0][0].strokes[0].points).toEqual([
    [101 / zoom, 98 / zoom, .4], [151 / zoom, 148 / zoom, .6], [201 / zoom, 198 / zoom, .8],
  ]);
});

it.each(['mouse', 'touch'])('does not offset %s drawing when a stylus correction is saved', async pointerType => {
  const page = createPage('blank'), onchange = vi.fn();
  render(NotebookCanvas, { ...props(page, onchange), stylusOnly: false, stylus: { ...defaultStylus(), offsetX: 2, offsetY: -2 } });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType, pointerId: 1, button: 0, buttons: 1, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType, pointerId: 1 });
  expect(onchange.mock.calls[0][0].strokes[0].points).toEqual([[100, 100, .5]]);
});

it('uses the corrected pen position for erasing and leaves the source page intact', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  page.strokes = [{ id: 'dot', tool: 'pen', color: '#293444', size: 2, pressure: false, points: [[100, 100, .5]] }];
  render(NotebookCanvas, { ...props(page, onchange), tool: 'eraser', ink: { ...props(page).ink, size: 2 }, stylus: { ...defaultStylus(), offsetX: 20, offsetY: -20 } });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .5, clientX: 80, clientY: 120 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 1 });
  expect(onchange.mock.calls[0][0].strokes).toEqual([]);
  expect(page.strokes).toHaveLength(1);
});

it('ignores hover and starts a light stroke only once it reaches the configured contact pressure', async () => {
  const onchange = vi.fn(), page = createPage('blank');
  render(NotebookCanvas, { ...props(page, onchange), stylus: { ...defaultStylus(), minimumPressure: .03 } });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 4, buttons: 2, pressure: 0, clientX: 50, clientY: 50 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 4, buttons: 0, pressure: 0, clientX: 70, clientY: 70 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 4 });
  expect(onchange).not.toHaveBeenCalled();
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 5, buttons: 1, pressure: .01, clientX: 80, clientY: 80 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 5, buttons: 1, pressure: .06, clientX: 90, clientY: 90 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 5 });
  expect(onchange).toHaveBeenCalledTimes(1);
  expect(onchange.mock.calls[0][0].strokes[0].points[0]).toEqual([90, 90, .06]);
});
