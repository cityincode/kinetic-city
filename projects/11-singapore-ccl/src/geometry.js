// geometry.js (copied from 07-yamanote, trimmed from 04-trusswall) - vector math, seeded RNG, axonometric projection.
// Plain ES module, no dependencies: runs unchanged in Node and in the browser.
//
// World space: X along the block, Y into the block (plan), Z up. One unit is a unit of drawing;
// one storey is GEO.hs units (src/scene.js).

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

// Seeded PRNG (mulberry32), every random number in the project comes from here,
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

// Integer hash -> [0,1). Used for per-line dithering without carrying RNG state.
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
//   row 0 -> screen "right"   (pixels, before scale)
//   row 1 -> screen "up"
//   row 2 -> depth (bigger = farther from the viewer; used by the painter's sort)
// Screen coords are then  sx = cx + s·right,  sy = cy − s·up  (SVG y points down).
//
// Presets
//   "iso30" : true orthographic isometric when azimuth = 45°: elevation = asin(tan 30°) ≈ 35.26°,
//              both plan axes leave the origin at 30° to the horizontal ("30°/30°").
//   "dimetric": orthographic with a steeper 45° elevation.
//   "plan45": planometric / military oblique: the plan is NOT foreshortened (just rotated),
//              verticals stay vertical and are drawn at true length. Classic "45° axo".
export const PRESETS = {
  iso30: { kind: 'ortho', elevation: Math.asin(Math.tan(30 * DEG)) },
  dimetric: { kind: 'ortho', elevation: 45 * DEG },
  plan45: { kind: 'oblique', k: 0.82 },
  axo20: { kind: 'ortho', elevation: 20 * DEG }, // 11-singapore-ccl: low elevation, the slab face reads frontally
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

// Returns a function world -> [sx, sy, depth] plus the matrix itself (for SVG text transforms).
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
  // 2D affine image of a world direction (dx,dy,0) in screen pixels, used to lay text flat on the plan.
  project.dir = (d) => {
    const q = apply3(M, d);
    return [s * q[0], -s * q[1]];
  };
  return project;
}

