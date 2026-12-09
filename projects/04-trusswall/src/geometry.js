// geometry.js — vector math, closed plan curves, ruled surfaces, axonometric projection.
// Plain ES module, no dependencies: runs unchanged in Node and in the browser.
//
// World space: X runs along the long side of the plan grid, Y along the short side,
// Z is up. One world unit = one grid bay (X01..X40, Y01..Y20).

export const DEG = Math.PI / 180;
export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- scalar helpers
export const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const easeInOutCubic = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
export const easeOutQuart = (t) => 1 - Math.pow(1 - clamp(t), 4);

// Seeded PRNG (mulberry32) — every random number in the project comes from here,
// so a given seed always produces the same drawing.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Integer hash → [0,1). Used for per-line dithering without carrying RNG state.
export function hash01(n) {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// ---------------------------------------------------------------- vec3
export const v3 = (x = 0, y = 0, z = 0) => [x, y, z];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const vlerp = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// ---------------------------------------------------------------- mat3 (row-major arrays of 9)
export const mat3 = (...m) => m;
export const mul3 = (A, B) => {
  const C = new Array(9);
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++)
      C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c];
  return C;
};
export const apply3 = (M, p) => [
  M[0] * p[0] + M[1] * p[1] + M[2] * p[2],
  M[3] * p[0] + M[4] * p[1] + M[5] * p[2],
  M[6] * p[0] + M[7] * p[1] + M[8] * p[2],
];
export const rotZ = (a) => {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, -s, 0, s, c, 0, 0, 0, 1];
};

// ---------------------------------------------------------------- axonometric projection
//
// A projection is a single 3×3 matrix P = V · Rz(azimuth):
//   row 0 → screen "right"   (pixels, before scale)
//   row 1 → screen "up"
//   row 2 → depth (bigger = farther from the viewer; used by the painter's sort)
// Screen coords are then  sx = cx + s·right,  sy = cy − s·up  (SVG y points down).
//
// Presets
//   "iso30"  — true orthographic isometric when azimuth = 45°: elevation = asin(tan 30°) ≈ 35.26°,
//              both plan axes leave the origin at 30° to the horizontal ("30°/30°").
//   "dimetric" — orthographic with a steeper 45° elevation.
//   "plan45" — planometric / military oblique: the plan is NOT foreshortened (just rotated),
//              verticals stay vertical and are drawn at true length. Classic "45° axo".
export const PRESETS = {
  iso30: { kind: 'ortho', elevation: Math.asin(Math.tan(30 * DEG)) },
  dimetric: { kind: 'ortho', elevation: 45 * DEG },
  plan45: { kind: 'oblique', k: 0.82 },
};

export function viewMatrix(preset = 'iso30', azimuthRad = 45 * DEG) {
  const p = PRESETS[preset] || PRESETS.iso30;
  let V;
  if (p.kind === 'ortho') {
    const e = p.elevation, se = Math.sin(e), ce = Math.cos(e);
    // camera sits at −Y (after azimuth rotation), raised by elevation e, looking at the origin.
    V = [1, 0, 0, 0, se, ce, 0, ce, -se];
  } else {
    // oblique: plan y goes straight up the page (scaled by k), z adds straight up at full length.
    V = [1, 0, 0, 0, p.k, 1, 0, 1, -1];
  }
  return mul3(V, rotZ(azimuthRad));
}

// Returns a function world → [sx, sy, depth] plus the matrix itself (for SVG text transforms).
export function makeProjector({ preset = 'iso30', azimuth = 45 * DEG, s = 30, cx = 0, cy = 0 } = {}) {
  const M = viewMatrix(preset, azimuth);
  const project = (p) => {
    const q = apply3(M, p);
    return [cx + s * q[0], cy - s * q[1], q[2]];
  };
  project.M = M;
  project.s = s;
  project.cx = cx;
  project.cy = cy;
  // 2D affine image of a world direction (dx,dy,0) in screen pixels — used to lay text flat on the plan.
  project.dir = (d) => {
    const q = apply3(M, d);
    return [s * q[0], -s * q[1]];
  };
  return project;
}

// ---------------------------------------------------------------- closed plan curves
//
// A curve is a function t ∈ [0,1) → [x, y] (local, centred on 0).

// Superellipse |x/a|^n + |y/b|^n = 1 : n = 2 ellipse, n → ∞ rectangle, n < 2 pinched star.
export function superellipse(a, b, n) {
  const e = 2 / n;
  return (t) => {
    const th = t * TAU, c = Math.cos(th), s = Math.sin(th);
    return [a * Math.sign(c) * Math.pow(Math.abs(c), e), b * Math.sign(s) * Math.pow(Math.abs(s), e)];
  };
}

// Closed centripetal-free (uniform) Catmull-Rom through points pts[].
export function catmullRomClosed(pts) {
  const n = pts.length;
  return (t) => {
    const f = ((t % 1) + 1) % 1 * n;
    const i = Math.floor(f), u = f - i;
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const u2 = u * u, u3 = u2 * u;
    const w0 = -0.5 * u3 + u2 - 0.5 * u;
    const w1 = 1.5 * u3 - 2.5 * u2 + 1;
    const w2 = -1.5 * u3 + 2 * u2 + 0.5 * u;
    const w3 = 0.5 * u3 - 0.5 * u2;
    return [
      w0 * p0[0] + w1 * p1[0] + w2 * p2[0] + w3 * p3[0],
      w0 * p0[1] + w1 * p1[1] + w2 * p2[1] + w3 * p3[1],
    ];
  };
}

// Periodic 1D noise: a few seeded harmonics, so noise(0) == noise(1) and curves close cleanly.
export function periodicNoise(rand, harmonics = [2, 3, 5]) {
  const terms = harmonics.map((k) => ({ k, amp: 0.5 + rand(), ph: rand() * TAU }));
  const norm = terms.reduce((s, h) => s + h.amp, 0);
  return (t) => terms.reduce((s, h) => s + h.amp * Math.sin(h.k * t * TAU + h.ph), 0) / norm;
}

// Build a closed plan curve (local coords) from a cell spec + shape params.
//   shape  'superellipse' | 'catmull'
//   r      [rx, ry]   exp  superellipse exponent   noise  radial wobble amplitude (fraction of r)
export function planCurve({ shape = 'superellipse', r, exp = 2.5, noise = 0, rand, ctrl = 7 }) {
  let base;
  if (shape === 'catmull') {
    const pts = [];
    for (let i = 0; i < ctrl; i++) {
      const th = (i / ctrl) * TAU;
      const k = 1 + (rand() - 0.5) * 0.35;
      pts.push([r[0] * k * Math.cos(th), r[1] * k * Math.sin(th)]);
    }
    base = catmullRomClosed(pts);
  } else {
    base = superellipse(r[0], r[1], exp);
  }
  if (!noise) return base;
  const nz = periodicNoise(rand);
  return (t) => {
    const p = base(t), k = 1 + noise * nz(t);
    return [p[0] * k, p[1] * k];
  };
}

// ---------------------------------------------------------------- the trusswall cell
//
// A cell wall is a RULED SURFACE: every point is on a straight segment ("ruling") joining
// floor(t) at z = 0 to top(t) at z = h. The top curve is the floor curve scaled (flare),
// rotated (twist) and shifted, possibly with a different exponent. Twisting the top relative
// to the floor makes the rulings lean, and a ring of leaning straight lines pinches into a
// hyperboloid-like waist — the curved ribbon look comes entirely from straight lines.

export function buildCell(spec, defaults = {}, seed = 1) {
  const c = { ...defaults, ...spec };
  const rand = rng(seed);
  const floor = planCurve({ shape: c.shape, r: c.r, exp: c.exp, noise: c.noise, rand });
  const topR = [c.r[0] * c.flare, c.r[1] * c.flare];
  const top = planCurve({ shape: c.shape, r: topR, exp: c.topExp ?? c.exp, noise: c.noise * 1.4, rand });
  return { ...c, floorCurve: floor, topCurve: top };
}

// Sample N rulings of a cell.
//   twistRad    extra rotation of the top curve (base twist + breathing)
//   rot         plan rotation of the whole cell; topRot  fixed extra rotation of the top curve
//   gap         optional [t0, t1]: a slice of the perimeter left open (C-shaped ribbon)
//   topScale    optional uniform scale of the top ring (animated flare); shift  world-space lean of the top ring
// Returns { rulings: [{t, a:[x,y,0], b:[x,y,h]}], closed }
export function sampleRulings(cell, N, twistRad = cell.twist * DEG) {
  const rot = (cell.rot || 0) * DEG;
  const [cx, cy] = cell.c;
  const [sx, sy] = cell.shift || [0, 0];
  const cr = Math.cos(rot), sr = Math.sin(rot);
  const topRot = rot + (cell.topRot || 0) * DEG + twistRad;
  const ks = cell.topScale ?? 1; // extra per-frame flare of the top ring (data-driven)
  const ct = Math.cos(topRot) * ks, st = Math.sin(topRot) * ks;
  const gap = cell.gap;
  const closed = !gap;
  const t0 = gap ? gap[1] : 0;
  const span = gap ? 1 - (gap[1] - gap[0]) : 1;
  const count = closed ? N : N + 1; // an open ribbon needs both end rulings
  const rulings = [];
  for (let i = 0; i < count; i++) {
    const t = (t0 + (i / N) * span) % 1;
    const f = cell.floorCurve(t), g = cell.topCurve(t);
    rulings.push({
      t,
      a: [cx + f[0] * cr - f[1] * sr, cy + f[0] * sr + f[1] * cr, 0],
      b: [cx + sx + g[0] * ct - g[1] * st, cy + sy + g[0] * st + g[1] * ct, cell.h],
    });
  }
  return { rulings, closed };
}

// "Rotation" of the ruled surface: how fast the ruling direction turns as we walk along it,
// per unit of floor arc-length. Zero for a cylinder/cone-like parallel field, large where the
// surface twists. This drives the parallel (pink) vs radial (cyan) arrangement.
export function rulingRotation(rulings, closed) {
  const n = rulings.length;
  const out = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const j = closed ? (i + 1) % n : Math.min(i + 1, n - 1);
    const k = closed ? (i - 1 + n) % n : Math.max(i - 1, 0);
    if (j === k) continue;
    const d1 = norm(sub(rulings[j].b, rulings[j].a));
    const d0 = norm(sub(rulings[k].b, rulings[k].a));
    const ang = Math.acos(clamp(dot(d0, d1), -1, 1));
    const ds = len(sub(rulings[j].a, rulings[k].a)) || 1e-6;
    out[i] = ang / ds;
  }
  return out;
}

export function polylineLength(pts) {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return L;
}
