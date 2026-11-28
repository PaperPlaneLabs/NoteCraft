import { isTauri, invoke } from '@tauri-apps/api/core';
import { createNotebook, createPage, uid, PAGE_WIDTH, PAGE_HEIGHT, type Notebook, type Page, type PageObject } from './model';
import { renderPage } from './render';
import { pageMillimeters } from './templates';

export async function saveFile(bytes: Uint8Array, filename: string, mime: string): Promise<boolean> {
  if (isTauri()) {
    if (/android/i.test(navigator.userAgent)) {
      await invoke('share_export', { bytes: Array.from(bytes), filename, mime });
      return true;
    }
    const { save } = await import('@tauri-apps/plugin-dialog');
    const { writeFile } = await import('@tauri-apps/plugin-fs');
    const path = await save({ defaultPath: filename, filters: [{ name: mime === 'application/pdf' ? 'PDF document' : 'NoteCraft export', extensions: [filename.split('.').pop()!] }] });
    if (!path) return false;
    await writeFile(path, bytes); return true;
  }
  const blob = new Blob([new Uint8Array(bytes).buffer], { type: mime });
  const url = URL.createObjectURL(blob), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
  return true;
}
export const safeFilename = (name: string) => name.replace(/[^a-zA-Z0-9 _-]/g, '').trim() || 'Notebook';
export async function exportPng(page: Page, title: string) {
  await document.fonts.ready;
  const canvas = document.createElement('canvas'); await renderPage(canvas, page, 1.5);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(b => b ? resolve(b) : reject(new Error('Unable to export this page.')), 'image/png'));
  return saveFile(new Uint8Array(await blob.arrayBuffer()), `${safeFilename(title)}.png`, 'image/png');
}
export async function exportPdf(notebook: Notebook, progress: (message: string) => void) {
  const { jsPDF } = await import('jspdf'); await document.fonts.ready;
  const first = pageMillimeters(notebook.pages[0]);
  const pdf = new jsPDF({ unit: 'mm', format: first, orientation: first[0] > first[1] ? 'landscape' : 'portrait', compress: true });
  for (let i = 0; i < notebook.pages.length; i++) {
    progress(`Exporting page ${i + 1} of ${notebook.pages.length}…`);
    const canvas = document.createElement('canvas'); await renderPage(canvas, notebook.pages[i], 1.5);
    const [width, height] = pageMillimeters(notebook.pages[i]);
    if (i) pdf.addPage([width, height], width > height ? 'landscape' : 'portrait');
    pdf.addImage(canvas.toDataURL('image/jpeg', .92), 'JPEG', 0, 0, width, height);
    canvas.width = 0; canvas.height = 0;
  }
  return saveFile(new Uint8Array(pdf.output('arraybuffer')), `${safeFilename(notebook.title)}.pdf`, 'application/pdf');
}
export async function imagePage(file: File): Promise<Page> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose an image smaller than 20 MB.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas'); canvas.width = PAGE_WIDTH; canvas.height = PAGE_HEIGHT;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, PAGE_WIDTH, PAGE_HEIGHT);
  const scale = Math.min(PAGE_WIDTH / bitmap.width, PAGE_HEIGHT / bitmap.height);
  const width = bitmap.width * scale, height = bitmap.height * scale;
  ctx.drawImage(bitmap, (PAGE_WIDTH - width) / 2, (PAGE_HEIGHT - height) / 2, width, height); bitmap.close();
  return { ...createPage('blank'), background: canvas.toDataURL('image/jpeg', .92) };
}
export async function imageObject(file: File): Promise<PageObject> {
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose an image smaller than 20 MB.');
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close();
  const fit = Math.min(400 / canvas.width, 500 / canvas.height);
  const width = canvas.width * fit, height = canvas.height * fit;
  return { id: uid(), kind: 'image', x: (PAGE_WIDTH - width) / 2, y: 100, width, height, source: canvas.toDataURL('image/png') };
}
async function openPdf(file: File) {
  if (file.size > 30 * 1024 * 1024) throw new Error('Choose a PDF smaller than 30 MB.');
  const pdfjs = await import('pdfjs-dist');
  const { default: workerUrl } = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
  const pdfAssets = `${import.meta.env.BASE_URL}pdfjs/`;
  const loadingTask = pdfjs.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: `${pdfAssets}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${pdfAssets}standard_fonts/`,
    wasmUrl: `${pdfAssets}wasm/`,
  });
  return loadingTask;
}
export async function templateBackground(file: File): Promise<string> {
  if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') {
    const image = await imageObject(file);
    if (image.kind !== 'image') throw new Error('Unable to read template image.');
    return image.source;
  }
  const task = await openPdf(file);
  try {
    const pdf = await task.promise, source = await pdf.getPage(1);
    const original = source.getViewport({ scale: 1 });
    const viewport = source.getViewport({ scale: Math.min(2, 1800 / Math.max(original.width, original.height)) });
    const canvas = document.createElement('canvas'); canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
    await source.render({ canvas, viewport }).promise;
    const data = canvas.toDataURL('image/png'); source.cleanup(); canvas.width = 0; return data;
  } finally { await task.destroy(); }
}
export async function importPdf(file: File, progress: (message: string) => void): Promise<Notebook> {
  const loadingTask = await openPdf(file);
  try {
    const pdf = await loadingTask.promise;
    if (pdf.numPages > 50) throw new Error('This first version supports PDFs up to 50 pages.');
    const notebook = createNotebook(file.name.replace(/\.pdf$/i, ''), '#6b8fad', 'blank'); notebook.pages = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      progress(`Importing page ${i} of ${pdf.numPages}…`);
      const source = await pdf.getPage(i); const viewport = source.getViewport({ scale: 1 });
      const fit = Math.min(PAGE_WIDTH * 1.5 / viewport.width, PAGE_HEIGHT * 1.5 / viewport.height);
      const fitted = source.getViewport({ scale: fit });
      const raw = document.createElement('canvas'); raw.width = Math.ceil(fitted.width); raw.height = Math.ceil(fitted.height);
      await source.render({ canvas: raw, viewport: fitted }).promise;
      const canvas = document.createElement('canvas'); canvas.width = PAGE_WIDTH * 1.5; canvas.height = PAGE_HEIGHT * 1.5;
      const ctx = canvas.getContext('2d')!; ctx.fillStyle = 'white'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(raw, (canvas.width - raw.width) / 2, (canvas.height - raw.height) / 2);
      const pdfText: NonNullable<Notebook['pages'][number]['pdfText']>[number][] = [];
      const content = await source.getTextContent();
      let line = '', baseline = 0;
      const addLine = () => {
        if (line.trim()) {
          const y = Math.min(1, Math.max(0, ((canvas.height - raw.height) / 2 + baseline) / canvas.height));
          pdfText.push({ text: line.trim().slice(0, 2000), y });
        }
        line = '';
      };
      for (const item of content.items) {
        if (!('str' in item)) continue;
        const [, y] = fitted.convertToViewportPoint(item.transform[4], item.transform[5]);
        if (!Number.isFinite(y)) continue;
        if (line && Math.abs(y - baseline) > Math.max(3, item.height * fit / 2)) addLine();
        if (pdfText.length >= 3000) break;
        if (!line) baseline = y;
        line += item.str;
        if (item.hasEOL) addLine();
      }
      if (pdfText.length < 3000) addLine();
      notebook.pages.push({ ...createPage('blank'), background: canvas.toDataURL('image/jpeg', .92), ...(pdfText.length ? { pdfText } : {}) });
      source.cleanup(); raw.width = 0; canvas.width = 0;
    }
    return notebook;
  } finally { await loadingTask.destroy(); }
}
