import { defineConfig } from 'vite';

// Build content.ts as a standalone IIFE bundle because MV3 content scripts
// declared in manifest.json cannot import shared ES module chunks.
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/content.ts',
      name: 'ApplyPilotContent',
      formats: ['iife'],
      fileName: () => 'content.js'
    }
  }
});
