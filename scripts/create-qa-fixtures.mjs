import { jsPDF } from 'jspdf';
import { mkdir, writeFile } from 'node:fs/promises';
await mkdir('artifacts/qa', { recursive: true });
const pdf = new jsPDF();
pdf.setFontSize(28); pdf.text('A page worth annotating', 22, 34);
pdf.setFontSize(14); pdf.text('PDF import and export smoke test.', 22, 52);
pdf.addPage(); pdf.text('Second page: keep every annotation.', 22, 34);
await writeFile('artifacts/qa/sample.pdf', new Uint8Array(pdf.output('arraybuffer')));
