#!/usr/bin/env node
// audio.mjs: the soundtrack as a WAV, synthesised in Node from the same dataset and clock as
// the video (src/audio.js). No samples, no audio libraries.
//
//   node scripts/audio.mjs                         # -> renders/07-yamanote.wav
//   node scripts/audio.mjs --data data/yamanote-model.json --out renders/07-yamanote-model.wav

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { prepare } from '../src/scene.js';
import { soundtrack, encodeWav, DURATION } from '../src/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function writeSoundtrack(dataPath, outPath) {
  const t0 = Date.now();
  const prep = prepare(JSON.parse(readFileSync(dataPath, 'utf8')));
  const st = soundtrack(prep);
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, encodeWav(st));
  let peak = 0;
  for (let n = 0; n < st.L.length; n++) peak = Math.max(peak, Math.abs(st.L[n]), Math.abs(st.R[n]));
  console.log(`audio -> ${path.relative(ROOT, outPath)}  (${st.events} departures, ${DURATION.toFixed(2)} s, peak ${(20 * Math.log10(peak)).toFixed(1)} dBFS, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return outPath;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  writeSoundtrack(path.resolve(ROOT, get('--data', 'data/yamanote.json')), path.resolve(ROOT, get('--out', 'renders/07-yamanote.wav')));
}
