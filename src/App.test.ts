// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import App from './App.svelte';
import { loadLibrary } from './lib/storage';

beforeAll(() => {
  // A DOM-level behaviour check, not a visual or physical stylus test.
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  const context = Object.fromEntries(['scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'arc', 'ellipse', 'rect', 'strokeRect', 'setLineDash', 'fillText'].map(name => [name, vi.fn()]));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});

it('creates a notebook, adds a page and text, undoes/redoes, and persists across remount', async () => {
  render(App);
  await screen.findByRole('heading', { name: 'All notes' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('Something worth remembering'), { target: { value: 'Tablet smoke test' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByRole('button', { name: 'Tablet smoke test' });
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(false);
  await fireEvent.click(screen.getByRole('button', { name: 'Text' }));
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 820, bottom: 1160, width: 820, height: 1160, toJSON: () => ({}) });
  await fireEvent.pointerDown(canvas, { clientX: 70, clientY: 90, pointerType: 'mouse', pointerId: 1, button: 0 });
  await screen.findByRole('dialog', { name: 'A thought in words' });
  await fireEvent.input(screen.getByPlaceholderText("Write what's on your mind…"), { target: { value: 'An idea worth keeping' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
  const undo = screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement;
  expect(undo.disabled).toBe(false);
  await fireEvent.click(undo); expect(undo.disabled).toBe(true);
  await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  expect(undo.disabled).toBe(false);
  await waitFor(async () => {
    const saved = await loadLibrary();
    const notebook = saved?.notebooks.find(n => n.title === 'Tablet smoke test');
    expect(notebook?.pages).toHaveLength(2);
    expect(notebook?.pages[1].texts[0].text).toBe('An idea worth keeping');
  });
  cleanup(); render(App);
  await screen.findByRole('heading', { name: 'All notes' });
  await fireEvent.click(screen.getByRole('button', { name: 'Open Tablet smoke test' }));
  await screen.findByRole('button', { name: 'Tablet smoke test' });
  expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(false);
  expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
});
