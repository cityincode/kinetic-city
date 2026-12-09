#!/usr/bin/env node
// render.mjs - SVG per frame -> resvg (PNG buffer) -> ffmpeg stdin (image2pipe) -> MP4.
// Same harness as 04-trusswall: this file is also the worker; each worker_thread owns a
// prepared dataset and renders frames handed to it, the main thread re-orders and streams them.
//
//   node scripts/render.mjs                       # video (with the soundtrack) + poster PNG + A1 print SVG
//   node scripts/render.mjs --mux                 # re-mux renders/07-yamanote.wav into the existing MP4
//   node scripts/render.mjs --poster-only         # poster PNG + print SVG
//   node scripts/render.mjs --stills 40,150,260   # QA frames -> renders/.frames/
//   node scripts/render.mjs --stills 150 --out-dir <dir> --prefix yamanote-
//   options: --workers N  --poster-minute 500 (08:20)  --frames N  --data data/yamanote.json
//            --wav renders/07-yamanote.wav (made by scripts/audio.mjs if missing)  --no-audio

import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, existsSync, renameSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { Resvg } from '@resvg/resvg-js';
import { prepare, buildFrame, W, H, FPS, FRAMES, FONT_FAMILY } from '../src/scene.js';
import { writeSoundtrack } from './audio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SLUG = '07-yamanote';

// House type from shared/fonts, Japanese from fonts/ (both SIL OFL). No system fonts are loaded,
// so every glyph comes from these two files.
const FONT_FILES = [
  path.resolve(ROOT, '../../shared/fonts/JetBrainsMono-VF.ttf'),
  path.resolve(ROOT, 'fonts/NotoSansJP-VF.ttf'),
];
for (const f of FONT_FILES) if (!existsSync(f)) throw new Error(`font missing: ${f}`);
const FONT = { fontFiles: FONT_FILES, loadSystemFonts: false, defaultFontFamily: FONT_FAMILY, monospaceFamily: FONT_FAMILY, sansSerifFamily: 'Noto Sans JP' };

function toPNG(svg, width) {
  const r = new Resvg(svg, { fitTo: { mode: 'width', value: width }, font: FONT, shapeRendering: 2, textRendering: 1 });
  return r.render().asPng();
}

// ffmpeg arguments that add the soundtrack as AAC (stream 1 of the inputs)
const AUDIO_OUT = ['-map', '0:v:0', '-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest'];

// A1 portrait is 594 x 841 mm; the print sheet is drawn at 4 px per mm.
export const PRINT = { W: 2376, H: 3364 };

if (!isMainThread) {
  const ds = JSON.parse(readFileSync(workerData.dataPath, 'utf8'));
  const prep = prepare(ds);
  parentPort.on('message', ({ id, frame, mode, minute, w, h }) => {
    const { svg } = buildFrame(prep, frame, { mode, minute, W: w, H: h });
    parentPort.postMessage({ id, png: new Uint8Array(toPNG(svg, w)) });
  });
} else {
  await main();
}

function parseArgs(argv) {
  const a = { data: 'data/yamanote.json', workers: Math.max(1, Math.min(12, os.cpus().length - 2)) };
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
    else if (k === '--out-dir') a.outDir = next();
    else if (k === '--prefix') a.prefix = next();
    else if (k === '--poster-preview') a.posterPreview = true;
    else if (k === '--wav') a.wav = next();
    else if (k === '--no-audio') a.noAudio = true;
    else if (k === '--mux') a.mux = true;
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

function ffmpeg(argv) {
  return new Promise((res, rej) => {
    const ff = spawn('ffmpeg', argv, { stdio: ['ignore', 'inherit', 'inherit'] });
    ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c))));
  });
}

// re-mux: keep the encoded video stream, replace the audio
async function mux(video, wav) {
  const tmp = video.slice(0, -4) + '.mux.mp4';
  await ffmpeg(['-y', '-loglevel', 'error', '-i', video, '-i', wav, ...AUDIO_OUT, '-c:v', 'copy', '-movflags', '+faststart', tmp]);
  renameSync(tmp, video);
  console.log(`muxed ${path.relative(ROOT, wav)} -> ${path.relative(ROOT, video)}`);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const dataPath = path.resolve(ROOT, args.data);
  const wav = path.resolve(ROOT, args.wav || `renders/${SLUG}.wav`);
  if (args.mux) {
    if (!existsSync(wav)) writeSoundtrack(dataPath, wav);
    return mux(path.resolve(ROOT, args.out || `renders/${SLUG}.mp4`), wav);
  }
  const ds = JSON.parse(readFileSync(dataPath, 'utf8'));
  const prep = prepare(ds);
  const renders = path.join(ROOT, 'renders');
  mkdirSync(renders, { recursive: true });
  const t0 = Date.now();
  const P = pool(args.workers, dataPath);
  // poster moment: the morning peak from the real profile unless given
  const pk = ds.profile.reduce((a, b) => (b[1] > a[1] || (b[1] === a[1] && b[0] < a[0]) ? b : a));
  const posterMinute = args.posterMinute ?? pk[0];

  try {
    if (args.stills) {
      const dir = args.outDir ? path.resolve(args.outDir) : path.join(renders, '.frames');
      mkdirSync(dir, { recursive: true });
      const pre = args.prefix ?? 'frame_';
      await Promise.all(args.stills.map(async (fr) => {
        const png = await P.run({ frame: fr, mode: 'video', w: W, h: H });
        writeFileSync(path.join(dir, `${pre}${String(fr).padStart(4, '0')}.png`), png);
      }));
      if (args.posterPreview) {
        writeFileSync(path.join(dir, `${pre}poster.png`), await P.run({ frame: 0, mode: 'poster', minute: posterMinute, w: W, h: H }));
        const { svg } = buildFrame(prep, 0, { mode: 'print', minute: posterMinute, W: PRINT.W, H: PRINT.H });
        writeFileSync(path.join(dir, `${pre}print.png`), toPNG(svg, 1188));
      }
      console.log(`stills -> ${dir}`);
      return;
    }

    if (!args.noPoster) {
      writeFileSync(path.join(renders, `${SLUG}-poster.png`), await P.run({ frame: 0, mode: 'poster', minute: posterMinute, w: W, h: H }));
      const { svg } = buildFrame(prep, 0, { mode: 'print', minute: posterMinute, W: PRINT.W, H: PRINT.H });
      writeFileSync(path.join(renders, `${SLUG}-print.svg`), svg);
      console.log(`poster (${String(Math.floor(posterMinute / 60)).padStart(2, '0')}:${String(posterMinute % 60).padStart(2, '0')}) -> renders/${SLUG}-poster.png, renders/${SLUG}-print.svg (A1, ${PRINT.W}x${PRINT.H})`);
      if (args.posterOnly) return;
    }

    const frames = args.frames ?? FRAMES;
    const out = path.resolve(ROOT, args.out || `renders/${SLUG}.mp4`);
    const withAudio = !args.noAudio && frames === FRAMES;
    if (withAudio && !existsSync(wav)) writeSoundtrack(dataPath, wav);
    const ff = spawn('ffmpeg', [
      '-y', '-loglevel', 'error',
      '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'png', '-i', '-',
      ...(withAudio ? ['-i', wav, ...AUDIO_OUT] : []),
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-tune', 'animation',
      '-pix_fmt', 'yuv420p', '-r', String(FPS), '-movflags', '+faststart', out,
    ], { stdio: ['pipe', 'inherit', 'inherit'] });
    const done = new Promise((res, rej) => ff.on('close', (c) => (c === 0 ? res() : rej(new Error('ffmpeg exit ' + c)))));
    const write = (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res)));
    const ahead = args.workers * 3;
    const pending = new Map();
    let issued = 0, written = 0;
    const issue = () => {
      while (issued < frames && issued < written + ahead) {
        const fr = issued++;
        pending.set(fr, P.run({ frame: fr, mode: 'video', w: W, h: H }));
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
    console.log(`\nvideo -> ${path.relative(ROOT, out)}${withAudio ? ` + ${path.relative(ROOT, wav)} (AAC)` : ''}  (${((Date.now() - t0) / 1000).toFixed(1)} s, ${args.workers} workers)`);
  } finally {
    await P.close();
  }
}
