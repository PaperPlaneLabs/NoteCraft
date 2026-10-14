// @vitest-environment happy-dom
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import NotebookCanvas from './NotebookCanvas.svelte';
import { createPage, type Page } from './model';
import { defaultStylus } from './stylus';

beforeAll(() => {
  Object.defineProperty(window, 'devicePixelRatio', { value: 2, configurable: true });
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  const context = Object.fromEntries(['scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'rect', 'clip', 'moveTo', 'lineTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'arc', 'setLineDash'].map(name => [name, vi.fn()]));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});
afterEach(cleanup);

function props(page: Page, onchange = vi.fn()) {
  return {
    page, tool: 'pen' as const,
    ink: { color: '#293444', size: 4, opacity: 1, smoothing: .65, nib: 'round' as const },
    shape: 'rectangle' as const, filled: false, stylusOnly: true, readOnly: false,
    eraseMode: 'stroke' as const, eraseTarget: 'ink' as const,
    onchange, oninsert: vi.fn(), onedit: vi.fn(), onpan: vi.fn(), onzoom: vi.fn(), onselect: vi.fn(),
  };
}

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
