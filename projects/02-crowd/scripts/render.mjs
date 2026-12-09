// Deterministic headless capture: vite build -> vite preview -> puppeteer ->
// window.captureFrame(n) -> PNG data URL -> ffmpeg (image2pipe) -> H.264 MP4.
//
//   node scripts/render.mjs                 # MP4 + poster
//   node scripts/render.mjs --poster-only   # poster only
//   node scripts/render.mjs --stills 0,45,150,300   # review PNGs in renders/.frames/
//   node scripts/render.mjs --layers [--layer-scale 0.5] [--layer-frames 360]
import { build, preview } from 'vite';
import puppeteer from 'puppeteer';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RENDERS = path.join(ROOT, 'renders');
const args = process.argv.slice(2);
const flag = (k) => args.includes(k);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };

const W = 1920, H = 1080, FPS = 30, FRAMES = 360;
const POSTER_FRAME = Number(opt('--poster-frame', 165));
const SS = Number(opt('--ss', 2));
// x264 CRF: 19 keeps the 12 s master under ~60 MB with the denser real-data city (15 was ~70 MB) // supersampling factor (drawing buffer = output * SS)

const log = (...a) => console.log('[render]', ...a);
const decode = (dataUrl) => Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');

fs.mkdirSync(RENDERS, { recursive: true });
log('building…');
await build({ root: ROOT, logLevel: 'warn' });
const server = await preview({ root: ROOT, logLevel: 'warn', preview: { port: 4317, strictPort: false, open: false } });
const base = server.resolvedUrls.local[0];
log('serving', base);

const browser = await puppeteer.launch({
  headless: true,
  args: ['--ignore-gpu-blocklist', '--enable-gpu', '--use-angle=d3d11', '--enable-unsafe-swiftshader'],
  protocolTimeout: 600000,
});

async function openPage(w, h) {
  const page = await browser.newPage();
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('[page]', m.text()); });
  page.on('pageerror', (e) => console.log('[page error]', e.message));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: 1 });
  await page.goto(`${base}?capture=1&w=${w}&h=${h}&ss=${SS}`, { waitUntil: 'load' });
  await page.waitForFunction('window.__ready === true', { timeout: 120000 });
  const info = await page.evaluate(() => {
    const gl = document.getElementById('c').getContext('webgl2');
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return { ...window.sceneInfo, gpu: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '?' };
  });
  log('scene', JSON.stringify(info));
  return page;
}

function ffmpegWriter(outFile) {
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(opt('--crf', 19)), '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', outFile],
  { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))));
  return {
    write: (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res))),
    end: async () => { ff.stdin.end(); await done; },
  };
}

// Chrome's PNG encoder favours speed; re-encode with ffmpeg's best predictor (~20% smaller, lossless RGBA).
function recompress(dir) {
  const tmp = dir + '_tmp';
  fs.mkdirSync(tmp, { recursive: true });
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(dir, 'frame_%05d.png'), '-pred', 'mixed',
    '-compression_level', '9', '-start_number', '0', path.join(tmp, 'frame_%05d.png')], { stdio: 'inherit' });
  if (r.status !== 0) { fs.rmSync(tmp, { recursive: true, force: true }); log('recompress failed, keeping originals', dir); return; }
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir);
  log('recompressed', path.basename(dir));
}

const t0 = Date.now(); // wall-clock only for progress logging, never for frame state
try {
  if (flag('--layers')) {
    const scale = Number(opt('--layer-scale', 0.5));
    const count = Number(opt('--layer-frames', FRAMES));
    const lw = Math.round(W * scale), lh = Math.round(H * scale);
    const page = await openPage(lw, lh);
    const names = await page.evaluate(() => window.sceneInfo.layers);
    const dir = path.join(RENDERS, 'layers');
    fs.rmSync(dir, { recursive: true, force: true });
    for (const n of names) fs.mkdirSync(path.join(dir, n), { recursive: true });
    const step = FRAMES / count;
    for (let i = 0; i < count; i++) {
      const n = Math.round(i * step);
      for (const name of names) {
        const url = await page.evaluate((n, name) => window.captureLayer(n, name), n, name);
        fs.writeFileSync(path.join(dir, name, `frame_${String(i).padStart(5, '0')}.png`), decode(url));
      }
      if (i % 30 === 0) log(`layers frame ${i}/${count}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
    }
    const depth = { L0_ground: 0.0, L1_decks: 0.35, L2_crowd: 0.55, L3_tubes_roofs: 0.8, L4_hud: 1.0 };
    const manifest = {
      project: '02-crowd', width: lw, height: lh, fps: +(count / (FRAMES / FPS)).toFixed(3), frames: count,
      ...(scale !== 1 ? { scale, note: `exported at ${scale}x of 1920x1080; scale up by ${1 / scale} in AE` } : {}),
      layers: names.map((name) => ({ name, depth: depth[name], dir: name })),
      compositing: 'Each layer was rendered with all other layers as depth-only occluders: stacking L0..L4 with normal blending reproduces the full frame.',
    };
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2));
    if (!flag('--no-recompress')) for (const name of names) recompress(path.join(dir, name));
    log('layers done', manifest.frames, 'frames');
  } else if (opt('--stills')) {
    const page = await openPage(W, H);
    const dir = path.join(RENDERS, '.frames');
    fs.mkdirSync(dir, { recursive: true });
    for (const n of opt('--stills').split(',').map(Number)) {
      const url = await page.evaluate((n) => window.captureFrame(n), n);
      fs.writeFileSync(path.join(dir, `still_${String(n).padStart(4, '0')}.png`), decode(url));
      log('still', n);
    }
  } else {
    const page = await openPage(W, H);
    const poster = async () => {
      const url = await page.evaluate((n) => window.captureFrame(n), POSTER_FRAME);
      fs.writeFileSync(path.join(RENDERS, '02-crowd-poster.png'), decode(url));
      log('poster written (frame', POSTER_FRAME + ')');
    };
    if (!flag('--poster-only')) {
      const ff = ffmpegWriter(path.join(RENDERS, '02-crowd.mp4'));
      for (let n = 0; n < FRAMES; n++) {
        const url = await page.evaluate((n) => window.captureFrame(n), n);
        await ff.write(decode(url));
        if (n % 30 === 0) log(`frame ${n}/${FRAMES}  ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      }
      await ff.end();
      log('mp4 written');
    }
    await poster();
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
log(`done in ${((Date.now() - t0) / 1000).toFixed(0)}s`);
