// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { createNotebook, createPage } from './model';
import { exportPdf } from './files';

// Test the real PDF encoder and export geometry without needing native canvas.
vi.mock('./render', () => ({ renderPage: vi.fn().mockResolvedValue(undefined) }));
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });
it('exports mixed paper formats as real PDF pages with the correct physical sizes and orientation', async () => {
  vi.useFakeTimers();
  Object.defineProperty(document, 'fonts', { value: { ready: Promise.resolve() }, configurable: true });
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4XmP4DwQACfsD/YcUtbcAAAAASUVORK5CYII=';
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,' + png);
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  let exported: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation(blob => { exported = blob as Blob; return 'blob:export'; });
  const note = createNotebook('Mixed paper', '#2586ed', 'ruled');
  note.pages = [{ ...createPage('ruled'), format: 'a5' }, { ...createPage('music'), format: 'letter', landscape: true }];
  expect(await exportPdf(note, () => {})).toBe(true);
  const source = new TextDecoder().decode(await exported!.arrayBuffer());
  expect(source.startsWith('%PDF-')).toBe(true);
  const boxes = [...source.matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(m => [Number(m[1]), Number(m[2])]);
  expect(boxes).toHaveLength(2);
  expect(boxes[0][0]).toBeCloseTo(148 / 25.4 * 72, 3);
  expect(boxes[0][1]).toBeCloseTo(210 / 25.4 * 72, 3);
  expect(boxes[1][0]).toBeCloseTo(792, 3); expect(boxes[1][1]).toBeCloseTo(612, 3);
});
