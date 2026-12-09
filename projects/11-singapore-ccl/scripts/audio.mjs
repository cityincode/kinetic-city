#!/usr/bin/env node
// audio.mjs - write the sound layer: renders/11-singapore-ccl.wav (48 kHz, 16-bit stereo, exactly the video's length)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { synth, wav, DURATION } from '../src/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function writeAudio(dataPath = path.join(ROOT, 'data/ccl.json'), out = path.join(ROOT, 'renders/11-singapore-ccl.wav')) {
  const ds = JSON.parse(readFileSync(dataPath, 'utf8'));
  const s = synth(ds);
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, wav(s));
  return { out, departures: s.departures, seconds: DURATION };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const r = writeAudio();
  console.log(`audio -> ${path.relative(ROOT, r.out)}  (${r.seconds.toFixed(2)} s, ${r.departures} departures)`);
}
