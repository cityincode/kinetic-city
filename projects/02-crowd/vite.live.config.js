import { defineConfig, searchForWorkspaceRoot } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Live web build: live-src/index.html -> live/ (committed, served by GitHub Pages at
// /projects/02-crowd/live/). base './' keeps every asset path relative, so the folder works
// under any repository name. The offline renderer keeps using vite.config.js -> dist/.
const here = path.dirname(fileURLToPath(import.meta.url));
export default defineConfig({
  root: path.resolve(here, 'live-src'),
  base: './',
  build: {
    outDir: path.resolve(here, 'live'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
    assetsInlineLimit: 0,                       // keep the font a separate file
  },
  server: { fs: { allow: [searchForWorkspaceRoot(here), path.resolve(here, '../../shared')] } },
});
