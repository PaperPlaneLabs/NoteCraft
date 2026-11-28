// @vitest-environment happy-dom
import 'fake-indexeddb/auto';
import { Path2D } from '@napi-rs/canvas';
import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import App from './App.svelte';
import { loadLibrary } from './lib/storage';
import { pageDimensions } from './lib/templates';
import { preferences } from './lib/preferences.svelte';

beforeAll(() => {
  // A DOM-level behaviour check, not a visual or physical stylus test.
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue([]) }, configurable: true });
  Object.defineProperty(globalThis, 'Path2D', { value: Path2D, configurable: true });
  const context = { ...Object.fromEntries(['clip', 'translate', 'scale', 'setTransform', 'clearRect', 'fillRect', 'drawImage', 'save', 'restore', 'beginPath', 'moveTo', 'lineTo', 'quadraticCurveTo', 'closePath', 'fill', 'stroke', 'arc', 'ellipse', 'rect', 'strokeRect', 'setLineDash', 'fillText'].map(name => [name, vi.fn()])), measureText: (s: string) => ({ width: s.length * 10 }) };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => context as unknown as CanvasRenderingContext2D);
  HTMLCanvasElement.prototype.setPointerCapture = vi.fn();
});
afterEach(cleanup);

it('keeps the screen awake only while active and remembers the setting', async () => {
  const wakeLockProperty = Object.getOwnPropertyDescriptor(navigator, 'wakeLock');
  const release = vi.fn().mockResolvedValue(undefined);
  const request = vi.fn().mockResolvedValue({ released: false, release });
  const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
  try {
    render(App);
    await screen.findByRole('heading', { name: 'All notebooks' });
    await fireEvent.click(screen.getByRole('button', { name: 'Settings & backup' }));
    const toggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Keep screen on' });
    expect(toggle.checked).toBe(false);
    await fireEvent.click(toggle);
    expect(request).toHaveBeenCalledWith('screen');
    expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).keepScreenOn).toBe(true);

    focus.mockReturnValue(false);
    await fireEvent(window, new Event('blur'));
    expect(release).toHaveBeenCalledTimes(1);
    focus.mockReturnValue(true);
    await fireEvent(window, new Event('focus'));
    expect(request).toHaveBeenCalledTimes(2);

    cleanup();
    preferences.keepScreenOn = false;
    render(App);
    await screen.findByRole('heading', { name: 'All notebooks' });
    await fireEvent.click(screen.getByRole('button', { name: 'Settings & backup' }));
    const savedToggle = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Keep screen on' });
    expect(savedToggle.checked).toBe(true);
    expect(request).toHaveBeenCalledTimes(3);
    await fireEvent.click(savedToggle);
    expect(release).toHaveBeenCalledTimes(3);
  } finally {
    cleanup();
    focus.mockRestore();
    hidden.mockRestore();
    if (wakeLockProperty) Object.defineProperty(navigator, 'wakeLock', wakeLockProperty);
    else Reflect.deleteProperty(navigator, 'wakeLock');
  }
});

it('toggles glitter beside the palette independently for Pen and Brush without changing colour', async () => {
  preferences.inks.pen.glitter = false; preferences.inks.brush.glitter = false;
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Glitter toggle' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  const color = preferences.inks.pen.color, nib = preferences.inks.pen.nib;
  await fireEvent.click(screen.getByRole('button', { name: 'Glitter' }));
  expect(preferences.inks.pen.glitter).toBe(true);
  expect(preferences.inks.pen.color).toBe(color); expect(preferences.inks.pen.nib).toBe(nib);
  await fireEvent.click(screen.getByRole('button', { name: 'Brush' }));
  expect(screen.getByRole('button', { name: 'Glitter' }).getAttribute('aria-pressed')).toBe('false');
  await fireEvent.click(screen.getByRole('button', { name: 'Pen' }));
  expect(screen.getByRole('button', { name: 'Glitter' }).getAttribute('aria-pressed')).toBe('true');
  await fireEvent.click(screen.getByRole('button', { name: 'Glitter' }));
  expect(preferences.inks.pen.glitter).toBe(false);
  await fireEvent.click(screen.getByRole('button', { name: 'Highlight' }));
  const opacity = preferences.inks.highlighter.opacity;
  await fireEvent.click(screen.getByRole('button', { name: 'Glitter' }));
  expect(preferences.inks.highlighter.glitter).toBe(true);
  expect(preferences.inks.highlighter.opacity).toBe(opacity);
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 91, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 91 });
  await waitFor(async () => expect((await loadLibrary())?.notebooks.find(n => n.title === 'Glitter toggle')?.pages[0].strokes[0]).toMatchObject({ tool: 'highlighter', glitter: true, opacity }));
  await fireEvent.click(screen.getByRole('button', { name: 'Glitter' }));
});

it('selects the colour-change target and saves a recolour sweep with undo and redo', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Recolour notes' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 51, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 51 });
  const saved = async () => (await loadLibrary())?.notebooks.find(n => n.title === 'Recolour notes')?.pages[0];
  await waitFor(async () => expect((await saved())?.strokes).toHaveLength(1));
  const original = (await saved())!.strokes[0];
  await fireEvent.click(screen.getByRole('button', { name: 'Change colour' }));
  await fireEvent.change(screen.getByRole('combobox', { name: 'Colour change target' }), { target: { value: 'pen' } });
  await fireEvent.input(screen.getByLabelText('Custom ink color'), { target: { value: '#fa535d' } });
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 52, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 52 });
  await waitFor(async () => expect((await saved())?.strokes).toEqual([{ ...original, color: '#fa535d' }]));
  await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(async () => expect((await saved())?.strokes).toEqual([original]));
  await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  await waitFor(async () => expect((await saved())?.strokes[0].color).toBe('#fa535d'));
});

it('previews stylus alignment without changing notes, saves across reload, and can restore zero', async () => {
  preferences.stylus.offsetX = 0; preferences.stylus.offsetY = 0;
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  const libraryBefore = await loadLibrary();
  await fireEvent.click(screen.getByRole('button', { name: 'Settings & backup' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Test & adjust stylus' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move ink up 1 pixel' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move ink up 1 pixel' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move ink right 1 pixel' }));
  expect(preferences.stylus.offsetY).toBe(0);
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylus.offsetY).toBe(0);
  const pad = screen.getByTestId('ink-canvas');
  pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 580 } as DOMRect);
  await fireEvent.pointerDown(pad, { pointerType: 'pen', pointerId: 1, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(pad, { pointerType: 'pen', pointerId: 1 });
  expect((screen.getByRole('button', { name: 'Clear pad' }) as HTMLButtonElement).disabled).toBe(false);
  await fireEvent.click(screen.getByRole('button', { name: 'No offset' }));
  expect(screen.getByRole('button', { name: 'No offset' }).getAttribute('aria-pressed')).toBe('true');
  await fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(preferences.stylus.offsetY).toBe(0);
  expect(await loadLibrary()).toEqual(libraryBefore);
  await fireEvent.click(screen.getByRole('button', { name: 'Test & adjust stylus' }));
  expect((screen.getByRole('spinbutton', { name: 'Vertical offset (pixels)' }) as HTMLInputElement).value).toBe('0');
  expect((screen.getByRole('button', { name: 'Clear pad' }) as HTMLButtonElement).disabled).toBe(true);
  await fireEvent.change(screen.getByRole('spinbutton', { name: 'Horizontal offset (pixels)' }), { target: { value: '1.5' } });
  await fireEvent.change(screen.getByRole('spinbutton', { name: 'Vertical offset (pixels)' }), { target: { value: '-2' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Save offset' }));
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylus).toMatchObject({ offsetX: 1.5, offsetY: -2 });
  cleanup(); preferences.stylus.offsetX = 0; preferences.stylus.offsetY = 0;
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  expect(preferences.stylus).toMatchObject({ offsetX: 1.5, offsetY: -2 });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Aligned notes' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 2, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 2 });
  await waitFor(async () => expect((await loadLibrary())?.notebooks.find(n => n.title === 'Aligned notes')?.pages[0].strokes[0].points).toEqual([[101.5, 98, .5]]));
  await fireEvent.click(screen.getByRole('button', { name: 'Tool settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Stylus' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Test & adjust stylus' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Reset to zero' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Save offset' }));
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylus).toMatchObject({ offsetX: 0, offsetY: 0 });
  expect((await loadLibrary())?.notebooks.find(n => n.title === 'Aligned notes')?.pages[0].strokes[0].points).toEqual([[101.5, 98, .5]]);
});

it('saves completed strokes while the next stroke is still being drawn', async () => {
    render(App); await screen.findByRole('heading', { name: 'All notebooks' });
    await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
    await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Uninterrupted writing' } });
    await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
    const canvas = screen.getByTestId('ink-canvas');
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
    await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 77, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
    await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 77, buttons: 1, pressure: .7, clientX: 150, clientY: 160 });
    await fireEvent.pointerUp(canvas, { pointerType: 'pen', pointerId: 77 });
    await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 78, buttons: 1, pressure: .5, clientX: 200, clientY: 200 });
    await waitFor(async () => {
      const page = (await loadLibrary())?.notebooks.find(n => n.title === 'Uninterrupted writing')?.pages[0];
      expect(page?.strokes[0].points).toEqual([[100, 100, .5], [150, 160, .7]]);
      expect(page?.strokes).toHaveLength(1);
    });
    await fireEvent.pointerCancel(canvas, { pointerType: 'pen', pointerId: 78 });
});

it('persists stylus controls, toggles pen/eraser from the hardware event and respects shortcut Off', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Stylus controls' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByTestId('ink-canvas');
  await fireEvent.click(screen.getByRole('button', { name: 'Tool settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Stylus' }));
  await fireEvent.input(screen.getByRole('slider', { name: 'Stylus stabilization' }), { target: { value: '.3' } });
  await fireEvent.input(screen.getByRole('slider', { name: 'Stylus pressure response' }), { target: { value: '1.4' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylus).toMatchObject({ stabilization: .3, pressureResponse: 1.4 });
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'pen', pointerId: 13, buttons: 1, pressure: .5, clientX: 100, clientY: 100 });
  await fireEvent.pointerMove(canvas, { pointerType: 'pen', pointerId: 13, buttons: 1, pressure: .6, clientX: 150, clientY: 150 });
  await fireEvent(window, new Event('notetaker-stylus-shortcut'));
  expect(screen.getByRole('button', { name: 'Eraser' }).getAttribute('aria-pressed')).toBe('true');
  await waitFor(async () => expect((await loadLibrary())?.notebooks.find(n => n.title === 'Stylus controls')?.pages[0].strokes).toHaveLength(1));
  await new Promise(resolve => setTimeout(resolve, 260));
  await fireEvent(window, new Event('notetaker-stylus-shortcut'));
  expect(screen.getByRole('button', { name: 'Pen' }).getAttribute('aria-pressed')).toBe('true');
  await fireEvent.click(screen.getByRole('button', { name: 'Tool settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Stylus' }));
  const shortcutSelect = screen.getByRole('combobox', { name: 'Stylus shortcut' }) as HTMLSelectElement;
  await fireEvent.change(shortcutSelect, { target: { value: 'none' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylus.shortcut).toBe('none'));
  await fireEvent(window, new Event('notetaker-stylus-shortcut'));
  expect(screen.getByRole('button', { name: 'Pen' }).getAttribute('aria-pressed')).toBe('true');
  cleanup(); render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'Open Stylus controls' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Tool settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Stylus' }));
  expect((screen.getByRole('slider', { name: 'Stylus stabilization' }) as HTMLInputElement).value).toBe('0.3');
  expect((screen.getByRole('combobox', { name: 'Stylus shortcut' }) as HTMLSelectElement).value).toBe('none');
  await fireEvent.change(screen.getByRole('combobox', { name: 'Stylus shortcut' }), { target: { value: 'eraser' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
});

it('scrolls through stacked pages, commits an in-progress stroke to its own page, and keeps undo per page', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Vertical pages' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByTestId('ink-canvas');
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  const viewport = document.querySelector('.canvas-viewport') as HTMLDivElement;
  Object.defineProperty(viewport, 'clientHeight', { value: 600, configurable: true });
  viewport.getBoundingClientRect = () => ({ top: 100, bottom: 700, left: 0, width: 868, height: 600 } as DOMRect);
  viewport.scrollTo = (options?: ScrollToOptions | number, y?: number) => {
    viewport.scrollTop = typeof options === 'number' ? y || 0 : options?.top || 0;
    viewport.scrollLeft = typeof options === 'number' ? options : options?.left || 0;
  };
  screen.getAllByTestId('notebook-page').forEach((section, index) => {
    section.getBoundingClientRect = () => ({ top: 124 + index * 1212 - viewport.scrollTop, bottom: 1312 + index * 1212 - viewport.scrollTop } as DOMRect);
  });
  viewport.scrollTop = 0; await fireEvent.scroll(viewport);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*1\s*\/\s*3/));
  const first = screen.getAllByTestId('notebook-page')[0];
  const canvas = first.querySelector('canvas')!;
  canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 820, height: 1160 } as DOMRect);
  await fireEvent.pointerDown(canvas, { pointerType: 'mouse', pointerId: 7, button: 0, buttons: 1, clientX: 70, clientY: 90 });
  viewport.scrollTop = 2424; await fireEvent.scroll(viewport);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*3\s*\/\s*3/));
  expect(canvas.isConnected).toBe(true);
  await fireEvent.pointerMove(canvas, { pointerType: 'mouse', pointerId: 7, buttons: 1, clientX: 90, clientY: 110 });
  await fireEvent.pointerUp(canvas, { pointerType: 'mouse', pointerId: 7 });
  const savedNote = async () => (await loadLibrary())?.notebooks.find(n => n.title === 'Vertical pages');
  await waitFor(async () => {
    const note = (await savedNote())!;
    expect(note.pages[0].strokes).toHaveLength(1);
    expect(note.pages[2].strokes).toHaveLength(0);
  });
  await waitFor(() => expect(first.querySelector('canvas')).toBeNull());
  expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
  await fireEvent.click(screen.getByRole('button', { name: 'Show pages' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Go to page 1' }));
  expect(viewport.scrollTop).toBe(0);
  expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(false);
  await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(async () => expect((await savedNote())?.pages[0].strokes).toHaveLength(0));
  viewport.scrollTop = 900; await fireEvent.scroll(viewport);
  await waitFor(() => expect(screen.getAllByTestId('notebook-page')[1].querySelector('canvas')).toBeTruthy());
  const secondCanvas = screen.getAllByTestId('notebook-page')[1].querySelector('canvas')!;
  secondCanvas.getBoundingClientRect = canvas.getBoundingClientRect;
  await fireEvent.pointerDown(secondCanvas, { pointerType: 'mouse', pointerId: 8, button: 0, buttons: 1, clientX: 150, clientY: 200 });
  await fireEvent.pointerUp(secondCanvas, { pointerType: 'mouse', pointerId: 8 });
  await waitFor(async () => expect((await savedNote())?.pages[1].strokes).toHaveLength(1));
  expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*2\s*\/\s*3/);
  await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(async () => expect((await savedNote())?.pages[1].strokes).toHaveLength(0));
});

it('groups existing and new pages in the sidebar and saves section changes without losing pages', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Sectioned notebook' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  const pageCounter = screen.getByRole('button', { name: 'Show pages' });
  const canvasPages = () => screen.getAllByTestId('notebook-page').map(element => element.dataset.pageId);
  const savedNote = async () => (await loadLibrary())?.notebooks.find(n => n.title === 'Sectioned notebook');
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  await fireEvent.click(pageCounter);
  expect(pageCounter.textContent).not.toContain('Unsectioned');
  const [first, second] = canvasPages();

  async function createSection(name: string, startAtCurrentPage = false) {
    await fireEvent.click(screen.getByRole('button', { name: 'Add section' }));
    const dialog = screen.getByRole('dialog', { name: 'New section' });
    await fireEvent.input(within(dialog).getByLabelText('Section name'), { target: { value: name } });
    if (startAtCurrentPage) await fireEvent.click(within(dialog).getByRole('checkbox', { name: /Start section at page/ }));
    await fireEvent.click(within(dialog).getByRole('button', { name: 'Create section' }));
  }

  await createSection('Lectures', true);
  expect(pageCounter.textContent).toContain('Lectures');
  await fireEvent.click(screen.getByRole('button', { name: 'Lectures 1 page' }));
  expect(screen.queryByRole('button', { name: 'Go to page 2' })).toBeNull();
  expect(canvasPages()).toEqual([first, second]);
  await fireEvent.click(screen.getByRole('button', { name: 'Lectures 1 page' }));
  await createSection('Practice');
  expect(pageCounter.textContent).toContain('Lectures');
  await fireEvent.click(screen.getByRole('button', { name: 'Add page to Practice' }));
  const third = canvasPages()[2];
  expect(pageCounter.textContent).toContain('Practice');

  await fireEvent.click(screen.getByRole('button', { name: 'Select pages' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Select page 1' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move (1)' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move 1 page' }));
  await waitFor(() => expect(canvasPages()).toEqual([second, first, third]));
  expect(pageCounter.textContent).toContain('Practice');

  await fireEvent.click(await screen.findByRole('button', { name: 'Options for Practice' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Move up' }));
  await waitFor(() => {
    expect(canvasPages()).toEqual([third, second, first]);
    expect(pageCounter.textContent).toMatch(/Page\s*1\s*\/\s*3\s*Practice/);
  });
  await waitFor(async () => expect((await savedNote())?.sections).toMatchObject([
    { name: 'Practice', pageCount: 1 }, { name: 'Lectures', pageCount: 2 },
  ]));

  cleanup(); render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'Open Sectioned notebook' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Show pages' }));
  expect(screen.getByRole('button', { name: 'Practice 1 page' })).toBeTruthy();
  await fireEvent.click(screen.getByRole('button', { name: 'Options for Practice' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Remove section and keep pages' }));
  expect(canvasPages()).toEqual([third, second, first]);
  expect(screen.getByRole('button', { name: 'Unsectioned 1 page' })).toBeTruthy();
  await waitFor(async () => {
    const notebook = await savedNote();
    expect(notebook?.sections).toMatchObject([{ name: 'Lectures', pageCount: 2 }]);
    expect(notebook?.pages.map(p => p.id)).toEqual([third, second, first]);
  });
});

it('previews templates without saving, applies to all pages, undoes independently, and inherits new paper', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Template integration' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByTestId('ink-canvas');
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Text' }));
  const canvas = screen.getByTestId('ink-canvas');
  canvas.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 820, bottom: 1160, width: 820, height: 1160, toJSON: () => ({}) });
  await fireEvent.pointerDown(canvas, { clientX: 70, clientY: 90, pointerType: 'mouse', pointerId: 4, button: 0 });
  await fireEvent.input(screen.getByPlaceholderText("Write what's on your mind…"), { target: { value: 'Keep this annotation' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Add to page' }));
  const savedNote = async () => (await loadLibrary())?.notebooks.find(n => n.title === 'Template integration');
  await waitFor(async () => expect((await savedNote())?.pages[1].texts).toHaveLength(1));
  const before = (await savedNote())!;
  await fireEvent.click(screen.getByRole('button', { name: 'Notebook options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Page template' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Black paper' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Template Cornell A' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
  expect(await savedNote()).toEqual(before);
  await fireEvent.click(screen.getByRole('button', { name: 'Notebook options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Page template' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Black paper' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Template Cornell A' }));
  await fireEvent.change(screen.getByRole('combobox', { name: 'Page size' }), { target: { value: 'a5' } });
  await fireEvent.input(screen.getByRole('slider', { name: 'Template density' }), { target: { value: '7' } });
  await fireEvent.input(screen.getByRole('slider', { name: 'Template line width' }), { target: { value: '8' } });
  await fireEvent.change(screen.getByRole('combobox', { name: 'Apply template to' }), { target: { value: 'all' } });
  expect((screen.getByRole('combobox', { name: 'Apply template to' }) as HTMLSelectElement).value).toBe('all');
  await fireEvent.click(screen.getByRole('button', { name: 'Apply template' }));
  expect(screen.getByRole('status').textContent).toContain('Template applied to all 2 pages');
  await waitFor(async () => {
    const note = (await savedNote())!;
    for (const p of note.pages) expect(p).toMatchObject({ paper: 'cornell-a', color: '#000000', format: 'a5', density: 7, lineWidth: 8 });
    expect(note.pages[1].texts[0].text).toBe('Keep this annotation');
    expect(pageDimensions(note.pages[1])).toEqual({ width: 580, height: 820 });
  });
  await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(async () => expect((await savedNote())?.pages[1]).toEqual(before.pages[1]));
  expect((await savedNote())?.pages[0].paper).toBe('cornell-a');
  await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: '80%' }));
  expect((document.querySelector('.notebook-page[data-active="true"]') as HTMLElement).style.width).toBe('464px');
  await waitFor(async () => {
    const note = (await savedNote())!;
    expect(note.pages).toHaveLength(3); expect(note.pages[2]).toMatchObject({ paper: 'cornell-a', color: '#000000', format: 'a5', density: 7, lineWidth: 8, texts: [] });
  });
  cleanup(); render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'Open Template integration' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Notebook options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Page template' }));
  expect((screen.getByRole('button', { name: 'Black paper' })).getAttribute('aria-pressed')).toBe('true');
  expect((screen.getByRole('combobox', { name: 'Page size' }) as HTMLSelectElement).value).toBe('a5');
});

it('creates a notebook, adds a page and text, undoes/redoes, and persists across remount', async () => {
  render(App);
  await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Tablet smoke test' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByTestId('ink-canvas');
  await fireEvent.click(screen.getByRole('button', { name: 'Add page' }));
  expect(screen.getAllByTestId('notebook-page')).toHaveLength(2);
  expect(screen.getByRole('button', { name: 'Show pages' }).textContent).toMatch(/Page\s*2\s*\/\s*2/);
  expect(screen.queryByRole('button', { name: 'Previous page' })).toBeNull();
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
  await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'Open Tablet smoke test' }));
  await screen.findByRole('button', { name: 'Show pages' });
  expect(screen.getAllByTestId('notebook-page')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Next page' })).toBeNull();
  expect((screen.getByRole('button', { name: 'Undo' }) as HTMLButtonElement).disabled).toBe(true);
});

it('places a toolbar smiley with a tap and saves it through undo and redo', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Smiley placement' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  const brush = screen.getByRole('button', { name: 'Brush' });
  await fireEvent.click(brush);
  await fireEvent.click(screen.getByRole('button', { name: 'Tool settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Stylus' }));
  const inputMode = screen.getByRole<HTMLInputElement>('checkbox', { name: 'Stylus writes; fingers pan' });
  expect(inputMode.checked).toBe(true);
  await fireEvent.click(inputMode);
  await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Insert smileys' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Winking' }));
  await screen.findByText('Tap the page to place the smiley');

  const canvas = screen.getByTestId('ink-canvas');
  const page = await waitFor(async () => {
    const saved = (await loadLibrary())?.notebooks.find(n => n.title === 'Smiley placement');
    expect(saved).toBeDefined();
    return saved!.pages[0];
  });
  const size = pageDimensions(page);
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, size.width, size.height);
  const tap = { pointerType: 'touch', pointerId: 1, button: 0, clientX: 100, clientY: 120 };
  await fireEvent.pointerDown(canvas, tap);
  await fireEvent.pointerMove(canvas, { ...tap, clientX: 150 });
  await fireEvent.pointerUp(canvas, { ...tap, clientX: 150 });
  expect(screen.getByText('Tap the page to place the smiley')).toBeTruthy();
  await fireEvent.pointerDown(canvas, tap);
  await fireEvent.pointerUp(canvas, tap);
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).stylusOnly).toBe(false);
  expect(brush.getAttribute('aria-pressed')).toBe('true');
  expect(screen.queryByText('Tap the page to place the smiley')).toBeNull();

  const savedObjects = async () => (await loadLibrary())?.notebooks.find(n => n.title === 'Smiley placement')?.pages[0].objects || [];
  const object = { kind: 'sticker', sticker: 'smiley-winking', x: 68, y: 88, width: 64, height: 64 };
  await waitFor(async () => expect(await savedObjects()).toMatchObject([object]));
  await fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  await waitFor(async () => expect(await savedObjects()).toEqual([]));
  await fireEvent.click(screen.getByRole('button', { name: 'Redo' }));
  await waitFor(async () => expect(await savedObjects()).toMatchObject([object]));
});

it('saves editable sticky notes and tables, searches them, and preserves theme and zoom choices', async () => {
  render(App); await screen.findByRole('heading', { name: 'All notebooks' });
  await fireEvent.click(screen.getByRole('button', { name: 'New notebook' }));
  await fireEvent.input(screen.getByPlaceholderText('For example, Biology lectures'), { target: { value: 'Toolbar integration' } });
  await fireEvent.click(screen.getByRole('button', { name: 'Create notebook' }));
  await screen.findByTestId('ink-canvas');
  const tap = async (label: string) => {
    await fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    await fireEvent.click(screen.getByRole('button', { name: 'Insert ' + label.toLowerCase() }));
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
  expect(screen.queryByRole('button', { name: 'Switch to dark mode' })).toBeNull();
  await fireEvent.click(screen.getByRole('button', { name: 'Notebook options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Writing settings' }));
  await fireEvent.click(screen.getByRole('button', { name: 'dark' }));
  expect(document.documentElement.dataset.theme).toBe('dark');
  expect(JSON.parse(localStorage.getItem('notetaker-preferences')!).theme).toBe('dark');
  await fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: '80%' }));
  expect((screen.getByRole('button', { name: 'Zoom options' })).textContent).toContain('80%');
  expect((document.querySelector('.notebook-page[data-active="true"]') as HTMLElement).style.width).toBe('656px');
  await fireEvent.click(screen.getByRole('button', { name: 'Zoom options' }));
  await fireEvent.click(screen.getByRole('button', { name: 'Fit page to screen' }));
  expect(screen.getByRole('button', { name: 'Zoom options' }).getAttribute('aria-expanded')).toBe('false');
  expect(screen.getByRole('button', { name: 'Zoom options' }).title).toBe('Fit page');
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
