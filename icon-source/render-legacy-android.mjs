import { createCanvas, Image } from '@napi-rs/canvas';
// Tauri crops the legacy (pre-Android 8) launcher PNGs too tightly, so we redraw them here.
// Run from the repo root after `tauri icon`; `npm run icons` does both.
import { readFileSync, writeFileSync } from 'node:fs';
const res = 'src-tauri/gen/android/app/src/main/res';
const mark = '<path d="M40 94 L41 45 Q42 33 50 43 L78 85 Q86 95 87 84 L88 42" fill="none" stroke="#fcfcfa" stroke-width="11" stroke-linecap="round" stroke-linejoin="round"/><circle cx="88" cy="28" r="7.5" fill="#f2dc5d"/>';
// Legacy launcher art: 128-unit tile with 8% padding so it sits like other legacy icons.
const svg = (shape, size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="-6 -6 140 140">${shape}<g transform="translate(64 64) scale(0.92) translate(-64 -62)">${mark}</g></svg>`;
const square = '<rect width="128" height="128" rx="28" fill="#24467f"/>';
const round = '<circle cx="64" cy="64" r="64" fill="#24467f"/>';
const sizes = { mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 };
for (const [d, px] of Object.entries(sizes)) {
  for (const [name, shape] of [['ic_launcher', square], ['ic_launcher_round', round]]) {
    const img = new Image(); img.src = Buffer.from(svg(shape, px));
    const c = createCanvas(px, px); c.getContext('2d').drawImage(img, 0, 0, px, px);
    writeFileSync(`${res}/mipmap-${d}/${name}.png`, c.toBuffer('image/png'));
  }
}
console.log('ok');
