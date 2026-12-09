#!/usr/bin/env node
// make-hk.mjs: data/hk-weather.json (real HKO observations) → data/cells-hk.json (the
// ordinary cells.json format the renderer reads, plus per-cell time series and a clock).
//
//   node scripts/make-hk.mjs
//
// One cell = one HKO anemometer around Victoria Harbour, drawn in the chapter's original
// trusswall language on the same 40 × 20 bay sheet.
//
// PLAN (schematic, stated on the sheet): three latitude bands × real longitude order, see below.
// Relative geography (north / south band, west → east order) is preserved; distances are not.
//
// DATA → GEOMETRY (per 10-min slot)
//   h          10-min max gust                 1 height unit = GUST_PER_UNIT km/h
//   rot        10-min mean wind direction      the whole cell turns like a vane, long axis into the wind
//   twist      gust factor (gust ÷ mean)       gusty air twists the ruled surface harder
//   topScale   10-min mean speed               top ring flares with sustained wind
//   shift      10-min mean speed + direction   top ring leans downwind
//   thr        district past-hour rainfall     lower threshold → more cyan "radial" rulings when wet
// Every cell's worst frame must fit inside its plan budget (half the distance to its nearest
// neighbour) so walls never intersect, test/hk.test.js checks all 360 frames.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeHkData } from '../src/hk-cells.js';

// The transform itself lives in src/hk-cells.js (pure, shared with the browser live page live/).
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = JSON.parse(readFileSync(path.join(ROOT, 'data', 'hk-weather.json'), 'utf8'));
const data = makeHkData(W);
const { cells } = data;
const n = W.times.length;
const best = Math.round((data.posterFrame / 359) * (n - 1));
writeFileSync(path.join(ROOT, 'data', 'cells-hk.json'), JSON.stringify(data));
console.log(`cells-hk.json: ${cells.length} cells, ${n} slots, poster slot ${W.times[best]} → frame ${data.posterFrame}`);
for (const c of cells)
  console.log(`  ${c.id.padEnd(4)} c=${c.c}  home=${c.home}  E=${c.extent}  r=${c.r}  hmax=${Math.max(...c.series.h)}`);
