import { defineConfig } from 'vite';

// Build content-script.ts as a standalone IIFE bundle because MV3 content scripts
// injected via chrome.scripting cannot import shared ES module chunks.
export default defineConfig({
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    lib: {
      entry: 'src/content/content-script.ts',
      name: 'ApplyZenContent',
      formats: ['iife'],
      fileName: () => 'content.js'
    }
  }
});
