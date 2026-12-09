// Headless render: render/frame.html in Chrome (puppeteer-core) -> PNG per frame -> FFmpeg.
//
//   node scripts/render.mjs                      # renders/06-minibus.mp4 + renders/06-minibus-poster.png
//   node scripts/render.mjs --social             # renders/06-minibus-social.mp4 (1080 x 1350)
//   node scripts/render.mjs --stills 20,140,400  # PNGs -> renders/.frames/ (or --stills-dir <dir>)
//   node scripts/render.mjs --poster-only
//
// Chrome: --chrome <exe>, else $CHROME_PATH, else the chrome-headless-shell / puppeteer cache
// that this machine was set up with. Frames are a pure function of the frame index.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
import { serve } from './serve.mjs';

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);

const SOCIAL = has('--social');
const W = SOCIAL ? 1080 : 1920, H = SOCIAL ? 1350 : 1080;
const OUT = path.resolve(PROJ, arg('--out', SOCIAL ? 'renders/06-minibus-social.mp4' : 'renders/06-minibus.mp4'));
const POSTER_FRAME = Number(arg('--poster-frame', 234));
const STILLS = arg('--stills', null);
const STILLS_DIR = path.resolve(PROJ, arg('--stills-dir', 'renders/.frames'));
const PORT = Number(arg('--port', 8147));

function findChrome() {
  const cands = [arg('--chrome', null), process.env.CHROME_PATH,
    path.join(os.tmpdir(), 'claude', 's', '879315510415', 'scratchpad', 'chs', 'chrome-headless-shell.exe'),
    'C:/Program Files/Google/Chrome/Application/chrome.exe'].filter(Boolean);
  const hit = cands.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('no Chrome found: pass --chrome <path> or set CHROME_PATH');
  return hit;
}

const server = await serve(PORT);
const browser = await puppeteer.launch({
  executablePath: findChrome(), headless: true,
  args: ['--hide-scrollbars', '--disable-lcd-text', '--force-color-profile=srgb', '--font-render-hinting=none', '--disable-gpu'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/projects/06-minibus/render/frame.html?w=${W}&h=${H}`, { waitUntil: 'load' });
  await page.waitForFunction('window.frameReady === true', { timeout: 30000 });
  const info = await page.evaluate(() => window.clipInfo);
  const shot = async (f) => { await page.evaluate((n) => window.renderFrame(n), f); return page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: W, height: H } }); };

  if (STILLS) {
    fs.mkdirSync(STILLS_DIR, { recursive: true });
    for (const f of STILLS.split(',').map(Number)) {
      const file = path.join(STILLS_DIR, `${SOCIAL ? 'social' : 'frame'}-${String(f).padStart(3, '0')}.png`);
      fs.writeFileSync(file, await shot(f));
      console.log(file);
    }
  } else {
    if (!SOCIAL) {
      const poster = path.join(PROJ, 'renders', '06-minibus-poster.png');
      fs.writeFileSync(poster, await shot(POSTER_FRAME));
      console.log(`poster: frame ${POSTER_FRAME} -> ${poster}`);
    }
    if (!has('--poster-only')) {
      fs.mkdirSync(path.dirname(OUT), { recursive: true });
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(info.fps), '-c:v', 'png', '-i', '-',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '16', '-preset', 'slow', '-tune', 'animation', '-movflags', '+faststart', OUT],
      { stdio: ['pipe', 'inherit', 'inherit'] });
      const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));
      const t0 = Date.now();
      for (let f = 0; f < info.frames; f++) {
        const buf = await shot(f);
        if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
        if (f % 60 === 0) process.stdout.write(`frame ${f}/${info.frames}\r`);
      }
      ff.stdin.end();
      await done;
      console.log(`${OUT}: ${info.frames} frames, ${W}x${H} @ ${info.fps} fps, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    }
  }
} finally {
  await browser.close();
  server.close();
}
