import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [{
    name: 'applyzen-distribution-notices',
    generateBundle() {
      for (const fileName of ['LICENSE', 'THIRD_PARTY.md']) {
        this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) });
      }
    }
  }],
  build: {
    license: { fileName: 'THIRD-PARTY-LICENSES.md' },
    rollupOptions: {
      input: { app: 'index.html', background: 'src/background/service-worker.ts' },
      output: { entryFileNames: '[name].js' }
    }
  }
});
