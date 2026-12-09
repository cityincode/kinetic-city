#!/usr/bin/env node
// audio.mjs - data/circle.json -> renders/10-london-circle.wav (48 kHz, 16-bit stereo, 15.0 s)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { prepare } from '../src/scene.js';
import { synth, wav, DURATION } from '../src/audio.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export function writeAudio(out = path.join(ROOT, 'renders', '10-london-circle.wav')) {
  const ds = JSON.parse(readFileSync(path.join(ROOT, 'data', 'circle.json'), 'utf8'));
  const t0 = Date.now();
  const a = synth(prepare(ds));
  mkdirSync(path.dirname(out), { recursive: true });
  writeFileSync(out, wav(a));
  console.log(`audio -> ${path.relative(ROOT, out)}  (${a.events} departures, ${DURATION.toFixed(1)} s, peak ${a.peak.toFixed(2)}, ${((Date.now() - t0) / 1000).toFixed(1)} s)`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) writeAudio();
