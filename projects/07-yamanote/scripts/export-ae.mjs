#!/usr/bin/env node
// export-ae.mjs: the small JSON that jsx/Yamanote_Build.jsx reads to build the tower in
// After Effects. Geometry only, already projected to the 1080 x 1920 comp at the poster
// camera, plus AGGREGATE train counts per 5-minute bucket and per direction.
//
// It deliberately does NOT contain the per-train JR East timetable (runs, train numbers,
// departure times): that stays in the git-ignored data/yamanote.json. The AE train dots are a
// model driven by the bucket counts (see the README).
//
//   node scripts/export-ae.mjs                  # -> data/ae-export.json
//   node scripts/export-ae.mjs --data data/yamanote-model.json

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as G from '../src/geometry.js';
import { prepare, camera, GEO, W, H, FPS, FRAMES, DAY_F0, DAY_F1, PALETTE, zAt, thAt, polar, laneR, roomBox, minutesPerFrame } from '../src/scene.js';
import { inService } from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const get = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
const dataPath = path.resolve(ROOT, get('--data', 'data/yamanote.json'));
const outPath = path.resolve(ROOT, get('--out', 'data/ae-export.json'));

export function buildAeExport(ds) {
  const prep = prepare(ds);
  const P = camera(prep, 0, 'poster', W, H);
  const r1 = (v) => Math.round(v * 10) / 10;
  const xy = (p) => { const q = P(p); return [r1(q[0]), r1(q[1])]; };
  const depth = (p) => P(p)[2];
  const axisDepth = (z) => depth([0, 0, z]);
  const n = prep.n;

  // ---- spiral: deck pieces and lane polylines, split into the half behind the core and the
  // half in front of it (AE has no painter's sort: three layers, back / core / front)
  const pieces = GEO.turns * 48;
  const deck = { back: [], front: [] };
  const lanes = { inner: { back: [], front: [] }, outer: { back: [], front: [] } };
  const edge = { back: [], front: [] };
  const ri = GEO.R - GEO.half, ro = GEO.R + GEO.half;
  let run = null;
  for (let q = 0; q < pieces; q++) {
    const ua = q / pieces, ub = (q + 1) / pieces;
    const ta = thAt(ua), tb = thAt(ub), za = zAt(ua), zb = zAt(ub);
    const mid = polar(GEO.R, (ta + tb) / 2, (za + zb) / 2);
    const side = depth(mid) > axisDepth(mid[2]) ? 'back' : 'front';
    deck[side].push([polar(ri, ta, za), polar(ro, ta, za), polar(ro, tb, zb), polar(ri, tb, zb)].map(xy));
    // contiguous runs of same-side pieces become one open polyline per lane
    if (!run || run.side !== side) {
      run = { side, inner: [xy(polar(laneR('inner'), ta, za))], outer: [xy(polar(laneR('outer'), ta, za))], edge: [xy(polar(ro, ta, za))] };
      lanes.inner[side].push(run.inner); lanes.outer[side].push(run.outer); edge[side].push(run.edge);
    }
    run.inner.push(xy(polar(laneR('inner'), tb, zb)));
    run.outer.push(xy(polar(laneR('outer'), tb, zb)));
    run.edge.push(xy(polar(ro, tb, zb)));
  }
  // whole lanes, foot to crown, as guide paths for the train dots (pointOnPath)
  const guide = {};
  for (const dir of ['inner', 'outer']) {
    const pts = [];
    for (let q = 0; q <= pieces; q++) pts.push(xy(polar(laneR(dir), thAt(q / pieces), zAt(q / pieces))));
    guide[dir] = pts;
  }

  // ---- core lattice (columns, rings, one diagonal per bay) and the spine
  const c = GEO.core;
  const cols = [[-c, -c], [c, -c], [c, c], [-c, c]];
  const core = [];
  const zTop = GEO.top;
  for (let j = 0; j < 4; j++) for (let t = 0; t < GEO.coreBays; t++) {
    const a = cols[j], b = cols[(j + 1) % 4], f = t / GEO.coreBays;
    const x = G.lerp(a[0], b[0], f), y = G.lerp(a[1], b[1], f);
    core.push([xy([x, y, 0]), xy([x, y, zTop])]);
  }
  for (let z = 0; z <= zTop + 1e-6; z += GEO.ringStep * 2) for (let j = 0; j < 4; j++) {
    const a = cols[j], b = cols[(j + 1) % 4];
    core.push([xy([a[0], a[1], z]), xy([b[0], b[1], z])]);
  }
  const spine = [[xy([0, 0, zAt(0)]), xy([0, 0, zAt(1)])]];
  for (const z of [zAt(0), zAt(1)]) spine.push([xy([0, 0, z]), xy(polar(GEO.R, thAt(0), z))]);

  // ---- plinth and the real map of the loop on it
  const ph = GEO.plinth;
  const plinth = [[-ph, -ph], [ph, -ph], [ph, ph], [-ph, ph]].map(([x, y]) => xy([x, y, 0]));
  const map = prep.map.map(([x, y]) => xy([x, y, 0]));

  // ---- stations: position on the spiral, room faces (back walls and floor, then the cut outline)
  const view = [P.M[6], P.M[7], P.M[8]];
  const stations = ds.stations.map((s, i) => {
    const bx = roomBox(prep, i);
    const back = bx.walls.filter(([, , nrm]) => G.dot(nrm, view) >= 0).map(([a, b]) => [bx.B[a], bx.B[b], bx.Tp[b], bx.Tp[a]].map(xy));
    const front = bx.walls.filter(([, , nrm]) => G.dot(nrm, view) < 0).map(([a, b]) => [bx.B[a], bx.B[b], bx.Tp[b], bx.Tp[a]].map(xy));
    const centre = bx.pt((bx.r0 + bx.r1) / 2, 0, (bx.zb + bx.zt) / 2);
    return {
      code: s.code, ja: s.ja, en: s.en, riders: s.riders,
      u: Math.round(prep.u[i] * 1e4) / 1e4,
      point: xy(polar(GEO.R, thAt(prep.u[i]), zAt(prep.u[i]))),
      side: depth(centre) > axisDepth(centre[2]) ? 'back' : 'front',
      floor: bx.B.map(xy), ceiling: bx.Tp.map(xy), backWalls: back, frontWalls: front,
      label: xy(bx.pt(bx.r1, 0, bx.zt + 0.25)),
      dots: prep.rooms[i].dots,
    };
  });

  // ---- aggregate train counts per 5-minute bucket and direction (no individual trains)
  const step = 5, b0 = prep.t0, b1 = prep.t1;
  const buckets = { minutes: step, start: b0, inner: [], outer: [], total: [] };
  const byDir = { inner: ds.runs.filter((r) => r.dir === 'inner'), outer: ds.runs.filter((r) => r.dir === 'outer') };
  for (let t = b0; t <= b1; t += step) {
    const a = inService(byDir.inner, t), o = inService(byDir.outer, t);
    buckets.inner.push(a); buckets.outer.push(o); buckets.total.push(a + o);
  }
  const maxDir = Math.max(...buckets.inner, ...buckets.outer);
  // fixed dot slots per lane, shown in a fixed shuffled order as the count rises
  const rnd = G.rng(707);
  const ranks = Array.from({ length: maxDir }, (_, k) => k);
  for (let k = ranks.length - 1; k > 0; k--) { const j = Math.floor(rnd() * (k + 1)); [ranks[k], ranks[j]] = [ranks[j], ranks[k]]; }
  const lapMin = prep.total; // median inner lap, minutes (sum of median link times)

  const peakI = buckets.total.indexOf(Math.max(...buckets.total));
  return {
    about: 'KINETIC CITY 07 YAMANOTE: geometry for jsx/Yamanote_Build.jsx. Points are comp pixels (1080 x 1920, poster camera, y down). Train counts are aggregates per 5 min and direction; train dots in AE are modelled from them. No per-train timetable.',
    model: prep.model,
    comp: { width: W, height: H, fps: FPS, frames: FRAMES, seconds: FRAMES / FPS },
    clock: { f0: DAY_F0, f1: DAY_F1, minuteStart: prep.t0, minuteEnd: prep.t1, minutesPerFrame: Math.round(minutesPerFrame(prep) * 1e4) / 1e4, first: ds.summary.first, last: ds.summary.last },
    palette: PALETTE,
    plinth, map,
    spiral: { deck, lanes, edge, guide },
    core, spine,
    stations,
    buckets,
    dots: { slots: maxDir, ranks, lapMinutes: lapMin, lapSeconds: Math.round((lapMin / minutesPerFrame(prep) / FPS) * 1000) / 1000 },
    peak: { minute: buckets.start + peakI * step, count: buckets.total[peakI] },
    credit: [
      prep.model ? 'TRAIN COUNTS: MODELLED FROM PUBLISHED-STYLE HEADWAYS' : `TRAIN COUNTS: AGGREGATED FROM JR EAST STATION TIMETABLES, WEEKDAY`,
      `RIDERSHIP: JR EAST FY${ds.sources.ridership.fiscalYear} · STATIONS: WIKIDATA (CC0)`,
    ],
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ae = buildAeExport(JSON.parse(readFileSync(dataPath, 'utf8')));
  const json = JSON.stringify(ae);
  writeFileSync(outPath, json + '\n');
  console.log(`AE export -> ${path.relative(ROOT, outPath)}  (${(json.length / 1024).toFixed(0)} KB, ${ae.stations.length} stations, ${ae.buckets.total.length} buckets, peak ${ae.peak.count})`);
}
