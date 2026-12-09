#!/usr/bin/env node
// make-hk.mjs — data/hk-weather.json (real HKO observations) → data/cells-hk.json (the
// ordinary cells.json format the renderer reads, plus per-cell time series and a clock).
//
//   node scripts/make-hk.mjs
//
// One cell = one HKO anemometer around Victoria Harbour, drawn in the chapter's original
// trusswall language on the same 40 × 20 bay sheet.
//
// PLAN (schematic, stated on the sheet): three latitude bands × real longitude order — see below.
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
// neighbour) so walls never intersect — test/hk.test.js checks all 360 frames.

import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import * as G from '../src/geometry.js';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = JSON.parse(readFileSync(path.join(ROOT, 'data', 'hk-weather.json'), 'utf8'));

const NX = 40, NY = 20;
const MIN_GAP = 6.9; // bays between neighbouring cell centres after relaxation
const GUST_PER_UNIT = 22; // km/h per height unit
const r3 = (v) => Math.round(v * 1000) / 1000;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const n = W.times.length;

// ---- plan: a schematic, like a transit diagram. The stations span ~28 × 24 km but the ones
// around Central sit < 2 km apart, so a true-scale plan would crush them. Instead:
//   rows    three latitude bands (north ≥ 22.30°N: Kowloon / NT · 22.26–22.30°N: the harbour
//           shores · south < 22.26°N: south side & outlying islands); +Y stays north, and within
//           a band a small Y offset follows the real latitude
//   columns real longitude, linearly mapped across the sheet, then relaxed in 1-D so walls keep
//           ≥ MIN_GAP bays apart — the west→east order inside each band is preserved exactly
const BANDS = [
  { name: 'S · ISLANDS', y: 3.7, test: (lat) => lat < 22.26 },
  { name: 'HARBOUR', y: 10.1, test: (lat) => lat >= 22.26 && lat < 22.30 },
  { name: 'N · KOWLOON / NT', y: 16.5, test: (lat) => lat >= 22.30 },
];
const lons = W.stations.map((s) => s.lon);
const LON0 = Math.min(...lons), LON1 = Math.max(...lons);
const lonX = (lon) => 4.2 + ((lon - LON0) / (LON1 - LON0)) * (NX - 8.4);
const home = W.stations.map((s) => [lonX(s.lon), 0]);
const pos = W.stations.map(() => [0, 0]);
for (const B of BANDS) {
  const idx = W.stations.map((s, i) => i).filter((i) => B.test(W.stations[i].lat)).sort((i, j) => W.stations[i].lon - W.stations[j].lon);
  const lats = idx.map((i) => W.stations[i].lat), la0 = Math.min(...lats), la1 = Math.max(...lats);
  const xs = idx.map((i) => home[i][0]);
  for (let it = 0; it < 400; it++) {
    for (let k = 1; k < xs.length; k++) {
      const d = xs[k] - xs[k - 1];
      if (d < MIN_GAP) { xs[k - 1] -= (MIN_GAP - d) / 2; xs[k] += (MIN_GAP - d) / 2; }
    }
    for (let k = 0; k < xs.length; k++) xs[k] = clamp(xs[k], 3.6, NX - 3.6);
  }
  idx.forEach((i, k) => {
    const dy = la1 > la0 ? ((W.stations[i].lat - la0) / (la1 - la0) - 0.5) * 0.5 : 0;
    pos[i] = [xs[k], B.y + dy];
    home[i][1] = B.y;
  });
}

const stations = W.stations.map((s, i) => ({ ...s, c: pos[i] }));
for (const s of stations) {
  let e = 3.4;
  for (const o of stations) if (o !== s) e = Math.min(e, Math.hypot(o.c[0] - s.c[0], o.c[1] - s.c[1]) / 2 - 0.12);
  s.extent = e;
}

// ---- helpers
function fill(arr) {
  const out = arr.slice();
  const idx = out.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  if (!idx.length) return out.map(() => 0);
  for (let i = 0; i < n; i++) {
    if (out[i] != null) continue;
    const a = [...idx].reverse().find((j) => j < i), b = idx.find((j) => j > i);
    out[i] = a === undefined ? out[b] : b === undefined ? out[a] : out[a] + ((out[b] - out[a]) * (i - a)) / (b - a);
  }
  return out;
}
const smooth = (a) => a.map((v, i) => (a[Math.max(0, i - 1)] + 2 * v + a[Math.min(n - 1, i + 1)]) / 4);
const bulletinAt = (T) => {
  let b = null;
  for (const x of W.rainBulletins) if (x.issued <= T) b = x;
  return b;
};

const DEFAULTS = { shape: 'superellipse', exp: 2.6, topExp: 1.15, topRot: 45, flare: 1.25, noise: 0.05, shift: [0, 0], rot: 0 };
const allMean = Math.max(...stations.flatMap((s) => W.wind[s.id].map((w) => w?.mean ?? 0)));
const ISLAND = new Set(['GI', 'PC', 'CC', 'LI', 'WGL']); // offshore stations → open (C-shaped) ribbons
// a little formal variety, as in the first-batch sheet (shape is not data)
const SHAPES = [
  { exp: 2.6 }, { shape: 'catmull' }, { exp: 4.0, topExp: 2.2 }, { exp: 3.4 }, { exp: 2.2, topExp: 3.6 },
];

const cells = stations.map((s, i) => {
  const raw = W.wind[s.id];
  const gust = fill(raw.map((w) => w?.gust ?? null));
  const mean = fill(raw.map((w) => w?.mean ?? null));
  const brg = [];
  let prev = raw.find((w) => w?.bearing != null)?.bearing ?? 0, acc = prev;
  for (const w of raw) {
    if (w?.bearing != null) {
      const d = ((w.bearing - prev + 540) % 360) - 180;
      acc += d;
      prev = w.bearing;
    }
    brg.push(acc);
  }
  const rain = W.times.map((T) => bulletinAt(T)?.rain?.[s.district] ?? 0);

  const E = s.extent;
  const gs = smooth(gust), mS = smooth(mean), bs = smooth(brg);
  const sign = i % 2 ? -1 : 1;
  const series = { h: [], rot: [], twist: [], topScale: [], shift: [], thr: [] };
  for (let t = 0; t < n; t++) {
    const m = mS[t];
    const G = m > 4 ? gs[t] / m : 1.6;
    series.h.push(r3(Math.max(0.6, gs[t] / GUST_PER_UNIT)));
    series.rot.push(r3(90 - bs[t])); // plan angle of the "from" bearing (+Y = north, +X = east)
    series.twist.push(r3(sign * clamp(16 + (G - 1) * 40, 14, 64)));
    series.topScale.push(r3(1 + 0.25 * (m / allMean)));
    const lean = 0.12 * E * (m / allMean), down = ((bs[t] + 180) * Math.PI) / 180;
    series.shift.push([r3(Math.sin(down) * lean), r3(Math.cos(down) * lean)]);
    series.thr.push(r3(0.82 - 0.28 * clamp(rain[t] / 30, 0, 1)));
  }
  const flare = 1.25;
  const look = SHAPES[(i * 3) % SHAPES.length];
  // floor radius: the largest r whose widest frame (any rotation, flare, lean) stays inside E.
  // Bisection on the actual sampled geometry — same builder and seed as the renderer.
  const seed = 852 * 1009 + i * 7919 + 1; // = prepare()'s per-cell seed
  const fits = (r) => {
    const cell = G.buildCell({ ...look, c: [0, 0], r: [r, r * 0.86], flare, h: 1, twist: 0 }, DEFAULTS, seed);
    for (let t = 0; t < n; t++) {
      const { rulings } = G.sampleRulings({ ...cell, rot: series.rot[t], topScale: series.topScale[t], shift: series.shift[t] }, 96, series.twist[t] * G.DEG);
      for (const { a, b } of rulings) if (Math.hypot(a[0], a[1]) > E * 0.97 || Math.hypot(b[0], b[1]) > E * 0.97) return false;
    }
    return true;
  };
  let lo = 0.3, hi = E;
  for (let k = 0; k < 22; k++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
  const r = lo;
  return {
    id: s.id,
    name: s.name,
    district: s.district,
    ...look,
    c: [r3(s.c[0]), r3(s.c[1])],
    home: home[i].map(r3),
    r: [r3(r), r3(r * 0.86)],
    extent: r3(E),
    flare,
    ...(ISLAND.has(s.id) ? { gap: [0.44, 0.56] } : {}),
    h: series.h[0], twist: series.twist[0], rot: series.rot[0],
    series,
    read: {
      gust: raw.map((w) => w?.gust ?? null),
      mean: raw.map((w) => w?.mean ?? null),
      dir: raw.map((w) => w?.dir ?? null),
      rain,
    },
  };
});

let best = 0, bestV = -1;
for (let t = 0; t < n; t++) {
  const v = cells.reduce((s, c) => s + (c.read.gust[t] ?? 0), 0);
  if (v > bestV) { bestV = v; best = t; }
}
const FRAMES = 360;
const data = {
  name: 'Saola · Victoria Harbour',
  seed: 852,
  grid: { nx: NX, ny: NY, gustPerUnit: GUST_PER_UNIT, schematic: true, north: [0, 1] },
  view: { preset: 'iso30', azimuth: 24, orbit: 25, margin: 0.07 },
  hatch: { density: 20, strip: 5, bands: 6, radialThreshold: 0.7, breath: 0, breathPeriod: 6 },
  defaults: DEFAULTS,
  place: {
    schematic: 'SCHEMATIC PLAN · 3 LATITUDE BANDS · WEST→EAST ORDER KEPT · +Y = NORTH',
    bands: BANDS.map((b) => ({ text: b.name, y: b.y })),
  },
  clock: {
    times: W.times,
    pressure: fill(W.pressure).map((v) => Math.round(v * 10) / 10),
    signal: W.times.map((T) => bulletinAt(T)?.signal ?? null),
  },
  posterFrame: Math.round((best / (n - 1)) * (FRAMES - 1)),
  credit: 'DATA: HONG KONG OBSERVATORY / DATA.GOV.HK HISTORICAL ARCHIVE · 10-MIN WIND, MSLP, HOURLY DISTRICT RAINFALL · 1–2 SEP 2023',
  cells,
};
writeFileSync(path.join(ROOT, 'data', 'cells-hk.json'), JSON.stringify(data));
console.log(`cells-hk.json: ${cells.length} cells, ${n} slots, poster slot ${W.times[best]} → frame ${data.posterFrame}`);
for (const c of cells)
  console.log(`  ${c.id.padEnd(4)} c=${c.c}  home=${c.home}  E=${c.extent}  r=${c.r}  hmax=${Math.max(...c.series.h)}`);
