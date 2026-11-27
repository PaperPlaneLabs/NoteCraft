/// <reference types="node" />
// @vitest-environment happy-dom
import { createHash } from 'node:crypto';
import { createCanvas, Path2D, type Canvas } from '@napi-rs/canvas';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import NotebookCanvas from './NotebookCanvas.svelte';
import { createPage, type Page } from './model';
import { defaultStylus } from './stylus';
import { renderPage } from './render';
import { preferences } from './preferences.svelte';
import { SMILEYS, SMILEY_COLOR } from './smileys';

const surfaces = new WeakMap<HTMLCanvasElement, Canvas>();
const frames = new Map<number, FrameRequestCallback>();
let nextFrame = 0;
let copiedPixels = 0;
let visibility: IntersectionObserverCallback;
function surface(element: HTMLCanvasElement) {
  let canvas = surfaces.get(element);
  if (!canvas) { canvas = createCanvas(element.width, element.height); surfaces.set(element, canvas); }
  if (canvas.width !== element.width) canvas.width = element.width;
  if (canvas.height !== element.height) canvas.height = element.height;
  return canvas;
}
function paintFrame() { const pending = [...frames.values()]; frames.clear(); pending.forEach(fn => fn(performance.now())); }
function pixels(element: HTMLCanvasElement) { return createHash('sha256').update(surface(element).data()).digest('hex'); }
beforeAll(() => {
  vi.stubGlobal('Path2D', Path2D);
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { visibility = callback; }
    observe() { visibility([{ isIntersecting: true } as IntersectionObserverEntry], this as unknown as IntersectionObserver); }
    disconnect() {}
  });
  Object.defineProperty(window, 'devicePixelRatio', { value: 1, configurable: true });
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++nextFrame, fn); return nextFrame; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  for (const dimension of ['width', 'height'] as const) {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, dimension)!;
    vi.spyOn(HTMLCanvasElement.prototype, dimension, 'set').mockImplementation(function (this: HTMLCanvasElement, value: number) {
      descriptor.set!.call(this, value); const native = surfaces.get(this); if (native) native[dimension] = this[dimension];
    });
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (this: HTMLCanvasElement) {
    const ctx = surface(this).getContext('2d');
    return new Proxy(ctx, {
      get(target, key) {
        if (key === 'drawImage') return (image: HTMLCanvasElement, ...args: number[]) => {
          copiedPixels += args.length === 8 ? args[2] * args[3] : image.width * image.height;
          Reflect.apply(target.drawImage, target, [surface(image), ...args]);
        };
        const value = Reflect.get(target, key, target); return typeof value === 'function' ? value.bind(target) : value;
      },
      set(target, key, value) { return Reflect.set(target, key, value, target); },
    }) as unknown as CanvasRenderingContext2D;
  });
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});
afterEach(() => { cleanup(); frames.clear(); });

it('renders all six smileys with distinct faces in the page export renderer', async () => {
  const page = createPage('blank');
  const canvas = document.createElement('canvas');
  const renderedFaces = new Set<string>();
  for (const face of SMILEYS) {
    page.objects = [{ id: face.id, kind: 'sticker', sticker: face.id, color: SMILEY_COLOR, x: 0, y: 0, width: 64, height: 64 }];
    await renderPage(canvas, page);
    expect([...surface(canvas).getContext('2d').getImageData(32, 13, 1, 1).data]).toEqual([255, 206, 88, 255]);
    renderedFaces.add(pixels(canvas));
  }
  expect(renderedFaces.size).toBe(SMILEYS.length);
});

function props(page: Page, onchange = vi.fn()) {
  return { page, tool: 'pen' as const, zoom: 1, ink: { color: '#293444', size: 5, opacity: 1, smoothing: .65, nib: 'round' as const },
    stylus: defaultStylus(), stylusOnly: true, readOnly: false, shape: 'rectangle' as const, filled: false,
    eraseMode: 'stroke' as const, eraseTarget: 'ink' as const, onchange, oninsert: vi.fn(), onedit: vi.fn(), onpan: vi.fn(), onzoom: vi.fn(), onselect: vi.fn() };
}

it('settles glitter to export pixels and stops scheduling animation after idle or hiding', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  const view = render(NotebookCanvas, { ...props(page, onchange), ink: { ...props(page).ink, nib: 'glitter' } });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame();
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  const timer = vi.spyOn(globalThis, 'setTimeout');
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  try {
    await fireEvent.pointerDown(canvas, { pointerId: 8, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 100, clientY: 100 }); paintFrame();
    await fireEvent.pointerMove(canvas, { pointerId: 8, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 150, clientY: 100 }); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(true);
    await fireEvent.pointerUp(canvas, { pointerId: 8, pointerType: 'pen', buttons: 0, pressure: 0 });
    const saved = onchange.mock.calls[0][0] as Page;
    await view.rerender({ page: saved }); paintFrame();
    const exported = document.createElement('canvas'); await renderPage(exported, saved, 1);
    await new Promise(resolve => setTimeout(resolve, 170)); paintFrame();
    now.mockReturnValue(4500); timer.mockClear();
    // Flush the pending animation timer, then its requested paint.
    await new Promise(resolve => setTimeout(resolve, 140)); paintFrame();
    expect(pixels(canvas)).toBe(pixels(exported));
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(false);
    await fireEvent.pointerDown(canvas, { pointerId: 9, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 200, clientY: 100 }); paintFrame();
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange')); timer.mockClear(); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(false);
  } finally {
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    now.mockRestore(); timer.mockRestore();
  }
});

it('replays visible saved glitter after scrolling, then sleeps and stops offscreen', async () => {
  const page = createPage('blank');
  page.strokes = [{ id: 'saved-glitter', tool: 'highlighter', nib: 'round', glitter: true, opacity: .3,
    color: '#9959f5', size: 24, pressure: false, points: [[100, 100, .5], [250, 100, .5]] }];
  const root = document.createElement('div'); root.className = 'canvas-viewport'; document.body.append(root);
  root.getBoundingClientRect = () => ({ left: 0, top: 0, right: 820, bottom: 700, width: 820, height: 700 } as DOMRect);
  const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
  const timer = vi.spyOn(globalThis, 'setTimeout');
  try {
    render(NotebookCanvas, { target: root, props: props(page) });
    const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 820, bottom: 1160, width: 820, height: 1160 } as DOMRect);
    await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame();
    const exported = document.createElement('canvas'); await renderPage(exported, page, 1);
    await new Promise(resolve => setTimeout(resolve, 180)); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(true);
    now.mockReturnValue(4500); timer.mockClear();
    await new Promise(resolve => setTimeout(resolve, 140)); paintFrame();
    expect(pixels(canvas)).toBe(pixels(exported));
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(false);
    root.dispatchEvent(new Event('scroll')); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 180)); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(true);
    visibility([{ isIntersecting: false } as IntersectionObserverEntry], {} as IntersectionObserver);
    timer.mockClear(); paintFrame();
    expect(pixels(canvas)).toBe(pixels(exported));
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(false);
    visibility([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    await new Promise(resolve => setTimeout(resolve, 180)); paintFrame();
    expect(timer.mock.calls.some(call => call[1] === 125)).toBe(true);
  } finally { cleanup(); root.remove(); now.mockRestore(); timer.mockRestore(); }
});

it('previews the eraser on hover and contact and keeps erased shape pixels gone after reloading', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  page.strokes = [{ id: 'shape', tool: 'rectangle', color: '#2586ed', size: 4, pressure: false, points: [[100, 100, .5], [200, 200, .5]] }];
  const blank = document.createElement('canvas');
  await renderPage(blank, { ...page, strokes: [] }, 1);
  const blankPixels = pixels(blank);
  const view = render(NotebookCanvas, { ...props(page, onchange), tool: 'eraser' });
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame();
  const originalPixels = pixels(canvas);
  expect(originalPixels).not.toBe(blankPixels);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerMove(canvas, { pointerId: 4, pointerType: 'pen', buttons: 0, pressure: 0, clientX: 50, clientY: 50 });
  paintFrame();
  expect(pixels(canvas)).not.toBe(originalPixels);
  expect(onchange).not.toHaveBeenCalled();
  await fireEvent.pointerLeave(canvas, { pointerId: 4, pointerType: 'pen' });
  paintFrame();
  expect(pixels(canvas)).toBe(originalPixels);
  await fireEvent.pointerDown(canvas, { pointerId: 4, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 150, clientY: 100 });
  await waitFor(() => {
    paintFrame();
    const context = surface(canvas).getContext('2d');
    const shapeEdge = [...context.getImageData(180, 100, 1, 1).data];
    expect(shapeEdge).toEqual([...surface(blank).getContext('2d').getImageData(180, 100, 1, 1).data]);
    expect(pixels(canvas)).not.toBe(blankPixels);
  });
  await fireEvent.pointerUp(canvas, { pointerId: 4, pointerType: 'pen', buttons: 0, pressure: 0, clientX: 150, clientY: 100 });
  await fireEvent.pointerLeave(canvas, { pointerId: 4, pointerType: 'pen' });
  const saved = onchange.mock.calls[0][0] as Page;
  expect(saved.strokes).toHaveLength(0);
  await view.rerender({ page: saved });
  await waitFor(() => { paintFrame(); expect(pixels(canvas)).toBe(blankPixels); });
  cleanup(); render(NotebookCanvas, { ...props(saved), tool: 'eraser' });
  const reloaded = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(reloaded)).toBe(true)); paintFrame();
  expect(pixels(reloaded)).toBe(blankPixels);
});

it('keeps exactly the same stroke pixels after pen lift and after a full page reload', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  const view = render(NotebookCanvas, props(page, onchange));
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame();
  const blank = pixels(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerId: 1, pointerType: 'pen', buttons: 1, pressure: .3, clientX: 100, clientY: 100 }); paintFrame();
  for (let i = 1; i <= 20; i++) {
    await fireEvent.pointerMove(canvas, { pointerId: 1, pointerType: 'pen', buttons: 1, pressure: .3 + i * .02, clientX: 100 + i * 5, clientY: 100 + Math.sin(i / 3) * 20 }); paintFrame();
  }
  const before = pixels(canvas);
  expect(before).not.toBe(blank);
  await fireEvent.pointerUp(canvas, { pointerId: 1, pointerType: 'pen', pressure: 0, buttons: 0 });
  const saved = onchange.mock.calls[0][0] as Page;
  await view.rerender({ page: saved }); paintFrame();
  expect(pixels(canvas)).toBe(before);
  cleanup(); render(NotebookCanvas, props(saved));
  const reloaded = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(reloaded)).toBe(true)); paintFrame();
  expect(pixels(reloaded)).toBe(before);
});

it('copies a small ink region during writing instead of the full display buffer', async () => {
  render(NotebookCanvas, props(createPage('blank')));
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame(); copiedPixels = 0;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerId: 2, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 200, clientY: 200 }); paintFrame();
  await fireEvent.pointerMove(canvas, { pointerId: 2, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 215, clientY: 210 }); paintFrame();
  expect(copiedPixels).toBeGreaterThan(0);
  expect(copiedPixels).toBeLessThan(canvas.width * canvas.height / 10);
});

it.each(['line', 'dot', 'legacy dot'])('hands a native %s to the page exactly once and keeps its pixels after reload', async (kind) => {
  const configure = vi.fn(), acknowledge = vi.fn();
  window.NotetakerInk = { configure, acknowledge, finish: vi.fn() };
  preferences.nativeInk = true;
  try {
    const page = createPage('blank'), onchange = vi.fn();
    const view = render(NotebookCanvas, props(page, onchange));
    const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, right: 820, bottom: 1160, width: 820, height: 1160 } as DOMRect);
    await waitFor(() => { paintFrame(); expect(configure).toHaveBeenCalled(); });
    const surface = configure.mock.calls.map(([json]) => JSON.parse(json).surfaces[0]).find(Boolean);
    expect(surface).toBeDefined();
    const blank = pixels(canvas);
    const stroke = { id: 'native-token', tool: 'pen', color: '#2586ed', size: kind === 'line' ? 5 : 1, pressure: true, opacity: 1,
      points: kind !== 'line' ? [[100, 100, .05]] : [[100, 100, .5], [200, 100, .5]] };
    const outlines = kind !== 'line'
      ? [Array.from({ length: 32 }, (_, i) => [100 + (kind === 'dot' ? 1 : .275) * Math.cos(i * Math.PI / 16), 100 + (kind === 'dot' ? 1 : .375) * Math.sin(i * Math.PI / 16)])]
      : [[[100, 95], [200, 95], [200, 105], [100, 105]]];
    window.dispatchEvent(new CustomEvent('notetaker-native-ink-finished', { detail: {
      surfaceId: surface.id, pageId: page.id, token: stroke.id, stroke,
      outlines,
    } }));
    await waitFor(() => expect(onchange).toHaveBeenCalledTimes(1));
    const saved = onchange.mock.calls[0][0] as Page;
    expect(saved.strokes[0].inkGeometry).toBeDefined();
    await view.rerender({ page: saved });
    await waitFor(() => expect(acknowledge).toHaveBeenCalledWith(stroke.id));
    paintFrame(); const before = pixels(canvas);
    expect(before).not.toBe(blank);
    cleanup(); render(NotebookCanvas, props(saved));
    const reloaded = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
    await waitFor(() => { paintFrame(); expect(pixels(reloaded)).toBe(before); });
  } finally { cleanup(); preferences.nativeInk = false; delete window.NotetakerInk; }
});

it('keeps study tape above new ink when a stroke is saved and the page is reloaded', async () => {
  const page = createPage('blank'), onchange = vi.fn();
  page.objects = [{ id: 'tape', kind: 'tape', x: 100, y: 100, width: 100, height: 50, color: '#ffca45', revealed: false }];
  const view = render(NotebookCanvas, props(page, onchange));
  const canvas = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(canvas)).toBe(true)); paintFrame();
  const covered = pixels(canvas);
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerId: 3, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 120, clientY: 120 }); paintFrame();
  await fireEvent.pointerMove(canvas, { pointerId: 3, pointerType: 'pen', buttons: 1, pressure: .5, clientX: 180, clientY: 130 }); paintFrame();
  expect(pixels(canvas)).not.toBe(covered);
  await fireEvent.pointerUp(canvas, { pointerId: 3, pointerType: 'pen', buttons: 0, pressure: 0 });
  const saved = onchange.mock.calls[0][0] as Page;
  await view.rerender({ page: saved });
  await waitFor(() => { paintFrame(); expect(pixels(canvas)).toBe(covered); });
  cleanup(); render(NotebookCanvas, props(saved));
  const reloaded = screen.getByTestId('ink-canvas') as HTMLCanvasElement;
  await waitFor(() => expect(surfaces.has(reloaded)).toBe(true)); paintFrame();
  expect(pixels(reloaded)).toBe(covered);
});
