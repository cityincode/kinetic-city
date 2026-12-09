#!/usr/bin/env node
// render.mjs — SVG per frame → resvg (PNG buffer) → ffmpeg stdin (image2pipe) → MP4.
// The same file is also the worker: each worker_thread owns a resvg instance and renders
// frames handed to it by the main thread; the main thread re-orders results and streams them.
//
//   node scripts/render.mjs                         # video + poster (data/cells-hk.json, real HKO data)
//   node scripts/render.mjs --data data/cells.json  # the original hand-placed field
//   node scripts/render.mjs --data data/cells-dense.json --out renders/04-trusswall-dense.mp4
//   node scripts/render.mjs --poster-only
//   node scripts/render.mjs --stills 60,150,240,330 # QA frames → renders/.frames/
//   node scripts/render.mjs --layers --scale 0.5 --frames 150 --start 120
//   options: --workers N  --preset iso30|dimetric|plan45  --poster-frame N

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { Resvg } from '@resvg/resvg-js';
import { prepare, buildFrame, W, H, FPS, FRAMES, LAYERS, FONT_FAMILY } from '../src/scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SLUG = '04-trusswall';

// House type: JetBrains Mono from shared/fonts, loaded explicitly. System fonts are NOT loaded,
// so every glyph on the sheet comes from this file (and per-frame font scanning is skipped).
const FONT_FILE = path.resolve(ROOT, '../../shared/fonts/JetBrainsMono-VF.ttf');
if (!existsSync(FONT_FILE)) throw new Error(`house font missing: ${FONT_FILE}`);
const FONT = { fontFiles: [FONT_FILE], loadSystemFonts: false, defaultFontFamily: FONT_FAMILY, monospaceFamily: FONT_FAMILY };

function toPNG(svg, width) {
  const r = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: FONT,
    shapeRendering: 2, // geometricPrecision (anti-aliased)
    textRendering: 1,
  });
  return r.render().asPng();
}

// ------------------------------------------------------------------ worker
if (!isMainThread) {
  const data = JSON.parse(readFileSync(workerData.dataPath, 'utf8'));
  const prep = prepare(data);
  parentPort.on('message', ({ id, frame, layer, width, preset }) => {
    const { svg } = buildFrame(prep, frame, { layer, preset });
    const png = toPNG(svg, width);
    parentPort.postMessage({ id, png: new Uint8Array(png) });
  });
} else {
  await main();
}

// ------------------------------------------------------------------ main
function parseArgs(argv) {
  const a = { data: 'data/cells-hk.json', workers: Math.max(1, Math.min(12, os.cpus().length - 2)), scale: 1 };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    const next = () => argv[++i];
    if (k === '--data') a.data = next();
    else if (k === '--out') a.out = next();
    else if (k === '--frames') a.frames = +next();
    else if (k === '--start') a.start = +next();
    else if (k === '--workers') a.workers = +next();
    else if (k === '--scale') a.scale = +next();
    else if (k === '--preset') a.preset = next();
    else if (k === '--poster-frame') a.posterFrame = +next();
    else if (k === '--poster-only') a.posterOnly = true;
    else if (k === '--no-poster') a.noPoster = true;
    else if (k === '--layers') a.layers = true;
    else if (k === '--stills') a.stills = next().split(',').map(Number);
    else throw new Error(`unknown flag ${k}`);
  }
  return a;
}

function pool(n, dataPath) {
  const workers = Array.from({ length: n }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { dataPath } }));
  const idle = [...workers];
  const queue = [];
  const waiting = new Map();
  let nextId = 0;
  const pump = () => {
    while (idle.length && queue.length) {
      const w = idle.pop();
      const job = queue.shift();
      waiting.set(job.msg.id, { ...job, w });
      w.postMessage(job.msg);
    }
  };
  for (const w of workers)
    w.on('message', ({ id, png }) => {
      const job = waiting.get(id);
      waiting.delete(id);
      idle.push(w);
      job.resolve(Buffer.from(png));
      pump();
    });
  return {
    run: (msg) => new Promise((resolve) => { queue.push({ msg: { ...msg, id: nextId++ }, resolve }); pump(); }),
    close: () => Promise.all(workers.map((w) => w.terminate())),
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dataPath = path.resolve(ROOT, args.data);
  const data = JSON.parse(readFileSync(dataPath, 'utf8'));
  const prep = prepare(data);
  const renders = path.join(ROOT, 'renders');
  mkdirSync(renders, { recursive: true });
  const preset = args.preset;
  const t0 = Date.now();
  const P = pool(args.workers, dataPath);

  try {
    if (args.stills) {
      const dir = path.join(renders, '.frames');
      mkdirSync(dir, { recursive: true });
      await Promise.all(args.stills.map(async (fr) => {
        const png = await P.run({ frame: fr, layer: null, width: W, preset });
        writeFileSync(path.join(dir, `frame_${String(fr).padStart(4, '0')}.png`), png);
      }));
      console.log(`stills → ${dir}`);
      return;
    }

    if (args.layers) {
      const frames = args.frames ?? 150;
      const start = args.start ?? 120;
      const width = Math.round(W * args.scale);
      const height = Math.round(H * args.scale);
      const base = path.join(renders, 'layers');
      rmSync(base, { recursive: true, force: true });
      for (const L of LAYERS) mkdirSync(path.join(base, L.name), { recursive: true });
      const jobs = [];
      for (let i = 0; i < frames; i++)
        for (const L of LAYERS)
          jobs.push(P.run({ frame: start + i, layer: L.name, width, preset }).then((png) =>
            writeFileSync(path.join(base, L.name, `frame_${String(i).padStart(5, '0')}.png`), png)));
      await Promise.all(jobs);
      const manifest = {
        project: SLUG, width, height, scale: args.scale, fps: FPS, frames,
        sourceFrameStart: start, source: path.basename(args.data),
        layers: LAYERS.map((L) => ({ name: L.name, depth: L.depth, dir: L.name })),
      };
      writeFileSync(path.join(base, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
      console.log(`layers: ${LAYERS.length} × ${frames} frames @ ${width}x${height} → ${base}  (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
      return;
    }

    if (!args.noPoster) {
      const pf = args.posterFrame ?? data.posterFrame ?? 336;
      const { svg } = buildFrame(prep, pf, { preset });
      writeFileSync(path.join(renders, `${SLUG}-poster.svg`), svg);
      writeFileSync(path.join(renders, `${SLUG}-poster.png`), await P.run({ frame: pf, layer: null, width: W, preset }));
      console.log(`poster (frame ${pf}) → renders/${SLUG}-poster.{svg,png}`);
      if (args.posterOnly) return;
    }

    // ---- video: frames rendered in parallel, written to ffmpeg strictly in order
    const frames = args.frames ?? FRAMES;
    const out = path.resolve(ROOT, args.out || `renders/${SLUG}.mp4`);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '15', '-tune', 'animation',
      '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))));
    const write = (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res)));

    const ahead = args.workers * 3; // bounded look-ahead keeps memory flat
    const pending = new Map();
    let issued = 0;
    const issue = () => {
      while (issued < frames && issued < written + ahead) {
        const fr = issued++;
        pending.set(fr, P.run({ frame: fr, layer: null, width: W, preset }));
      }
    };
    let written = 0;
    issue();
    while (written < frames) {
      const png = await pending.get(written);
      pending.delete(written);
      await write(png);
      written++;
      issue();
      if (written % 30 === 0) process.stdout.write(`\r  ${written}/${frames} frames  ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    }
    ff.stdin.end();
    await done;
    console.log(`\nvideo → ${path.relative(ROOT, out)}  (${((Date.now() - t0) / 1000).toFixed(1)} s, ${args.workers} workers)`);
  } finally {
    await P.close();
  }
}
