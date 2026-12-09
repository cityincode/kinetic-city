// scene.js: turns (dataset, frame index) into one SVG drawing.
// Pure function of its inputs: no clocks, no Math.random → deterministic frames.
// Shared verbatim by scripts/render.mjs (Node) and index.html (browser).

import * as G from './geometry.js';
import * as S from './svg.js';
import HOUSE from '../../../shared/house-style.json' with { type: 'json' };

export const W = 1920;
export const H = 1080;
export const FPS = 30;
export const FRAMES = 360; // 12 s

// House style "Neon and typhoon" (shared/house-style.json): the drawing sheet becomes night.
// night = ground · paper = linework & type · storm = grid/secondary rulings · cyan = data
// (radial rulings) · magenta = the strongest-gust ribbon of the current 10 min (scarce) ·
// violet = extremes (its gust reading, the signal board, the pressure minimum).
export const PALETTE = { ...HOUSE.palette, ...HOUSE.tints };
const C = PALETTE;
export const FONT_FAMILY = HOUSE.type.latin; // 'JetBrains Mono', render.mjs loads shared/fonts/JetBrainsMono-VF.ttf
const FONT = `'${FONT_FAMILY}', monospace`;
// derived tones (all mixed from house colours; opaque so the painter's occlusion still works)
const T = {
  wall: S.mix(C.night, C.cyan, 0.07),        // occluder fill: a faint cyan wash over night
  wallM: S.mix(C.night, C.magenta, 0.13),    // occluder fill of the strongest-gust ribbon
  par: S.mix(C.night, C.paper, 0.52),        // parallel rulings: thin paper lines
  edge: S.mix(C.night, C.paper, 0.85),       // top edge of a parallel strip
  edgeC: S.mix(C.cyan, C.paper, 0.25),       // top edge of a radial strip
  floor: C.storm,
  grid: S.mix(C.night, C.storm, 0.55),
  gridM: C.storm,
  gridB: C.storm_hi,
  tick: C.storm_hi,
  dim: S.mix(C.night, C.paper, 0.7),         // secondary type (paper at ~70 %)
};
const TRACK = 0.08; // em, house title tracking

export const LAYERS = [
  { name: 'L0_grid', depth: 0.0 },
  { name: 'L1_walls_back', depth: 0.35 },
  { name: 'L2_walls_front', depth: 0.7 },
  { name: 'L3_labels', depth: 1.0 },
];

// One stylesheet instead of thousands of repeated attributes (resvg supports simple class CSS).
const STYLE = `<style>
.f{fill:${T.wall};stroke:${T.wall};stroke-width:.5;stroke-linejoin:round}
.hp{fill:none;stroke:${T.par};stroke-width:.6}
.hc{fill:none;stroke:${C.cyan};stroke-width:.55}
.ep{fill:none;stroke:${T.edge};stroke-width:.9;stroke-linecap:round}
.ec{fill:none;stroke:${T.edgeC};stroke-width:1;stroke-linecap:round}
.eb{fill:none;stroke:${T.floor};stroke-width:.6}
.gl{fill:none;stroke:${T.grid};stroke-width:.5}
.gm{fill:none;stroke:${T.gridM};stroke-width:.75}
.gb{fill:none;stroke:${T.gridB};stroke-width:1.2}
.fp{fill:none;stroke:${C.storm_hi};stroke-width:.6;stroke-dasharray:3 3}
.tk{font-family:${FONT};fill:${T.tick}}
.lb{font-family:${FONT};fill:${C.paper}}
.dm{font-family:${FONT};fill:${T.dim}}
.vi{font-family:${FONT};fill:${C.violet}}
</style>`;

// ------------------------------------------------------------------ dataset preparation
export function prepare(data) {
  const hatch = data.hatch || {};
  const K = hatch.strip || 10;
  const density = hatch.density || 8;
  const cells = data.cells.map((spec, i) => {
    const cell = G.buildCell(spec, data.defaults, data.seed * 1009 + i * 7919 + 1);
    // ruling count ∝ floor perimeter, rounded to whole strips
    let per = 0, prev = cell.floorCurve(0);
    for (let k = 1; k <= 240; k++) {
      const p = cell.floorCurve(k / 240);
      per += Math.hypot(p[0] - prev[0], p[1] - prev[1]);
      prev = p;
    }
    const open = spec.gap ? 1 - (spec.gap[1] - spec.gap[0]) : 1;
    cell.N = Math.max(K * 4, Math.round((per * open * density) / K) * K);
    return cell;
  });
  // growth order: a diagonal wave from the X01/Y01 corner + a little seeded jitter
  const rand = G.rng(data.seed);
  const span = data.grid.nx + data.grid.ny;
  cells.forEach((c) => (c.order = G.clamp((c.c[0] + c.c[1] * 0.9) / span + (rand() - 0.5) * 0.12)));
  const maxH = Math.max(...cells.map((c) => (c.series ? Math.max(...c.series.h) : c.h)));
  const slots = data.clock ? data.clock.times.length : 0;
  // lead[s]: the station with the highest RAW gust reading of 10-min slot s, its tag reads in
  // violet. Exact ties keep the previous holder; missing readings (null) never lead.
  const lead = [];
  if (slots && cells.every((c) => c.series)) {
    const g = (c, s) => (c.read ? c.read.gust[s] ?? -1 : c.series.h[s]);
    let cur = -1;
    for (let s = 0; s < slots; s++) {
      let best = cur < 0 ? 0 : cur;
      cells.forEach((c, i) => { if (g(c, s) > g(cells[best], s)) best = i; });
      lead.push((cur = best));
    }
  }
  // ribbon[s]: the held magenta ribbon (see leadWeight)
  const ribbon = [];
  if (lead.length) {
    let cur = -1, since = 0;
    for (let s = 0; s < slots; s++) {
      // live data: while every station is missing nobody holds the ribbon
      if (cells.every((c) => c.series.dim?.[s])) { ribbon.push(-1); cur = -1; since = 0; continue; }
      let best = 0;
      cells.forEach((c, i) => { if (c.series.h[s] > cells[best].series.h[s]) best = i; });
      if (cur < 0 || (since >= 3 && best !== cur && cells[best].series.h[s] > cells[cur].series.h[s] * 1.05)) { cur = best; since = 0; }
      since++;
      ribbon.push(cur);
    }
  }
  return { data, cells, K, maxH, slots, lead, ribbon, fit: new Map(), tags: new Map() };
}

// 0…1 magenta weight of cell i at fractional slot s. The magenta ribbon is the tallest wall
// (smoothed gust), held: a challenger must be 5 % taller and the holder keeps it ≥ 3 slots
// (30 min), 12 hand-overs in the 24 h instead of ~50 blinks between near-tied stations
// (Tate's Cairn / Cheung Chau trade the raw lead almost every 10 min overnight). The weight
// is the share of ±2 slots held, so a hand-over is a ~10-frame dissolve.
const LEAD_WIN = 2, LEAD_N = 11;
export function leadWeight(prep, i, s) {
  if (!prep.ribbon.length) return 0;
  let w = 0;
  for (let k = 0; k < LEAD_N; k++) {
    const j = Math.round(G.clamp(s - LEAD_WIN + (2 * LEAD_WIN * k) / (LEAD_N - 1), 0, prep.slots - 1));
    w += prep.ribbon[j] === i ? 1 : 0;
  }
  return w / LEAD_N;
}

// ------------------------------------------------------------------ data clock
// Cells with a `series` (generated by scripts/make-hk.mjs from real observations) change shape
// over time. `s` is a fractional 10-min slot index; values are lerped between neighbouring slots
// (angles are pre-unwrapped in the data, so a plain lerp is continuous).
const at = (arr, s) => {
  const i = Math.min(arr.length - 1, Math.floor(s)), j = Math.min(arr.length - 1, i + 1), u = s - Math.floor(s);
  return Array.isArray(arr[i]) ? arr[i].map((v, k) => G.lerp(v, arr[j][k], u)) : G.lerp(arr[i], arr[j], u);
};
export function cellAt(cell, s) {
  const S = cell.series;
  if (!S) return cell;
  const out = { ...cell, h: at(S.h, s), rot: at(S.rot, s), twist: at(S.twist, s), topScale: at(S.topScale, s), shift: at(S.shift, s), thr: at(S.thr, s) };
  if (S.dim) out.dim = at(S.dim, s); // live data: 1 = no reading for this station
  return out;
}
export const slotOf = (prep, frame) => (prep.slots ? G.clamp(frame / (FRAMES - 1)) * (prep.slots - 1) : 0);

// Fixed framing for the whole animation: union of projected bounds over the orbit range,
// so the camera never "breathes" in scale.
export function framing(prep, preset) {
  const key = preset;
  if (prep.fit.has(key)) return prep.fit.get(key);
  const { data, cells } = prep;
  const v = data.view;
  const { nx, ny } = data.grid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const pts = [[-3, -2.5, 0], [nx + 1, -2.5, 0], [nx + 1, ny + 1, 0], [-3, ny + 1, 0]];
  for (const c of cells)
    for (let k = 0; k < 16; k++) {
      if (c.extent) {
        // animated cell: bound it by its plan budget circle at its tallest
        const a = (k / 16) * G.TAU, hm = Math.max(...c.series.h);
        pts.push([c.c[0] + c.extent * Math.cos(a), c.c[1] + c.extent * Math.sin(a), hm]);
      } else {
        const p = c.topCurve(k / 16);
        pts.push([c.c[0] + p[0], c.c[1] + p[1], c.h]);
      }
    }
  for (let a = -0.5; a <= 0.5001; a += 0.1) {
    const P = G.makeProjector({ preset, azimuth: (v.azimuth + v.orbit * a) * G.DEG, s: 1 });
    for (const p of pts) {
      const q = P(p);
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]);
      y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
  }
  const m = v.margin ?? 0.07;
  const availW = W * (1 - 2 * m), availH = H * (1 - 2 * m) - 40;
  const s = Math.min(availW / (x1 - x0), availH / (y1 - y0));
  const out = { s, cx: W / 2 - (s * (x0 + x1)) / 2, cy: H / 2 - 18 - (s * (y0 + y1)) / 2 };
  prep.fit.set(key, out);
  return out;
}

// ------------------------------------------------------------------ timeline
// All motion is a function of t = frame / FPS.
// o.settled: the intro (grid draw-in, walls rising, title fade) counts as finished, for a
// player that loops the data clock after the first pass (live/). Orbit and data are unchanged.
export function timeline(prep, frame, o = {}) {
  const t0 = frame / FPS, T = FRAMES / FPS;
  const t = o.settled ? Math.max(t0, T) : t0;
  const v = prep.data.view, hatch = prep.data.hatch || {};
  const az = o.azimuth ?? v.azimuth + v.orbit * (G.easeInOutCubic(t0 / T) - 0.5);
  const period = hatch.breathPeriod || 6;
  const breath = (o.breath ?? hatch.breath ?? 8) * Math.sin((t0 / period) * G.TAU) * G.smoothstep(0, 2.5, t);
  // with a data clock the 24 h plays across the whole clip, so the walls must be up early
  const live = prep.slots > 0;
  return {
    t, T, az, live,
    slot: slotOf(prep, frame),
    grid: G.clamp(t / (live ? 1.8 : 2.6)),
    title: G.smoothstep(0.3, 1.4, t),
    cellStart: (c) => (live ? 0.5 + c.order * 2.2 : 1.5 + c.order * 4.4),
    cellDur: live ? 2.2 : 3.0,
    breath,
    twistScale: o.twistScale ?? 1,
    sweep: G.lerp(-14, prep.data.grid.nx * 1.6 + 10, t0 / T), // colour-field band position
  };
}

// ------------------------------------------------------------------ frame
// opts: { layer: null | 'L0_grid' | 'L1_walls_back' | 'L2_walls_front' | 'L3_labels',
//         azimuth (deg), twistScale, breath, preset }
export function buildFrame(prep, frame, opts = {}) {
  const { data } = prep;
  const preset = opts.preset || data.view.preset || 'iso30';
  const tl = timeline(prep, frame, opts);
  const fit = framing(prep, preset);
  const P = G.makeProjector({ preset, azimuth: tl.az * G.DEG, ...fit });

  const want = (name) => !opts.layer || opts.layer === name;
  const parts = [STYLE];

  // depth that splits walls into back / front layers: plan centre at mid height
  const split = P([data.grid.nx / 2, data.grid.ny / 2, prep.maxH * 0.4])[2];

  // station tags (with collision lift) are needed by L3 and, to fade plan lettering they cover, by L0
  const tags = want('L0_grid') || want('L3_labels') ? placedTags(prep, P, tl, frame, { ...opts, preset }) : [];
  if (want('L0_grid')) parts.push(gridLayer(prep, P, tl, tags));
  if (want('L1_walls_back') || want('L2_walls_front')) {
    const items = wallItems(prep, P, tl);
    items.sort((a, b) => b.depth - a.depth); // painter: far first
    const back = [], front = [];
    for (const it of items) (it.depth > split ? back : front).push(it.svg);
    if (want('L1_walls_back')) parts.push(S.g({ id: 'L1_walls_back' }, back));
    if (want('L2_walls_front')) parts.push(S.g({ id: 'L2_walls_front' }, front));
  }
  if (want('L3_labels')) parts.push(labelLayer(prep, P, tl, tags));

  const inner = parts.join('');
  return {
    inner,
    svg: S.doc(W, H, inner, { background: opts.layer ? null : C.night }),
  };
}

// ------------------------------------------------------------------ L0: plan grid
function gridLayer(prep, P, tl, tags = []) {
  const { nx, ny } = prep.data.grid;
  const out = [];
  const ext = 0.9; // grid lines overshoot the boundary like drafting construction lines
  const drawLine = (a, b, p, cls) => {
    if (p <= 0) return;
    const A = P(a), B = P(b);
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const e = G.easeInOutCubic(p);
    out.push(S.el('path', {
      d: S.pathD([A, B]), class: cls,
      'stroke-dasharray': `${S.f(L)} ${S.f(L + 2)}`,
      'stroke-dashoffset': S.f(L * (1 - e)),
    }));
  };
  // staggered draw-in: each line has its own window inside the grid phase
  for (let i = 0; i <= nx; i++) {
    const p = G.clamp((tl.grid * 1.7 - (i / nx) * 0.7) / 1.0);
    const cls = i === 0 || i === nx ? 'gb' : i % 5 === 0 ? 'gm' : 'gl';
    drawLine([i, -ext, 0], [i, ny + ext, 0], p, cls);
  }
  for (let j = 0; j <= ny; j++) {
    const p = G.clamp((tl.grid * 1.7 - 0.15 - (j / ny) * 0.55) / 1.0);
    const cls = j === 0 || j === ny ? 'gb' : j % 5 === 0 ? 'gm' : 'gl';
    drawLine([-ext, j, 0], [nx + ext, j, 0], p, cls);
  }

  // tick labels lying flat on the plan (affine text transform built from the projection)
  const fs = 0.42; // world units
  const ux = P.dir([1, 0, 0]), uy = P.dir([0, -1, 0]);
  const flat = (pos, s, right = ux, down = uy) => {
    const q = P(pos);
    return `matrix(${S.f(right[0] * s, 4)} ${S.f(right[1] * s, 4)} ${S.f(down[0] * s, 4)} ${S.f(down[1] * s, 4)} ${S.f(q[0])} ${S.f(q[1])})`;
  };
  const vNegY = P.dir([0, -1, 0]), vNegX = P.dir([-1, 0, 0]);
  for (let i = 0; i < nx; i++) {
    const a = G.smoothstep(0, 0.25, tl.grid * 1.7 - (i / nx) * 0.7 - 0.25);
    if (a <= 0) continue;
    out.push(S.text({ class: 'tk', 'font-size': 1, transform: flat([i + 0.5 + 0.17, -0.3, 0], 0.5, vNegY, vNegX), opacity: S.f(a) },
      'X' + String(i + 1).padStart(2, '0')));
  }
  for (let j = 0; j < ny; j++) {
    const a = G.smoothstep(0, 0.25, tl.grid * 1.7 - 0.15 - (j / ny) * 0.55 - 0.25);
    if (a <= 0) continue;
    out.push(S.text({ class: 'tk', 'font-size': 1, 'text-anchor': 'end', transform: flat([-0.35, j + 0.32, 0], fs), opacity: S.f(a) },
      'Y' + String(j + 1).padStart(2, '0')));
  }

  // dashed plan footprints appear once the grid is down, before the walls rise
  const fpA = G.smoothstep(0.7, 1, tl.grid);
  if (fpA > 0) {
    const fp = [];
    for (const c0 of prep.cells) {
      const c = cellAt(c0, tl.slot);
      const { rulings } = G.sampleRulings(c, 64, 0);
      fp.push(S.pathD(rulings.map((r) => P(r.a)), !c.gap));
    }
    out.push(S.path(fp.join(''), { class: 'fp', opacity: S.f(fpA) }));
  }
  if (tl.live) out.push(placeLayer(prep, P, tl, flat, tags));
  return S.g({ id: 'L0_grid' }, out);
}

// Orientation on the plan: a north arrow and the three latitude bands of the schematic plan
// (see scripts/make-hk.mjs), lettered flat beyond X40 like the grid's own tick labels.
// Where a station tag sits on top of one of these (band label or north arrow), that piece
// fades out in proportion to how much of it is covered, continuous, so it never blinks.
function placeLayer(prep, P, tl, flat, tags = []) {
  const { place } = prep.data;
  const a = G.smoothstep(0.5, 1, tl.grid);
  if (a <= 0 || !place) return '';
  const out = [];
  const { nx, ny } = prep.data.grid;
  const obs = planMarks(prep, P);
  const vis = obs.map((o) => {
    let cover = 0;
    for (const t of tags) cover = Math.max(cover, t.done * overlapFrac(o, t.placed, TAG.pad));
    return S.f(1 - G.smoothstep(0, 0.2, cover));
  });
  (place.bands || []).forEach((b, k) => {
    out.push(S.text({ class: 'tk', 'font-size': 1, 'letter-spacing': 0.08, transform: flat([nx + 0.9, b.y - 0.15, 0], 0.34), opacity: vis[k] }, b.text));
  });
  const nb = [nx + 2.4, ny - 0.6, 0];
  const n0 = P(nb), n1 = P([nb[0], nb[1] + 2.2, 0]), nl = P([nb[0] - 0.42, nb[1] + 1.35, 0]), nr = P([nb[0] + 0.42, nb[1] + 1.35, 0]);
  out.push(S.g({ opacity: vis[vis.length - 1] },
    S.path(S.pathD([n0, n1]) + S.pathD([nl, n1, nr]), { fill: 'none', stroke: C.paper, 'stroke-width': 1 }),
    S.text({ class: 'lb', 'font-size': 1, 'text-anchor': 'middle', transform: flat([nb[0] + 0.25, nb[1] + 2.6, 0], 0.62) }, 'N')));
  return S.g({ opacity: S.f(a) }, out);
}

// fraction of box o covered by box b grown by pad
function overlapFrac(o, b, pad = 0) {
  const w = Math.min(o.x1, b.x1 + pad) - Math.max(o.x0, b.x0 - pad);
  const h = Math.min(o.y1, b.y1 + pad) - Math.max(o.y0, b.y0 - pad);
  return w > 0 && h > 0 ? (w * h) / ((o.x1 - o.x0) * (o.y1 - o.y0)) : 0;
}

// ------------------------------------------------------------------ L1/L2: ruled walls
// Each wall is cut into strips of K rulings × M height bands. A patch = paper-filled quad
// (occluder) + its hatch line segments + its edge curves. Strips from ALL cells are depth-sorted together.
function wallItems(prep, P, tl) {
  const { K } = prep;
  const hatch = prep.data.hatch || {};
  const M = hatch.bands || 4;
  const thr = hatch.radialThreshold ?? 0.6;
  const items = [];
  prep.cells.forEach((cell0, ci) => {
    const g = G.clamp((tl.t - tl.cellStart(cell0)) / tl.cellDur);
    if (g <= 0) return;
    const cell = cellAt(cell0, tl.slot);
    const sign = Math.sign(cell.twist) || 1;
    const twist = (cell.twist * tl.twistScale + tl.breath * sign) * G.DEG;
    const { rulings, closed } = G.sampleRulings(cell, cell.N, twist);
    const n = rulings.length;
    const rot = G.rulingRotation(rulings, closed);
    const rmax = Math.max(...rot) || 1;
    const cthr = cell.thr ?? thr; // live data: district rainfall lowers the threshold → more cyan
    const bandK = tl.live ? 0 : 0.55; // live data: no decorative colour sweep
    // strongest gust of this 10 min → its parallel rulings, fill and top edge turn magenta
    // (inline style beats the class colour; radial/rain rulings stay cyan)
    const wM = tl.live ? leadWeight(prep, ci, tl.slot) : 0;
    const stF = wM > 0 ? `fill:${S.mix(T.wall, T.wallM, wM)};stroke:${S.mix(T.wall, T.wallM, wM)}` : undefined;
    let stP = wM > 0 ? `stroke:${S.mix(T.par, C.magenta, wM)};stroke-width:${S.f(0.6 + 0.15 * wM)}` : undefined;
    let stE = wM > 0 ? `stroke:${S.mix(T.edge, C.magenta, wM)};stroke-width:${S.f(0.9 + 0.5 * wM)}` : undefined;
    // live data, station without a reading: rulings and edges sink towards night (no cyan:
    // its threshold is out of reach), the occluder stays opaque so the painter's sort still works
    const dimK = cell.dim ?? 0;
    if (dimK > 0 && wM <= 0) {
      stP = `stroke:${S.mix(T.par, C.night, 0.6 * dimK)}`;
      stE = `stroke:${S.mix(T.edge, C.night, 0.6 * dimK)}`;
    }

    // per-ruling growth: a rising front that travels around the perimeter
    const spread = 1.1;
    const grow = rulings.map((_, j) => G.easeOutQuart(g * (1 + spread) - spread * (j / n)));
    // per-ruling arrangement: radial (cyan) where the surface rotates fastest,
    // pushed by a travelling colour band; hash dithering feathers the boundary
    const radial = rulings.map((r, j) => {
      const u = r.a[0] + r.a[1] * 0.6;
      const band = Math.exp(-((u - tl.sweep) ** 2) / 14);
      const score = Math.pow(rot[j] / rmax, 1.4) + band * bandK + (G.hash01(ci * 100003 + j) - 0.5) * 0.14;
      return score > cthr;
    });

    const tops = rulings.map((r, j) => P(G.vlerp(r.a, r.b, grow[j])));
    const bots = rulings.map((r) => P(r.a));
    const stripCount = closed ? n / K : Math.ceil((n - 1) / K);
    for (let s = 0; s < stripCount; s++) {
      const i0 = s * K;
      const idx = [];
      for (let k = 0; k <= K; k++) {
        const j = i0 + k;
        if (closed) idx.push(j % n);
        else if (j < n) idx.push(j);
      }
      if (idx.length < 2) continue;
      if (grow[idx[0]] <= 0.002 && grow[idx[idx.length - 1]] <= 0.002) continue;

      // hatch lines: own rulings only (the shared last one belongs to the next strip)
      const own = closed || idx[idx.length - 1] !== n - 1 ? idx.length - 1 : idx.length;
      const iA = idx[0], iB = idx[idx.length - 1];
      let nC = 0;
      for (let k = 0; k < own; k++) if (radial[idx[k]]) nC++;
      const isCyan = nC * 2 > own;

      // Each strip is further cut into M height bands: smaller occluders make the
      // painter's sort far more robust where walls of neighbouring cells interlock.
      // Orthographic projection is affine, so a point a fraction v up a ruling projects
      // to the same fraction v along its projected segment, we can lerp in screen space.
      const at = (j, v) => G.vlerp(bots[j], tops[j], v);
      for (let b = 0; b < M; b++) {
        const v0 = b / M, v1 = (b + 1) / M;
        const poly = idx.map((j) => at(j, v0)).concat(idx.slice().reverse().map((j) => at(j, v1)));
        const pink = [], cyan = [];
        for (let k = 0; k < own; k++) {
          const j = idx[k];
          if (grow[j] <= 0.002) continue;
          if (radial[j]) {
            // radial arrangement: cyan, and twice as dense (an interpolated half-ruling),
            // in high-rotation zones the rulings themselves fan out, the extra lines make it read
            cyan.push([at(j, v0), at(j, v1)]);
            const jn = idx[k + 1];
            if (jn !== undefined && grow[jn] > 0.002) {
              const m0 = G.vlerp(at(j, v0), at(jn, v0), 0.5), m1 = G.vlerp(at(j, v1), at(jn, v1), 0.5);
              cyan.push([m0, m1]);
            }
          } else pink.push([at(j, v0), at(j, v1)]);
        }
        const parts = [S.path(S.pathD(poly, true), { class: 'f', style: stF })];
        if (pink.length) parts.push(S.path(S.segmentsD(pink), { class: 'hp', style: stP }));
        if (cyan.length) parts.push(S.path(S.segmentsD(cyan), { class: 'hc' }));
        if (b === M - 1) parts.push(S.path(S.pathD(idx.map((j) => tops[j])), { class: isCyan ? 'ec' : 'ep', style: isCyan ? undefined : stE }));
        if (b === 0) parts.push(S.path(S.pathD(idx.map((j) => bots[j])), { class: 'eb' }));
        if (!closed && (iA === 0 || iB === n - 1)) {
          const e = iA === 0 ? iA : iB;
          parts.push(S.path(S.pathD([at(e, v0), at(e, v1)]), { class: 'ep', style: stE }));
        }
        // depth of the patch: mean of its four corners
        const depth = (at(iA, v0)[2] + at(iB, v0)[2] + at(iA, v1)[2] + at(iB, v1)[2]) / 4;
        items.push({ depth, svg: parts.join('') });
      }
    }
  });

  return items;
}

// ------------------------------------------------------------------ L3: annotation & sheet
// Type is JetBrains Mono (monospace, advance 0.6 em), so text widths are known exactly,
// that is what the tag collision pass below relies on.
const ADV = 0.6;
const textW = (str, fs, ls = 0) => [...str].length * (ADV * fs + ls);
const TAG = { head: 10.5, sub: 9, headLs: 10.5 * TRACK, subLs: 0.3, pad: 4 };
const AB = { North: 'N', Northeast: 'NE', East: 'E', Southeast: 'SE', South: 'S', Southwest: 'SW', West: 'W', Northwest: 'NW' };

// Content and natural (un-nudged) geometry of every visible station tag at one frame.
export function tagSpecs(prep, P, tl) {
  const slotI = Math.round(tl.slot);
  const specs = [];
  prep.cells.forEach((c0, i) => {
    const done = G.smoothstep(0.85, 1.25, (tl.t - tl.cellStart(c0)) / tl.cellDur);
    if (done <= 0) return;
    const c = cellAt(c0, tl.slot);
    const top = P([c.c[0], c.c[1], c.h]);
    const len = 26 + 26 * done;
    let head = c.id, sub = [`+${(c.h * 1.2).toFixed(1)}M  τ${Math.round(c.twist)}°`, '', ''];
    if (c.read) {
      const R = c.read, n = (x, w) => (x == null ? 'n/a' : String(x)).toUpperCase().padStart(w);
      head = c.name.toUpperCase();
      // gust · mean direction & speed · district rain, fixed-width fields (mono), so a tag
      // keeps its width from slot to slot and the layout below doesn't twitch
      const dir = (AB[R.dir[slotI]] ?? R.dir[slotI] ?? '–').toUpperCase();
      const rain = R.rain[slotI] == null ? ' N/A' : `${n(R.rain[slotI], 2)}MM`; // live: no bulletin yet
      sub = ['', n(R.gust[slotI], 3), ` KM/H  ${dir.padEnd(2)} ${n(R.mean[slotI], 3)}  ${rain}`];
    }
    const sx = c.callout === 'left' ? -1 : 1, tx = top[0] + 13 * sx;
    const w = Math.max(textW(head, TAG.head, TAG.headLs), textW(sub.join(''), TAG.sub, TAG.subLs));
    const x0 = sx > 0 ? tx - 3 : tx - w - 3;
    const hy = top[1] - len - 8;
    // placement rank: screen depth of the floor centre (front walls' tags are placed first,
    // tags of walls behind them lift), tied to the plan, so it doesn't swap as gusts change
    const rank = P([c.c[0], c.c[1], 0])[1];
    specs.push({ i, c, done, top, len, head, sub, sx, tx, rank, box: { x0, x1: x0 + w + 6, y0: hy - TAG.head * 0.8 - 2, y1: hy + 12 + 3 } });
  });
  return specs;
}

// Plan lettering a tag may cover: the flat band labels and the north arrow (same world
// positions as placeLayer), as screen-space boxes of their projected corners. Tags don't
// dodge these (jumping a tag over a fixed mark looks worse than it helps); placeLayer fades
// whichever mark a tag currently sits on.
function planMarks(prep, P) {
  const { place } = prep.data;
  if (!place) return [];
  const { nx, ny } = prep.data.grid;
  const box = (pts) => {
    const q = pts.map((p) => P([p[0], p[1], 0]));
    const xs = q.map((v) => v[0]), ys = q.map((v) => v[1]);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  };
  const out = (place.bands || []).map((b) => {
    const x0 = nx + 0.9, y0 = b.y - 0.15, L = b.text.length * (ADV + 0.08) * 0.34;
    return box([[x0, y0 - 0.08], [x0 + L, y0 - 0.08], [x0, y0 + 0.28], [x0 + L, y0 + 0.28]]);
  });
  const nb = [nx + 2.4, ny - 0.6];
  out.push(box([[nb[0] - 0.5, nb[1]], [nb[0] + 0.6, nb[1]], [nb[0] - 0.5, nb[1] + 2.9], [nb[0] + 0.6, nb[1] + 2.9]]));
  return out;
}

// Greedy vertical nudge: tags are placed front-to-back (nearest wall first, ties by index);
// a tag that overlaps an already-placed one is lifted just clear of it, and its leader lengthens.
function nudgeRaw(specs) {
  const order = [...specs].sort((a, b) => b.rank - a.rank || a.i - b.i);
  const placed = [], dy = new Map(), pad = TAG.pad;
  for (const s of order) {
    const b = s.box;
    let d = 0;
    for (let it = 0; it < 32; it++) {
      let moved = false;
      for (const p of placed)
        if (b.x0 < p.x1 + pad && b.x1 + pad > p.x0 && b.y0 - d < p.y1 + pad && b.y1 - d + pad > p.y0) {
          d = b.y1 - p.y0 + pad;
          moved = true;
        }
      if (!moved) break;
    }
    dy.set(s.i, d);
    placed.push({ x0: b.x0, x1: b.x1, y0: b.y0 - d, y1: b.y1 - d });
  }
  return dy;
}

// Per-frame nudges are a pure function of the frame. To keep them from flickering when an
// overlap comes and goes between 10-min slots, each tag's lift is (1) dilated: the max over
// ±12 frames of the raw lift, held flat for ±4 frames and tapering linearly beyond, then
// (2) box-averaged over ±4 frames. The plateau makes the result ≥ the raw lift at every
// frame (no overlap is left unresolved), the taper and average turn pops into ~0.3 s glides.
const TAG_HOLD = 4, TAG_FALL = 8;
export function tagOffsets(prep, frame, opts) {
  const fit = framing(prep, opts.preset);
  const raw = (f) => {
    const key = `${f}|${opts.azimuth ?? ''}|${opts.preset}|${opts.settled ? 1 : 0}`;
    let m = prep.tags.get(key);
    if (!m) {
      const tl = timeline(prep, f, opts);
      const P = G.makeProjector({ preset: opts.preset, azimuth: tl.az * G.DEG, ...fit });
      m = nudgeRaw(tagSpecs(prep, P, tl));
      if (prep.tags.size > 4000) prep.tags.clear();
      prep.tags.set(key, m);
    }
    return m;
  };
  const clampF = (f) => Math.max(0, Math.min(FRAMES - 1, f));
  const R = TAG_HOLD + TAG_FALL;
  const dilated = (f) => {
    const m = new Map();
    for (let k = -R; k <= R; k++) {
      const w = Math.abs(k) <= TAG_HOLD ? 1 : 1 - (Math.abs(k) - TAG_HOLD) / (TAG_FALL + 1);
      for (const [i, d] of raw(clampF(f + k))) m.set(i, Math.max(m.get(i) ?? 0, d * w));
    }
    return m;
  };
  const out = new Map(), n = 2 * TAG_HOLD + 1;
  for (let k = -TAG_HOLD; k <= TAG_HOLD; k++)
    for (const [i, d] of dilated(clampF(frame + k))) out.set(i, (out.get(i) ?? 0) + d / n);
  return out;
}

// Tags for this frame with their smoothed lift applied: { ...spec, lift, placed: box }.
function placedTags(prep, P, tl, frame, opts) {
  const off = tagOffsets(prep, frame, opts);
  return tagSpecs(prep, P, tl).map((s) => {
    const lift = off.get(s.i) ?? 0;
    return { ...s, lift, placed: { x0: s.box.x0, x1: s.box.x1, y0: s.box.y0 - lift, y1: s.box.y1 - lift } };
  });
}

function labelLayer(prep, P, tl, tags) {
  const out = [];
  const a = tl.title;
  // sheet border
  out.push(S.rect(26, 26, W - 52, H - 52, { fill: 'none', stroke: C.storm, 'stroke-width': 0.8, opacity: S.f(a) }));
  out.push(S.rect(32, 32, W - 64, H - 64, { fill: 'none', stroke: C.storm, 'stroke-width': 0.35, opacity: S.f(a * 0.8) }));

  // station tags: leader from the highest point of each finished cell, lifted clear of
  // neighbouring tags. Live data: the actual readings for the current 10-min slot (no smoothing);
  // the strongest-gust station's gust reads in violet.
  for (const s of tags) {
    const { top, sx, tx } = s;
    const len = s.len + s.lift;
    const anc = sx < 0 ? 'end' : 'start';
    const si = Math.round(tl.slot);
    const hot = tl.live && prep.lead[si] === s.i && (!s.c.read || s.c.read.gust[si] != null); // same slot as the reading shown
    const [pre, gust, post] = s.sub;
    const b = s.placed;
    out.push(S.el('g', { opacity: S.f(s.done * 0.95 * (1 - 0.4 * (s.c.dim ?? 0))) },
      // night plate behind the type so it reads over dense hatching
      S.rect(S.f(b.x0), S.f(b.y0), S.f(b.x1 - b.x0), S.f(b.y1 - b.y0), { fill: C.night, opacity: 0.72 }),
      S.path(S.pathD([[top[0], top[1] - 6], [top[0], top[1] - len], [top[0] + 10 * sx, top[1] - len - 8]]), { fill: 'none', stroke: T.dim, 'stroke-width': 0.6 }),
      S.el('circle', { cx: S.f(top[0]), cy: S.f(top[1] - 6), r: 1.6, fill: hot ? C.magenta : C.paper }),
      S.text({ class: 'lb', x: S.f(tx), y: S.f(top[1] - len - 8), 'font-size': TAG.head, 'letter-spacing': S.f(TAG.headLs), 'text-anchor': anc }, s.head),
      `<text class="dm" x="${S.f(tx)}" y="${S.f(top[1] - len + 4)}" font-size="${TAG.sub}" letter-spacing="${TAG.subLs}" text-anchor="${anc}" xml:space="preserve">` +
        `${S.esc(pre)}<tspan class="${hot ? 'vi' : 'dm'}">${S.esc(gust)}</tspan>${S.esc(post)}</text>`,
    ));
  }

  // height datum beyond the X-max/Y01 corner. Live data: heights are gust speed (grid.gustPerUnit km/h per unit).
  const datA = G.smoothstep(1.2, 2.4, tl.t);
  if (datA > 0) {
    const base = [prep.data.grid.nx + 1.8, -1.2, 0];
    const lv = Math.ceil(prep.maxH);
    const A = P(base), B = P([base[0], base[1], lv * datA]);
    const d = [S.path(S.pathD([A, B]), { fill: 'none', stroke: C.paper, 'stroke-width': 0.9 })];
    for (let z = 0; z <= lv * datA + 1e-6; z += 1) {
      const q = P([base[0], base[1], z]);
      const major = z % 2 === 0;
      d.push(S.path(S.pathD([[q[0] + (major ? 5 : 3), q[1]], [q[0], q[1]]]), { fill: 'none', stroke: C.paper, 'stroke-width': 0.7 }));
      if (major) d.push(S.text({ class: 'dm', x: S.f(q[0] + 7), y: S.f(q[1] + 3), 'font-size': 9 }, tl.live ? `${z * prep.data.grid.gustPerUnit} KM/H` : `+${(z * 1.2).toFixed(1)}M`));
    }
    if (tl.live) d.push(S.text({ class: 'tk', x: S.f(B[0]), y: S.f(B[1] - 12), 'font-size': 8.5, 'letter-spacing': 0.7, 'text-anchor': 'middle' }, 'HEIGHT = 10-MIN MAX GUST'));
    out.push(S.g({ opacity: S.f(datA) }, d));
  }
  if (tl.live) out.push(readout(prep, tl, a));

  // axis gizmo bottom-left
  const gx = 110, gy = H - (tl.live ? 150 : 110);
  const axes = [[[1, 0, 0], 'X'], [[0, 1, 0], 'Y'], [[0, 0, 1], 'Z']];
  const gz = [];
  for (const [v, name] of axes) {
    const dir = P.dir(v);
    const L = 46 / P.s;
    const e = [gx + dir[0] * L, gy + dir[1] * L];
    gz.push(S.path(S.pathD([[gx, gy], e]), { fill: 'none', stroke: C.paper, 'stroke-width': 0.9 }));
    gz.push(S.text({ class: 'lb', x: S.f(e[0] + (e[0] - gx) * 0.25), y: S.f(e[1] + (e[1] - gy) * 0.25 + 3), 'font-size': 10, 'text-anchor': 'middle' }, name));
  }
  gz.push(S.text({ class: 'tk', x: gx - 48, y: gy + 40, 'font-size': 9, 'letter-spacing': 0.6 }, tl.live ? `AZ ${tl.az.toFixed(1)}°   ${prep.data.place.schematic}` : `AZ ${tl.az.toFixed(1)}°   TW ${tl.breath >= 0 ? '+' : ''}${tl.breath.toFixed(1)}°`));
  // data credit: house rule, uppercase, small, paper at 70 %, bottom-left
  if (tl.live && prep.data.credit) gz.push(S.text({ class: 'dm', x: gx - 48, y: H - 50, 'font-size': 11, 'letter-spacing': 0.3 }, prep.data.credit.toUpperCase()));
  out.push(S.g({ opacity: S.f(a) }, gz));

  // legend box (bottom-right) with real hatch swatches
  const rows = tl.live ? 3 : 2;
  const lx = W - 328, ly = H - 104 - 40 * rows - 12;
  const sw = (x, y, cls, fan, st = {}) => {
    const segs = [];
    // parallel: evenly spaced verticals; radial: twice as dense, fanning like twisted rulings
    const n = fan ? 44 : 22, cx = x + 24.2;
    for (let i = 0; i <= n; i++) {
      const X = x + (i * 48.4) / n;
      segs.push([[X, y + 26], [fan ? cx + (X - cx) * 0.35 : X, y]]);
    }
    return [S.rect(x - 1, y - 1, 50.4, 28, { fill: st.fill ?? T.wall, stroke: st.edge ?? (cls === 'hc' ? T.edgeC : T.edge), 'stroke-width': 0.6 }),
      S.path(S.segmentsD(segs), { class: cls, style: st.line })];
  };
  const row = (k, swatch, title, note) => [
    swatch(lx + 14, ly + 12 + 40 * k),
    S.text({ class: 'lb', x: lx + 78, y: ly + 30 + 40 * k, 'font-size': 10.5, 'letter-spacing': S.f(10.5 * TRACK) }, title),
    tl.live && S.text({ class: 'dm', x: lx + 78, y: ly + 42 + 40 * k, 'font-size': 8.5, 'letter-spacing': 0.3 }, note),
  ];
  out.push(S.g({ opacity: S.f(a) },
    S.rect(lx, ly, 280, 12 + 40 * rows, { fill: C.night_lo, stroke: C.storm, 'stroke-width': 0.6 }),
    row(0, (x, y) => sw(x, y, 'hc', true), 'RADIAL ARRANGEMENT', 'GUSTY, TWISTING AIR · HEAVY RAIN'),
    row(1, (x, y) => sw(x, y, 'hp', false), 'PARALLEL ARRANGEMENT', 'STEADY WIND · DRY'),
    tl.live && row(2, (x, y) => sw(x, y, 'hp', false, { fill: T.wallM, edge: C.magenta, line: `stroke:${C.magenta};stroke-width:.75` }),
      'STRONGEST GUST NOW', 'TALLEST WALL · TOP READING IN VIOLET'),
  ));

  // title block
  const tx = W - 48, ty = H - 70;
  const name = (prep.data.name || 'TRUSSWALL ARRANGEMENT').toUpperCase();
  const brand = (prep.data.brand || 'KINETIC CITY').toUpperCase();
  out.push(S.g({ opacity: S.f(a) },
    S.path(S.pathD([[W - 520, ty - 22], [W - 48, ty - 22]]), { fill: 'none', stroke: C.storm_hi, 'stroke-width': 0.6 }),
    S.text({ class: 'lb', x: tx, y: ty, 'text-anchor': 'end', 'font-size': 17, 'letter-spacing': S.f(17 * TRACK) }, prep.data.title ? prep.data.title.toUpperCase() : `${name}, AXONOMETRIC`),
    S.text({ class: 'tk', x: tx, y: ty + 20, 'font-size': 10, 'text-anchor': 'end', 'letter-spacing': 0.8 },
      tl.live
        ? `${brand} · CH.04 · ${prep.cells.length} HKO ANEMOMETERS · ${prep.cells.reduce((s, c) => s + c.N, 0)} RULINGS · ${prep.data.grid.nx}×${prep.data.grid.ny} BAYS`
        : `${brand} · CH.04 · ${prep.cells.length} CELLS · ${prep.cells.reduce((s, c) => s + c.N, 0)} RULINGS · ${prep.data.grid.nx}×${prep.data.grid.ny} BAYS`),
  ));
  return S.g({ id: 'L3_labels' }, out);
}

// ------------------------------------------------------------------ live-data readout
// Clock top-left: time, an violet typhoon-signal board, HKO pressure, and a 24 h hairline
// track (cyan = pressure, violet dot = its minimum) with a paper tick at the current slot.
// Optional clock fields (live/ uses them; the archive build leaves them out):
//   label       replaces 'SUPER TYPHOON SAOLA' in the subtitle
//   board       { title, big, lines[], hot } replaces the per-slot signal board
//   rangeLabel  replaces '12:00 → 12:00' under the trace
// Pressure may contain nulls (live window): the trace breaks there and the reading says N/A.
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function readout(prep, tl, a) {
  const { clock } = prep.data;
  const n = clock.times.length, i = Math.round(tl.slot);
  const T0 = clock.times[i];
  const x0 = 62, y0 = 84;
  const sig = clock.signal[i];
  const tw = 300, ty = y0 + 32;
  const p0 = clock.pressure[i];
  const out = [
    `<text class="lb" x="${x0}" y="${y0}" font-size="22" letter-spacing="${S.f(22 * TRACK)}">${T0.slice(8, 10)}:${T0.slice(10, 12)}<tspan class="dm" dx="10" font-size="11" letter-spacing="${S.f(11 * TRACK)}">HKT · ${+T0.slice(6, 8)} ${MON[+T0.slice(4, 6) - 1]} ${T0.slice(0, 4)}</tspan></text>`,
    S.text({ class: 'tk', x: x0, y: y0 + 18, 'font-size': 9.5, 'letter-spacing': 0.8 },
      `${clock.label ?? 'SUPER TYPHOON SAOLA'} · HKO MSLP ${p0 == null ? 'N/A' : p0.toFixed(1)} HPA`),
  ];
  // signal board (violet): the tropical cyclone signal in force per the latest HKO bulletin,
  // or (clock.board) a caller-supplied board, e.g. the warnings in force now
  const bx = x0 + tw + 28, by = y0 - 26, bh = 66;
  if (clock.board) {
    const B = clock.board, lines = B.lines || [];
    const fsL = 9, lsL = 0.6;
    const wText = Math.max(textW(B.title || '', 8.5, 0.8), ...lines.map((l) => textW(l, fsL, lsL)), B.big ? textW(B.big, 32) : 0);
    const bw = Math.max(78, Math.ceil(wText + 20));
    const cls = B.hot ? 'vi' : 'tk';
    out.push(S.rect(bx, by, bw, bh, { fill: C.night_lo, stroke: B.hot ? C.violet : C.storm, 'stroke-width': 1.2 }));
    out.push(S.text({ class: cls, x: bx + bw / 2, y: by + 14, 'font-size': 8.5, 'letter-spacing': 0.8, 'text-anchor': 'middle' }, B.title || ''));
    if (B.big) out.push(S.text({ class: cls, x: bx + bw / 2, y: by + 50, 'font-size': 32, 'text-anchor': 'middle' }, B.big));
    else {
      const y1 = by + 14 + (bh - 14) / 2 - ((lines.length - 1) * 12) / 2 + 3;
      lines.forEach((l, k) => out.push(S.text({ class: B.hot ? 'vi' : 'dm', x: bx + bw / 2, y: S.f(y1 + k * 12), 'font-size': fsL, 'letter-spacing': lsL, 'text-anchor': 'middle' }, l)));
    }
  } else {
    const bw = 78;
    out.push(S.rect(bx, by, bw, bh, { fill: C.night_lo, stroke: sig ? C.violet : C.storm, 'stroke-width': 1.2 }));
    out.push(S.text({ class: sig ? 'vi' : 'tk', x: bx + bw / 2, y: by + 14, 'font-size': 8.5, 'letter-spacing': 0.8, 'text-anchor': 'middle' }, 'SIGNAL'));
    out.push(S.text({ class: sig ? 'vi' : 'tk', x: bx + bw / 2, y: by + 50, 'font-size': 32, 'text-anchor': 'middle' }, sig ? `${sig}` : '–'));
  }

  // axis ticks every 3 h (18 slots), major every 12 h: for a 145-slot window this is 0…24 h
  const N1 = Math.max(1, n - 1);
  const segs = [[[x0, ty], [x0 + tw, ty]]];
  for (let k = 0; k < n; k += 18) segs.push([[x0 + (k / N1) * tw, ty - (k % 72 ? 2 : 4)], [x0 + (k / N1) * tw, ty + (k % 72 ? 2 : 4)]]);
  out.push(S.path(S.segmentsD(segs), { fill: 'none', stroke: C.storm_hi, 'stroke-width': 0.6 }));
  // pressure trace (cyan hairline, inverted: down = low) and its minimum in violet
  const real = clock.pressure.filter((p) => p != null);
  const range = clock.rangeLabel ?? '12:00 → 12:00';
  let note = `${range} · NO PRESSURE READINGS YET`;
  if (real.length) {
    const pmin = Math.min(...real), pmax = Math.max(...real);
    const px = (k) => x0 + (k / N1) * tw, py = (p) => ty + 6 + (pmax > pmin ? (pmax - p) / (pmax - pmin) : 0.5) * 18;
    const runs = [];
    let cur = [];
    clock.pressure.forEach((p, k) => {
      if (p == null) { if (cur.length) runs.push(cur); cur = []; } else cur.push([px(k), py(p)]);
    });
    if (cur.length) runs.push(cur);
    const d = runs.map((r) => (r.length > 1 ? S.pathD(r) : S.pathD([[r[0][0] - 1, r[0][1]], [r[0][0] + 1, r[0][1]]]))).join('');
    out.push(S.path(d, { fill: 'none', stroke: C.cyan, 'stroke-width': 0.7 }));
    const kmin = clock.pressure.indexOf(pmin);
    out.push(S.el('circle', { cx: S.f(px(kmin)), cy: S.f(py(pmin)), r: 2.2, fill: C.violet }));
    out.push(S.text({ class: 'vi', x: S.f(px(kmin)), y: S.f(py(pmin) + 12), 'font-size': 8, 'text-anchor': 'middle' }, `MIN ${pmin.toFixed(1)}`));
    note = pmax > pmin ? `${range} · CYAN = HKO PRESSURE ${pmin.toFixed(0)}–${pmax.toFixed(0)} HPA` : `${range} · CYAN = HKO PRESSURE ${pmin.toFixed(1)} HPA`;
  }
  const xp = x0 + (tl.slot / N1) * tw;
  out.push(S.path(`M${S.f(xp)} ${ty - 6}L${S.f(xp)} ${ty + 26}`, { fill: 'none', stroke: C.paper, 'stroke-width': 1 }));
  out.push(S.text({ class: 'tk', x: x0, y: ty + 50, 'font-size': 8, 'letter-spacing': 0.6 }, note));
  return S.g({ opacity: S.f(a) }, out);
}
