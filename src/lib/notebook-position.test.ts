// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import Editor from './Editor.svelte';
import { createNotebook, createPage, type Notebook } from './model';
import { loadNotebookPosition, saveNotebookPosition } from './notebook-position';

beforeAll(() => {
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
});
beforeEach(() => {
  localStorage.clear();
  const context = { ...Object.fromEntries(['clip', 'translate', 'scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'arc', 'ellipse', 'rect', 'strokeRect', 'setLineDash', 'fillText'].map(name => [name, vi.fn()])), measureText: () => ({ width: 10 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('canvas-viewport') ? 1000 : 0; });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) { return this.classList.contains('canvas-viewport') ? 600 : 0; });
  vi.spyOn(HTMLElement.prototype, 'scrollTo').mockImplementation(function (this: HTMLElement, options?: ScrollToOptions | number, y?: number) {
    this.scrollTop = typeof options === 'number' ? y || 0 : options?.top || 0;
    this.scrollLeft = typeof options === 'number' ? options : options?.left || 0;
  });
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const viewport = document.querySelector('.canvas-viewport') as HTMLElement;
    if (this.classList.contains('canvas-viewport')) return { left: 0, top: 100, right: 1000, bottom: 700, width: 1000, height: 600 } as DOMRect;
    const section = this.classList.contains('notebook-page') ? this : this.closest('.notebook-page');
    if (section && viewport) {
      const sections = [...document.querySelectorAll('.notebook-page')];
      const sheet = section.querySelector('.paper-sheet') as HTMLElement;
      const width = parseFloat((section as HTMLElement).style.width), height = parseFloat(sheet.style.height);
      const before = sections.slice(0, sections.indexOf(section)).reduce((sum, p) => sum + parseFloat((p.querySelector('.paper-sheet') as HTMLElement).style.height) + 52, 0);
      const left = Math.max(24, (1000 - width) / 2) - viewport.scrollLeft;
      const top = 148 + before - viewport.scrollTop - (this === section ? 24 : 0);
      return { left, top, right: left + width, bottom: top + height, width, height } as DOMRect;
    }
    return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 } as DOMRect;
  });
});
afterEach(async () => { cleanup(); await new Promise(resolve => setTimeout(resolve, 0)); vi.restoreAllMocks(); });

function open(notebook: Notebook) {
  render(Editor, { notebook, onback: vi.fn(), saveState: 'Saved on device', onmessage: vi.fn() });
  return document.querySelector('.canvas-viewport') as HTMLElement;
}

it('restores the page, vertical and horizontal location, and zoom after closing and reopening', async () => {
  const notebook = createNotebook('Resume here', '#719c89', 'blank');
  notebook.pages.push(createPage('blank'), createPage('blank'));
  const originalUpdated = notebook.updated;
  const viewport = open(notebook);
  await waitFor(() => expect(loadNotebookPosition(notebook.id)).not.toBeNull());
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: '150%' }));
  const third = document.querySelectorAll('.paper-sheet')[2];
  viewport.scrollTop += third.getBoundingClientRect().top - viewport.getBoundingClientRect().top + 400;
  viewport.scrollLeft = 210;
  const top = viewport.scrollTop;
  await fireEvent.scroll(viewport);
  // App backgrounding must flush even before the scroll debounce finishes.
  await fireEvent(window, new Event('pagehide'));
  expect(loadNotebookPosition(notebook.id)).toMatchObject({ pageId: notebook.pages[2].id, zoomMode: 'custom', zoom: 1.5 });
  cleanup();
  const restored = open(notebook);
  await waitFor(() => {
    expect(restored.scrollTop).toBeCloseTo(top);
    expect(restored.scrollLeft).toBeCloseTo(210);
    expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toContain('150%');
    expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*3\s*\/\s*3/);
  });
  expect(notebook.updated).toBe(originalUpdated);
});

it('keeps each notebook position separate and follows a saved page ID when page order changes', async () => {
  const first = createNotebook('First', '#719c89', 'blank'), second = createNotebook('Second', '#719c89', 'blank');
  first.pages.push(createPage('blank'));
  saveNotebookPosition(first.id, { pageId: first.pages[1].id, pageIndex: 1, x: 100, y: 300, zoomMode: 'custom', zoom: 1.5 });
  first.pages.unshift(createPage('blank'));
  let viewport = open(first);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*3\s*\/\s*3/));
  const third = document.querySelectorAll('.paper-sheet')[2].getBoundingClientRect();
  const clearance = parseFloat((document.querySelector('.floating-editor') as HTMLElement).style.getPropertyValue('--toolbar-clearance'));
  expect((100 + clearance - third.top) / 1.5).toBeCloseTo(300);
  cleanup(); viewport = open(second);
  await waitFor(() => expect(loadNotebookPosition(second.id)).not.toBeNull());
  expect(viewport.scrollTop).toBe(0);
  expect(screen.getByRole('button', { name: 'Zoom options' }).title).toBe('Fit width');
  expect(loadNotebookPosition(first.id)?.pageId).toBe(first.pages[2].id);
});

it('locks magnification across gestures, shortcuts and reopening while allowing panning', async () => {
  const notebook = createNotebook('Locked zoom', '#719c89', 'blank');
  const originalUpdated = notebook.updated;
  const viewport = open(notebook);
  await waitFor(() => expect(loadNotebookPosition(notebook.id)).not.toBeNull());
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: '150%' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Lock zoom' }));
  expect(screen.getByRole('button', { name: 'Unlock zoom' }).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement).disabled).toBe(true);

  const pan = vi.spyOn(viewport, 'scrollBy');
  const canvas = screen.getByTestId('ink-canvas');
  await fireEvent.pointerDown(canvas, { pointerType: 'touch', pointerId: 1, clientX: 100, clientY: 200 });
  await fireEvent.pointerDown(canvas, { pointerType: 'touch', pointerId: 2, clientX: 200, clientY: 200 });
  await fireEvent.pointerMove(canvas, { pointerType: 'touch', pointerId: 2, clientX: 240, clientY: 220 });
  expect(pan).toHaveBeenLastCalledWith(-20, -10);
  await fireEvent.pointerUp(canvas, { pointerType: 'touch', pointerId: 1 });
  await fireEvent.pointerUp(canvas, { pointerType: 'touch', pointerId: 2 });
  await fireEvent.wheel(viewport, { ctrlKey: true, deltaY: -500, clientX: 400, clientY: 300 });
  for (const key of ['+', '-', '0']) await fireEvent.keyDown(viewport, { ctrlKey: true, key });
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  expect((screen.getByRole('button', { name: 'Fit width' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('slider', { name: 'Zoom percentage' }) as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole('spinbutton', { name: 'Custom zoom percentage' }) as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: '200%' }) as HTMLButtonElement).disabled).toBe(true);
  await fireEvent(window, new Event('pagehide'));
  expect(loadNotebookPosition(notebook.id)).toMatchObject({ zoom: 1.5, zoomMode: 'custom', zoomLocked: true });
  expect((document.querySelector('.notebook-page') as HTMLElement).style.width).toBe('1230px');
  cleanup();

  open(notebook);
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await screen.findByRole('button', { name: 'Unlock zoom' });
  expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toContain('150%');
  await fireEvent.click(screen.getByRole('button', { name: 'Unlock zoom' }));
  await fireEvent.click(screen.getByRole('button', { name: '200%' }));
  expect(screen.getByRole('button', { name: 'Zoom options' }).textContent).toContain('200%');
  await fireEvent(window, new Event('pagehide'));
  expect(loadNotebookPosition(notebook.id)?.zoomLocked).toBe(false);
  expect(notebook.updated).toBe(originalUpdated);
});

it('freezes fitted zoom and keeps the lock local to its notebook', async () => {
  const first = createNotebook('Freeze fit', '#719c89', 'blank');
  open(first);
  await waitFor(() => expect(loadNotebookPosition(first.id)).not.toBeNull());
  const width = (document.querySelector('.notebook-page') as HTMLElement).style.width;
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Lock zoom' }));
  expect(screen.getByRole('button', { name: 'Zoom options' }).title).toBe('Zoom locked');
  expect((document.querySelector('.notebook-page') as HTMLElement).style.width).toBe(width);
  await fireEvent(window, new Event('pagehide'));
  expect(loadNotebookPosition(first.id)).toMatchObject({ zoomMode: 'custom', zoomLocked: true });
  cleanup();
  open(createNotebook('Separate view', '#719c89', 'blank'));
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await screen.findByRole('button', { name: 'Lock zoom' });
  expect(screen.getByRole('button', { name: 'Zoom options' }).title).toBe('Fit width');
});

it('ignores corrupt view state and safely restores the nearest remaining page after deletion', async () => {
  const notebook = createNotebook('Deleted page', '#719c89', 'blank');
  localStorage.setItem(`notetaker-position:${notebook.id}`, '{broken');
  expect(loadNotebookPosition(notebook.id)).toBeNull();
  saveNotebookPosition(notebook.id, { pageId: 'deleted', pageIndex: 9, x: 0, y: 100, zoomMode: 'custom', zoom: 1 });
  const viewport = open(notebook);
  await waitFor(() => {
    const clearance = parseFloat((document.querySelector('.floating-editor') as HTMLElement).style.getPropertyValue('--toolbar-clearance'));
    expect(viewport.getBoundingClientRect().top + clearance - document.querySelector('.paper-sheet')!.getBoundingClientRect().top).toBeCloseTo(100);
  });
  expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*1\s*\/\s*1/);
});
