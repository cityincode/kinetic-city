// scene.js — turns (dataset, frame index) into one SVG drawing.
// Pure function of its inputs: no clocks, no Math.random → deterministic frames.
// Shared verbatim by scripts/render.mjs (Node) and index.html (browser).

import * as G from './geometry.js';
import * as S from './svg.js';

export const W = 1920;
export const H = 1080;
export const FPS = 30;
export const FRAMES = 360; // 12 s

export const PALETTE = {
  paper: '#F4F1EA',
  ink: '#111111',
  pink: '#E7A1C3',
  cyan: '#6FD3F0',
  grid: '#B9B9B9',
};
const PINK_EDGE = S.mix(PALETTE.pink, PALETTE.ink, 0.42);
const CYAN_EDGE = S.mix(PALETTE.cyan, '#0b3550', 0.5);
const FONT = 'Arial, Helvetica, sans-serif';

export const LAYERS = [
  { name: 'L0_grid', depth: 0.0 },
  { name: 'L1_walls_back', depth: 0.35 },
  { name: 'L2_walls_front', depth: 0.7 },
  { name: 'L3_labels', depth: 1.0 },
];

// One stylesheet instead of thousands of repeated attributes (resvg supports simple class CSS).
const STYLE = `<style>
.f{fill:${PALETTE.paper};stroke:${PALETTE.paper};stroke-width:.5;stroke-linejoin:round}
.hp{fill:none;stroke:${PALETTE.pink};stroke-width:.62}
.hc{fill:none;stroke:${PALETTE.cyan};stroke-width:.55}
.ep{fill:none;stroke:${PINK_EDGE};stroke-width:1;stroke-linecap:round}
.ec{fill:none;stroke:${CYAN_EDGE};stroke-width:1;stroke-linecap:round}
.eb{fill:none;stroke:#7d7479;stroke-width:.6}
.gl{fill:none;stroke:${PALETTE.grid};stroke-width:.5}
.gm{fill:none;stroke:#9a9a9a;stroke-width:.75}
.gb{fill:none;stroke:${PALETTE.ink};stroke-width:1.3}
.fp{fill:none;stroke:#8f8f8f;stroke-width:.6;stroke-dasharray:3 3}
.tk{font-family:${FONT};fill:#6d6d6d}
.lb{font-family:${FONT};fill:${PALETTE.ink}}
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
  const maxH = Math.max(...cells.map((c) => c.h));
  return { data, cells, K, maxH, fit: new Map() };
}

// Fixed framing for the whole animation: union of projected bounds over the orbit range,
// so the camera never "breathes" in scale.
function framing(prep, preset) {
  const key = preset;
  if (prep.fit.has(key)) return prep.fit.get(key);
  const { data, cells } = prep;
  const v = data.view;
  const { nx, ny } = data.grid;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const pts = [[-3, -2.5, 0], [nx + 1, -2.5, 0], [nx + 1, ny + 1, 0], [-3, ny + 1, 0]];
  for (const c of cells)
    for (let k = 0; k < 16; k++) {
      const p = c.topCurve(k / 16);
      pts.push([c.c[0] + p[0], c.c[1] + p[1], c.h]);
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
export function timeline(prep, frame, o = {}) {
  const t = frame / FPS, T = FRAMES / FPS;
  const v = prep.data.view, hatch = prep.data.hatch || {};
  const az = o.azimuth ?? v.azimuth + v.orbit * (G.easeInOutCubic(t / T) - 0.5);
  const period = hatch.breathPeriod || 6;
  const breath = (o.breath ?? hatch.breath ?? 8) * Math.sin((t / period) * G.TAU) * G.smoothstep(0, 2.5, t);
  return {
    t, T, az,
    grid: G.clamp(t / 2.6),
    title: G.smoothstep(0.3, 1.4, t),
    cellStart: (c) => 1.5 + c.order * 4.4,
    cellDur: 3.0,
    breath,
    twistScale: o.twistScale ?? 1,
    sweep: G.lerp(-14, prep.data.grid.nx * 1.6 + 10, t / T), // colour-field band position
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

  if (want('L0_grid')) parts.push(gridLayer(prep, P, tl));
  if (want('L1_walls_back') || want('L2_walls_front')) {
    const items = wallItems(prep, P, tl);
    items.sort((a, b) => b.depth - a.depth); // painter: far first
    const back = [], front = [];
    for (const it of items) (it.depth > split ? back : front).push(it.svg);
    if (want('L1_walls_back')) parts.push(S.g({ id: 'L1_walls_back' }, back));
    if (want('L2_walls_front')) parts.push(S.g({ id: 'L2_walls_front' }, front));
  }
  if (want('L3_labels')) parts.push(labelLayer(prep, P, tl));

  const inner = parts.join('');
  return {
    inner,
    svg: S.doc(W, H, inner, { background: opts.layer ? null : PALETTE.paper }),
  };
}

// ------------------------------------------------------------------ L0: plan grid
function gridLayer(prep, P, tl) {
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
    for (const c of prep.cells) {
      const { rulings } = G.sampleRulings(c, 64, 0);
      fp.push(S.pathD(rulings.map((r) => P(r.a)), !c.gap));
    }
    out.push(S.path(fp.join(''), { class: 'fp', opacity: S.f(fpA) }));
  }
  return S.g({ id: 'L0_grid' }, out);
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
  prep.cells.forEach((cell, ci) => {
    const g = G.clamp((tl.t - tl.cellStart(cell)) / tl.cellDur);
    if (g <= 0) return;
    const sign = Math.sign(cell.twist) || 1;
    const twist = (cell.twist * tl.twistScale + tl.breath * sign) * G.DEG;
    const { rulings, closed } = G.sampleRulings(cell, cell.N, twist);
    const n = rulings.length;
    const rot = G.rulingRotation(rulings, closed);
    const rmax = Math.max(...rot) || 1;

    // per-ruling growth: a rising front that travels around the perimeter
    const spread = 1.1;
    const grow = rulings.map((_, j) => G.easeOutQuart(g * (1 + spread) - spread * (j / n)));
    // per-ruling arrangement: radial (cyan) where the surface rotates fastest,
    // pushed by a travelling colour band; hash dithering feathers the boundary
    const radial = rulings.map((r, j) => {
      const u = r.a[0] + r.a[1] * 0.6;
      const band = Math.exp(-((u - tl.sweep) ** 2) / 14);
      const score = Math.pow(rot[j] / rmax, 1.4) + band * 0.55 + (G.hash01(ci * 100003 + j) - 0.5) * 0.14;
      return score > thr;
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
      // to the same fraction v along its projected segment — we can lerp in screen space.
      const at = (j, v) => G.vlerp(bots[j], tops[j], v);
      for (let b = 0; b < M; b++) {
        const v0 = b / M, v1 = (b + 1) / M;
        const poly = idx.map((j) => at(j, v0)).concat(idx.slice().reverse().map((j) => at(j, v1)));
        const pink = [], cyan = [];
        for (let k = 0; k < own; k++) {
          const j = idx[k];
          if (grow[j] <= 0.002) continue;
          if (radial[j]) {
            // radial arrangement: cyan, and twice as dense (an interpolated half-ruling) —
            // in high-rotation zones the rulings themselves fan out, the extra lines make it read
            cyan.push([at(j, v0), at(j, v1)]);
            const jn = idx[k + 1];
            if (jn !== undefined && grow[jn] > 0.002) {
              const m0 = G.vlerp(at(j, v0), at(jn, v0), 0.5), m1 = G.vlerp(at(j, v1), at(jn, v1), 0.5);
              cyan.push([m0, m1]);
            }
          } else pink.push([at(j, v0), at(j, v1)]);
        }
        const parts = [S.path(S.pathD(poly, true), { class: 'f' })];
        if (pink.length) parts.push(S.path(S.segmentsD(pink), { class: 'hp' }));
        if (cyan.length) parts.push(S.path(S.segmentsD(cyan), { class: 'hc' }));
        if (b === M - 1) parts.push(S.path(S.pathD(idx.map((j) => tops[j])), { class: isCyan ? 'ec' : 'ep' }));
        if (b === 0) parts.push(S.path(S.pathD(idx.map((j) => bots[j])), { class: 'eb' }));
        if (!closed && (iA === 0 || iB === n - 1)) {
          const e = iA === 0 ? iA : iB;
          parts.push(S.path(S.pathD([at(e, v0), at(e, v1)]), { class: 'ep' }));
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
function labelLayer(prep, P, tl) {
  const out = [];
  const a = tl.title;
  // sheet border
  out.push(S.rect(26, 26, W - 52, H - 52, { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.8, opacity: S.f(a) }));
  out.push(S.rect(32, 32, W - 64, H - 64, { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.35, opacity: S.f(a * 0.8) }));

  // cell callouts: leader from the highest point of each finished cell
  for (const c of prep.cells) {
    const done = G.smoothstep(0.85, 1.25, (tl.t - tl.cellStart(c)) / tl.cellDur);
    if (done <= 0) continue;
    const top = P([c.c[0], c.c[1], c.h]);
    const len = 26 + 26 * done;
    out.push(S.el('g', { opacity: S.f(done * 0.85) },
      S.path(S.pathD([[top[0], top[1] - 6], [top[0], top[1] - len], [top[0] + 10, top[1] - len - 8]]), { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.6 }),
      S.el('circle', { cx: S.f(top[0]), cy: S.f(top[1] - 6), r: 1.6, fill: PALETTE.ink }),
      S.text({ class: 'lb', x: S.f(top[0] + 13), y: S.f(top[1] - len - 8), 'font-size': 10, 'letter-spacing': 0.8 }, `${c.id}`),
      S.text({ class: 'lb', x: S.f(top[0] + 13), y: S.f(top[1] - len + 4), 'font-size': 8.5, fill: '#666' }, `+${(c.h * 1.2).toFixed(1)}m  τ${Math.round(c.twist)}°`),
    ));
  }

  // height datum at the X01/Y01 corner
  const datA = G.smoothstep(1.2, 2.4, tl.t);
  if (datA > 0) {
    const base = [prep.data.grid.nx + 1.8, -1.2, 0];
    const lv = Math.ceil(prep.maxH);
    const A = P(base), B = P([base[0], base[1], lv * datA]);
    const d = [S.path(S.pathD([A, B]), { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.9 })];
    for (let z = 0; z <= lv * datA + 1e-6; z += 1) {
      const q = P([base[0], base[1], z]);
      const major = z % 2 === 0;
      d.push(S.path(S.pathD([[q[0] + (major ? 5 : 3), q[1]], [q[0], q[1]]]), { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.7 }));
      if (major) d.push(S.text({ class: 'lb', x: S.f(q[0] + 6), y: S.f(q[1] + 3), 'font-size': 9 }, `+${(z * 1.2).toFixed(1)}m`));
    }
    out.push(S.g({ opacity: S.f(datA) }, d));
  }

  // axis gizmo bottom-left
  const gx = 110, gy = H - 110;
  const axes = [[[1, 0, 0], 'X'], [[0, 1, 0], 'Y'], [[0, 0, 1], 'Z']];
  const gz = [];
  for (const [v, name] of axes) {
    const dir = P.dir(v);
    const L = 46 / P.s;
    const e = [gx + dir[0] * L, gy + dir[1] * L];
    gz.push(S.path(S.pathD([[gx, gy], e]), { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.9 }));
    gz.push(S.text({ class: 'lb', x: S.f(e[0] + (e[0] - gx) * 0.25), y: S.f(e[1] + (e[1] - gy) * 0.25 + 3), 'font-size': 10, 'text-anchor': 'middle' }, name));
  }
  gz.push(S.text({ class: 'tk', x: gx - 40, y: gy + 40, 'font-size': 9, 'letter-spacing': 0.6 }, `AZ ${tl.az.toFixed(1)}°   TW ${tl.breath >= 0 ? '+' : ''}${tl.breath.toFixed(1)}°`));
  out.push(S.g({ opacity: S.f(a) }, gz));

  // legend box (bottom-right) with real hatch swatches
  const lx = W - 300, ly = H - 196;
  const sw = (x, y, cls, fan) => {
    const segs = [];
    // parallel: evenly spaced verticals; radial: twice as dense, fanning like twisted rulings
    const n = fan ? 44 : 22, cx = x + 24.2;
    for (let i = 0; i <= n; i++) {
      const X = x + (i * 48.4) / n;
      segs.push([[X, y + 26], [fan ? cx + (X - cx) * 0.35 : X, y]]);
    }
    return [S.rect(x - 1, y - 1, 50.4, 28, { fill: PALETTE.paper, stroke: cls === 'hc' ? CYAN_EDGE : PINK_EDGE, 'stroke-width': 0.6 }),
      S.path(S.segmentsD(segs), { class: cls })];
  };
  out.push(S.g({ opacity: S.f(a) },
    S.rect(lx, ly, 252, 92, { fill: PALETTE.paper, stroke: PALETTE.ink, 'stroke-width': 0.6 }),
    sw(lx + 14, ly + 12, 'hc', true),
    S.text({ class: 'lb', x: lx + 78, y: ly + 30, 'font-size': 11, 'letter-spacing': 0.6 }, 'Radial Arrangement'),
    sw(lx + 14, ly + 52, 'hp', false),
    S.text({ class: 'lb', x: lx + 78, y: ly + 70, 'font-size': 11, 'letter-spacing': 0.6 }, 'Parallel Arrangement'),
  ));

  // title block
  const tx = W - 48, ty = H - 70;
  const name = (prep.data.name || 'TRUSSWALL ARRANGEMENT').toUpperCase();
  out.push(S.g({ opacity: S.f(a) },
    S.path(S.pathD([[W - 520, ty - 22], [W - 48, ty - 22]]), { fill: 'none', stroke: PALETTE.ink, 'stroke-width': 0.6 }),
    // small caps by hand: caps at two sizes, tracked
    `<text class="lb" x="${tx}" y="${ty}" text-anchor="end" font-size="17" letter-spacing="2.4">${name} — A<tspan font-size="13">XONOMETRIC</tspan></text>`,
    S.text({ class: 'tk', x: tx, y: ty + 20, 'font-size': 10, 'text-anchor': 'end', 'letter-spacing': 1.6 },
      `SUPERSTRUCTURE · CH.04 · ${prep.cells.length} CELLS · ${prep.cells.reduce((s, c) => s + c.N, 0)} RULINGS · ${prep.data.grid.nx}×${prep.data.grid.ny} BAYS`),
  ));
  return S.g({ id: 'L3_labels' }, out);
}
