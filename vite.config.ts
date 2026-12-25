import { defineConfig } from 'vite';
export default defineConfig({
  build: {
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
    rollupOptions: {
      input: { app: 'index.html', background: 'src/background/service-worker.ts' },
      output: { entryFileNames: '[name].js' }
    }
  }
});
