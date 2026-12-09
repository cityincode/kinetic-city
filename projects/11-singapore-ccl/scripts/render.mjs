#!/usr/bin/env node
// render.mjs - SVG per frame -> resvg (PNG) -> ffmpeg (image2pipe) + the generated WAV -> MP4.
// Harness adapted from 07-yamanote (itself from 04-trusswall): this file is also the worker; each
// worker_thread owns a prepared dataset and renders frames, the main thread re-orders and streams them.
//
//   node scripts/render.mjs                      # audio + video + poster PNG
//   node scripts/render.mjs --poster-only        # poster PNG
//   node scripts/render.mjs --stills 20,140,330  # QA frames -> renders/stills/
//   options: --workers N  --poster-minute 1110 (18:30)  --frames N

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { Resvg } from '@resvg/resvg-js';
import { prepare, buildFrame, W, H, FPS, FRAMES, FONT_FAMILY } from '../src/scene.js';
import { writeAudio } from './audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SLUG = '11-singapore-ccl';

// JetBrains Mono and the Noto Sans SC subset, both SIL OFL, from fonts/. No system fonts.
const FONT_FILES = [path.join(ROOT, 'fonts/JetBrainsMono-VF.ttf'), path.join(ROOT, 'fonts/NotoSansSC-subset.ttf')];
for (const f of FONT_FILES) if (!existsSync(f)) throw new Error(`font missing: ${f} (run npm run fetch)`);
const FONT = { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY, monospaceFamily: FONT_FAMILY, sansSerifFamily: 'Noto Sans SC' };
const toPNG = (svg, width) => new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: FONT, shapeRendering: 2, textRendering: 1 }).render().asPng();

if (!isMainThread) {
  const prep = prepare(JSON.parse(readFileSync(workerData.dataPath, 'utf8')));
  parentPort.on('message', ({ id, frame, mode, minute }) => {
    const { svg } = buildFrame(prep, frame, { mode, minute });
    parentPort.postMessage({ id, png: new Uint8Array(toPNG(svg, W)) });
  });
} else {
  await main();
}

function parseArgs(argv) {
  const a = { data: 'data/ccl.json', workers: Math.max(1, Math.min(12, os.cpus().length - 2)) };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i];
    if (k === '--data') a.data = next();
    else if (k === '--frames') a.frames = +next();
    else if (k === '--workers') a.workers = +next();
    else if (k === '--poster-minute') a.posterMinute = +next();
    else if (k === '--poster-only') a.posterOnly = true;
    else if (k === '--no-poster') a.noPoster = true;
    else if (k === '--stills') a.stills = next().split(',').map(Number);
    else throw new Error(`unknown flag ${k}`);
  }
  return a;
}

function pool(n, dataPath) {
  const workers = Array.from({ length: n }, () => new Worker(fileURLToPath(import.meta.url), { workerData: { dataPath } }));
  const idle = [...workers], queue = [], waiting = new Map();
  let nextId = 0;
  const pump = () => {
    while (idle.length && queue.length) {
      const w = idle.pop(), job = queue.shift();
      waiting.set(job.msg.id, job);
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
  const prep = prepare(JSON.parse(readFileSync(dataPath, 'utf8')));
  const renders = path.join(ROOT, 'renders');
  mkdirSync(renders, { recursive: true });
  const t0 = Date.now();
  // poster: the evening peak (the busiest 5 minutes after 16:00 in the modelled profile)
  const eve = prep.prof.filter(([m]) => m >= 16 * 60).reduce((a, b) => (b[1] > a[1] ? b : a));
  const posterMinute = args.posterMinute ?? eve[0];
  const P = pool(args.stills ? Math.min(args.workers, args.stills.length) : args.workers, dataPath);
  try {
    if (args.stills) {
      const dir = path.join(renders, 'stills');
      mkdirSync(dir, { recursive: true });
      await Promise.all(args.stills.map(async (fr) => {
        writeFileSync(path.join(dir, `${SLUG}-${String(fr).padStart(4, '0')}.png`), await P.run({ frame: fr, mode: 'video' }));
      }));
      console.log(`stills -> renders/stills/`);
      return;
    }
    if (!args.noPoster) {
      writeFileSync(path.join(renders, `${SLUG}-poster.png`), await P.run({ frame: 0, mode: 'poster', minute: posterMinute }));
      console.log(`poster (${String(Math.floor(posterMinute / 60)).padStart(2, '0')}:${String(posterMinute % 60).padStart(2, '0')}) -> renders/${SLUG}-poster.png`);
      if (args.posterOnly) return;
    }
    const a = writeAudio(dataPath, path.join(renders, `${SLUG}.wav`));
    console.log(`audio -> ${path.relative(ROOT, a.out)} (${a.seconds.toFixed(2)} s, ${a.departures} departures)`);
    const frames = args.frames ?? FRAMES;
    const out = path.join(renders, `${SLUG}.mp4`);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-i', a.out,
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-tune', 'animation', '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '192k', '-t', String(frames / FPS),
      '-movflags', '+faststart', out,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))));
    const write = (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res)));
    const ahead = args.workers * 3, pending = new Map();
    let issued = 0, written = 0;
    const issue = () => {
      while (issued < frames && issued < written + ahead) {
        const fr = issued++;
        pending.set(fr, P.run({ frame: fr, mode: 'video' }));
      }
    };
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
    console.log(`\nvideo -> renders/${SLUG}.mp4  (${((Date.now() - t0) / 1000).toFixed(1)} s, ${args.workers} workers)`);
  } finally {
    await P.close();
  }
}
