#!/usr/bin/env node
// audio.mjs - writes renders/09-seoul-line2.wav: one soft tone per scheduled departure, pitched
// by station height on the spiral (see src/audio.js). Exactly as long as the video.
//
//   node scripts/audio.mjs [--data data/line2.json] [--out renders/09-seoul-line2.wav]

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { synth, wav, SR, SAMPLES } from '../src/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function writeAudio(dataPath = path.join(ROOT, 'data/line2.json'), out = path.join(ROOT, 'renders/09-seoul-line2.wav')) {
  const ds = JSON.parse(readFileSync(dataPath, 'utf8'));
  const t0 = Date.now();
  const { pcm, events } = synth(ds);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, wav(pcm));
  console.log(`audio -> ${path.relative(ROOT, out)}  (${events} tones, ${(SAMPLES / SR).toFixed(3)} s at ${SR} Hz stereo, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  const get = (k) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : undefined; };
  writeAudio(get('--data') ? path.resolve(ROOT, get('--data')) : undefined, get('--out') ? path.resolve(ROOT, get('--out')) : undefined);
}
