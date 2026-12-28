import { defineConfig } from 'vite';

// Relative paths, so the site works in any folder (GitHub Pages serves it from /<repository>/).
export default defineConfig({
  base: './',
  // Three.js is one large file, loaded separately after the page.
  build: { chunkSizeWarningLimit: 700 },
});
