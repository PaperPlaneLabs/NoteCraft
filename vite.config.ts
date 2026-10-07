import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const host = process.env.TAURI_DEV_HOST;
export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || '0.0.0.0',
    hmr: host ? { protocol: 'ws', host, port: 1421 } : undefined,
    // Windows file notifications can miss editor replacements on another drive.
    watch: { usePolling: process.platform === 'win32', interval: 250, ignored: ['**/src-tauri/**', '**/artifacts/**', '**/public/pdfjs/**'] },
  },
  build: { target: 'es2022' },
});
