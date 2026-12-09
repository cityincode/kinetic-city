#!/usr/bin/env node
// make-dense.mjs — generates data/cells-dense.json: a hex-packed field of ~30 smaller cells.
// Deterministic (seeded). Spacing and flare are chosen so neighbouring walls never intersect,
// which keeps the painter's algorithm artefact-free.
//   node scripts/make-dense.mjs [seed]
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rng } from '../src/geometry.js';

const seed = +(process.argv[2] || 7331);
const R = rng(seed);
const pick = (a) => a[Math.floor(R() * a.length)];
const range = (a, b) => a + (b - a) * R();
const round = (v, d = 2) => Number(v.toFixed(d));

const cells = [];
const rows = [3.0, 7.6, 12.2, 16.8];
rows.forEach((y, k) => {
  for (let x = k % 2 ? 5.4 : 2.8; x < 39; x += 5.2) {
    const id = 'D' + String(cells.length + 1).padStart(2, '0');
    const r0 = range(1.45, 1.8);
    const cell = {
      id,
      c: [round(x + range(-0.25, 0.25)), round(y + range(-0.25, 0.25))],
      r: [round(r0 * range(0.88, 1.1)), round(r0 * range(0.88, 1.05))],
      h: round(range(3.0, 4.8) + k * 0.3, 1),
      twist: Math.round(range(28, 58)) * (R() < 0.5 ? -1 : 1),
      rot: Math.round(range(-25, 25)),
    };
    if (R() < 0.35) cell.shape = 'catmull';
    if (R() < 0.3) cell.exp = round(range(3, 4.5), 1);
    if (R() < 0.25) {
      const t0 = round(R(), 2);
      cell.gap = [t0, round(Math.min(0.99, t0 + range(0.08, 0.16)))];
    }
    cells.push(cell);
  }
});

const data = {
  name: 'TRUSSWALL ARRANGEMENT · DENSE',
  seed,
  grid: { nx: 40, ny: 20 },
  view: { preset: 'iso30', azimuth: 24, orbit: 25, margin: 0.07 },
  hatch: { density: 26, strip: 5, bands: 5, radialThreshold: 0.7, breath: 10, breathPeriod: 6 },
  defaults: { shape: 'superellipse', exp: 2.6, topExp: 1.15, topRot: 45, flare: 1.25, noise: 0.05, shift: [0, 0], rot: 0 },
  cells,
};
const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../data/cells-dense.json');
writeFileSync(out, JSON.stringify(data, null, 2) + '\n');
console.log(`${cells.length} cells → ${out}`);
