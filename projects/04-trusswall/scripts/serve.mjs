#!/usr/bin/env node
// serve.mjs — zero-dependency static server for the live preview (ES modules need http://).
//   node scripts/serve.mjs [port]   → http://localhost:5174/
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHARED = path.resolve(ROOT, '../../shared');
const PORT = +(process.argv[2] || 5174);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf' };

createServer(async (req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  // /shared/* → the repo's shared/ (house-style.json, fonts): scene.js imports ../../../shared/house-style.json
  const shared = url.startsWith('/shared/');
  const base = shared ? SHARED : ROOT;
  const file = shared ? path.join(SHARED, url.slice('/shared/'.length)) : path.join(ROOT, url === '/' ? 'index.html' : url);
  if (!file.startsWith(base)) return res.writeHead(403).end();
  try {
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}).listen(PORT, '127.0.0.1', () => console.log(`trusswall preview → http://localhost:${PORT}/`));
