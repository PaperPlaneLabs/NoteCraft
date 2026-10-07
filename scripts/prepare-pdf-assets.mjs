import { cp, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
for (const directory of ['cmaps', 'standard_fonts', 'wasm']) {
  const destination = resolve('public', 'pdfjs', directory);
  await mkdir(destination, { recursive: true });
  await cp(resolve('node_modules', 'pdfjs-dist', directory), destination, { recursive: true });
}
