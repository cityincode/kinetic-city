#!/usr/bin/env node
// render.mjs - SVG per frame -> resvg (PNG) -> ffmpeg (image2pipe) + generated WAV -> MP4.
// The 04-trusswall / 07-yamanote harness: this file is also the worker; each worker_thread
// owns a prepared dataset, the main thread re-orders frames and streams them to ffmpeg.
//
//   node scripts/render.mjs                      # audio + video + poster
//   node scripts/render.mjs --poster-only        # renders/10-london-circle-poster.png
//   node scripts/render.mjs --stills 30,120,300  # renders/10-london-circle-still-0030.png ...
//   options: --workers N  --frames N  --poster-minute 510  --out file.mp4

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
const SLUG = '10-london-circle';
const FONT_FILE = path.join(ROOT, 'fonts', 'JetBrainsMono-VF.ttf');
if (!existsSync(FONT_FILE)) throw new Error(`font missing: ${FONT_FILE}`);
const FONT = { fontFiles: [FONT_FILE], loadSystemFonts: false, defaultFontFamily: FONT_FAMILY, monospaceFamily: FONT_FAMILY };

const toPNG = (svg, width) =>
  new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: FONT, shapeRendering: 2, textRendering: 1 }).render().asPng();

if (!isMainThread) {
  const prep = prepare(JSON.parse(readFileSync(workerData.dataPath, 'utf8')));
  parentPort.on('message', ({ id, frame, mode, minute }) => {
    const { svg } = buildFrame(prep, { frame, mode, minute });
    parentPort.postMessage({ id, png: new Uint8Array(toPNG(svg, W)) });
  });
} else {
  await main();
}

function parseArgs(argv) {
  const a = { data: 'data/circle.json', workers: Math.max(1, Math.min(12, os.cpus().length - 2)) };
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i], next = () => argv[++i];
    if (k === '--data') a.data = next();
    else if (k === '--out') a.out = next();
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
  const ds = JSON.parse(readFileSync(dataPath, 'utf8'));
  const renders = path.join(ROOT, 'renders');
  mkdirSync(renders, { recursive: true });
  const t0 = Date.now();
  // poster moment: 08:30, the morning rush, unless given
  const posterMinute = args.posterMinute ?? 8 * 60 + 30;
  const P = pool(args.stills ? Math.min(args.workers, args.stills.length) : args.workers, dataPath);

  try {
    if (args.stills) {
      await Promise.all(args.stills.map(async (fr) => {
        const png = await P.run({ frame: fr, mode: 'video' });
        writeFileSync(path.join(renders, `${SLUG}-still-${String(fr).padStart(4, '0')}.png`), png);
      }));
      console.log(`stills ${args.stills.join(', ')} -> renders/${SLUG}-still-NNNN.png`);
      return;
    }
    if (!args.noPoster) {
      writeFileSync(path.join(renders, `${SLUG}-poster.png`), await P.run({ frame: 0, mode: 'poster', minute: posterMinute }));
      console.log(`poster -> renders/${SLUG}-poster.png`);
      if (args.posterOnly) return;
    }

    const wavPath = writeAudio(path.join(renders, `${SLUG}.wav`));
    const frames = args.frames ?? FRAMES;
    const out = path.resolve(ROOT, args.out || `renders/${SLUG}.mp4`);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      '-i', wavPath,
      '-map', '0:v', '-map', '1:a',
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-tune', 'animation',
      '-pix_fmt', 'yuv420p', '-r', String(FPS),
      '-c:a', 'aac', '-b:a', '192k',
      ...(frames < FRAMES ? ['-shortest'] : []),
      '-movflags', '+faststart', out,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))));
    const write = (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res)));
    const ahead = args.workers * 3;
    const pending = new Map();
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
    console.log(`\nvideo -> ${path.relative(ROOT, out)}  (${((Date.now() - t0) / 1000).toFixed(1)} s, ${args.workers} workers)`);
  } finally {
    await P.close();
  }
}
