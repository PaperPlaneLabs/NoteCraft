// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import App from './App.svelte';
import { loadLibrary } from './lib/storage';

beforeAll(() => {
  // A DOM-level behaviour check, not a visual or physical stylus test.
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  const context = { ...Object.fromEntries(['translate', 'scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'closePath', 'fill', 'stroke', 'arc', 'ellipse', 'rect', 'strokeRect', 'setLineDash', 'fillText'].map(name => [name, vi.fn()])), measureText: (s: string) => ({ width: s.length * 10 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});
afterEach(cleanup);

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

it('saves editable sticky notes and tables, searches them, and preserves theme and zoom choices', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notes' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('Something worth remembering'), { target: { value: 'Toolbar integration' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByRole('button', { name: 'Toolbar integration' });
  const tap = async (label: string) => {
    await fireEvent.click(screen.getByRole('button', { name: label }));
    const canvas = screen.getByTestId('ink-canvas');
    canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 820, bottom: 1160, width: 820, height: 1160, toJSON: () => ({}) });
    await fireEvent.pointerDown(canvas, { clientX: 70, clientY: 90, pointerType: 'mouse', pointerId: 1, button: 0 });
  };
  await tap('Sticky note');
  await fireEvent.input(screen.getByPlaceholderText("Write what's on your mind…"), { target: { value: 'Review photosynthesis' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
  await tap('Table');
  await fireEvent.input(screen.getByRole('textbox', { name: 'Row 1 column 1' }), { target: { value: 'Topic' } });
  await fireEvent.input(screen.getByRole('textbox', { name: 'Row 2 column 1' }), { target: { value: 'Photosynthesis' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
  await waitFor(async () => {
    const saved = await loadLibrary(), objects = saved?.notebooks.find(n => n.title === 'Toolbar integration')?.pages[0].objects;
    expect(objects).toHaveLength(2);
    expect(objects?.[0]).toMatchObject({ kind: 'sticky', text: 'Review photosynthesis' });
    expect(objects?.[1]).toMatchObject({ kind: 'table', cells: [['Topic', '', ''], ['Photosynthesis', '', ''], ['', '', '']] });
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Search this notebook' }));
  await fireEvent.input(screen.getByRole('textbox', { name: 'Find text on pages' }), { target: { value: 'photosynthesis' } });
  expect(screen.getByText('2 results')).toBeTruthy();
  await fireEvent.click(screen.getByRole('button', { name: 'Switch to dark mode' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).theme).toBe('dark');
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: '80%' }));
  expect((screen.getByRole('button', { name: 'Zoom options' })).textContent).toContain('80%');
  expect((document.querySelector('.paper-sheet') as HTMLElement).style.width).toBe('656px');
  await fireEvent.click(screen.getByRole('button', { name: 'Fit page to screen' }));
  expect((screen.getByRole('button', { name: 'Zoom options' })).textContent).toContain('Fit page');
  await fireEvent.click(screen.getByRole('button', { name: 'Reading mode' }));
  expect(screen.queryByRole('button', { name: 'Pen' })).toBeNull();
  const before = await loadLibrary();
  const canvas = screen.getByTestId('ink-canvas');
  await fireEvent.pointerDown(canvas, { clientX: 100, clientY: 150, pointerType: 'mouse', pointerId: 2, button: 0 });
  await fireEvent.pointerMove(canvas, { clientX: 120, clientY: 170, pointerType: 'mouse', pointerId: 2 });
  await fireEvent.pointerUp(canvas, { pointerType: 'mouse', pointerId: 2 });
  expect(await loadLibrary()).toEqual(before);
  await fireEvent.click(screen.getByRole('button', { name: 'Reading mode' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Laser pointer' }));
  await fireEvent.pointerDown(canvas, { clientX: 100, clientY: 150, pointerType: 'mouse', pointerId: 3, button: 0 });
  await fireEvent.pointerMove(canvas, { clientX: 120, clientY: 170, pointerType: 'mouse', pointerId: 3 });
  await fireEvent.pointerUp(canvas, { pointerType: 'mouse', pointerId: 3 });
  expect(await loadLibrary()).toEqual(before);
});
