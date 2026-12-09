import { defineConfig, searchForWorkspaceRoot } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
// ../../shared holds the house-style palette + JetBrains Mono; let the dev server read it.
export default defineConfig({
  base: './',
  build: { outDir: 'dist', chunkSizeWarningLimit: 2000 },
  server: { fs: { allow: [searchForWorkspaceRoot(here), path.resolve(here, '../../shared')] } },
});
