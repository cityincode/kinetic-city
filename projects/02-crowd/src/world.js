import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { RNG } from './rng.js';
import { PAL, toon, bandMat, hullMat, LINES } from './materials.js';
import { DATA, S, Y, toWorld, toLocal, elevLocal, isWaterLocal, zoneOfLocal, ESCALATOR } from './place.js';

// ---------------------------------------------------------------------------
// World = a square grid of cells laid over the real ground of Central, rotated so the
// grid runs with Central's street grid. One cell = 2 units = 6 m. Deck levels are 7 units
// (21 m) apart and count from the real terrain: a cell on the Mid-Levels slope starts
// several levels up. Real data decides WHERE things go; a seeded RNG only decides the
// small furniture on top of the decks, as in the first version of this chapter.
// ---------------------------------------------------------------------------
export const C = 2;                    // cell size in world units
export const N = 210;                  // cells per side (1260 m)
export const HALF = (N * C) / 2;
export const STEP = 7;                 // one deck level = 7 units = 21 m
const DECK_T = 1.2;                    // slab thickness
const SQ2 = Math.SQRT2, SQ6 = Math.sqrt(6);
export const FPS = 30, FRAMES = 360, DUR = FRAMES / FPS;
export const VIEW_HALF_H = 40;
const VIEW_HALF_W = VIEW_HALF_H * 16 / 9;

// Screen coordinates of a world point for the iso camera (see main.js): u = right, v = up.
export const screenU = (x, z) => (x - z) / SQ2;
export const screenV = (x, y, z) => (-x + 2 * y - z) / SQ6;

// The grid is centred between the two camera stops so the pan stays inside it.
const escLo = ESCALATOR[0], escHi = ESCALATOR[ESCALATOR.length - 1];
const CAM_L0 = [escLo[0] + 60, escLo[1] + 300];   // Central harbourfront, north of the escalator foot
const CAM_L1 = [escHi[0] + 90, escHi[1] + 90];    // near the top of the escalator, Mid-Levels
const [OX, OZ] = toWorld((CAM_L0[0] + CAM_L1[0]) / 2, (CAM_L0[1] + CAM_L1[1]) / 2);
export const W = (E, Nn) => { const [x, z] = toWorld(E, Nn); return [x - OX, z - OZ]; };
export const L = (x, z) => toLocal(x + OX, z + OZ);

// ground level (index into deck levels) of a local point; -1 = harbour
export function groundLevelLocal(E, Nn) {
  if (isWaterLocal(E, Nn)) return -1;
  return Math.max(0, Math.round(Y(elevLocal(E, Nn)) / STEP));
}

// ---------------- camera path (shared with main.js) ----------------
const easeInOut = (p) => 0.5 - 0.5 * Math.cos(Math.PI * p);
const T0 = (() => { const [x, z] = W(...CAM_L0); return new THREE.Vector3(x, STEP * groundLevelLocal(...CAM_L0) + 2, z); })();
const T1 = (() => { const [x, z] = W(...CAM_L1); return new THREE.Vector3(x, STEP * groundLevelLocal(...CAM_L1) + 6, z); })();
export const ZOOM0 = 1.0, ZOOM1 = 1.08;
export function camAt(t, out = new THREE.Vector3()) {
  const p = easeInOut(Math.min(1, Math.max(0, t / DUR)));
  return { target: out.lerpVectors(T0, T1, p), zoom: ZOOM0 + (ZOOM1 - ZOOM0) * p };
}
const CAM_SAMPLES = Array.from({ length: 49 }, (_, k) => { const t = (k / 48) * DUR; const c = camAt(t); return { t, u: screenU(c.target.x, c.target.z), v: screenV(c.target.x, c.target.y, c.target.z), z: c.zoom }; });
// first time (s) at which a world point is on screen; Infinity = never
function firstSeen(x, y, z, m = 0) {
  const u = screenU(x, z), v = screenV(x, y, z);
  for (const s of CAM_SAMPLES) if (Math.abs(u - s.u) < VIEW_HALF_W / s.z + m && Math.abs(v - s.v) < VIEW_HALF_H / s.z + m) return s.t;
  return Infinity;
}
const inView = (x, y, z, m = 0) => firstSeen(x, y, z, m) < Infinity;
// Build order: what is on screen at t=0 ripples in left->right in the first ~1.5 s;
// everything further up the hill assembles just before the camera reaches it.
function buildDelay(x, y, z, rng) {
  const ts = firstSeen(x, y, z, 14);
  const s0 = CAM_SAMPLES[0];
  if (ts === 0) return 0.32 * (screenU(x, z) - s0.u + VIEW_HALF_W) / (2 * VIEW_HALF_W) + rng.range(0, 0.12);
  return Math.max(0.2, ts - 0.9) + rng.range(0, 0.25);
}

const UNIT_BOX = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0); // bottom at y=0

// Collects meshes + ink line segments for one animated "module".
class Mod {
  constructor(layer, x, y, z) {
    this.group = new THREE.Group();
    this.group.position.set(x, y, z);
    this.layer = layer;
    this.heavy = []; this.light = [];
  }
  box(x, y, z, w, h, d, mat, edges = 'heavy') {
    const m = new THREE.Mesh(UNIT_BOX, mat);
    m.position.set(x, y, z); m.scale.set(w, h, d);
    this.group.add(m);
    if (edges) boxEdges(this[edges], x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2);
    return m;
  }
  seg(arr, a, b) { arr.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
  finish() {
    for (const k of ['heavy', 'light']) {
      if (!this[k].length) continue;
      const g = new LineSegmentsGeometry().setPositions(new Float32Array(this[k]));
      const l = new LineSegments2(g, LINES[k]);
      l.userData.kind = 'line';
      l.frustumCulled = false;
      this.group.add(l);
    }
    this.heavy = this.light = null;
    return this;
  }
}

function boxEdges(arr, x0, y0, z0, x1, y1, z1) {
  const P = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
  const E = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (const [a, b] of E) arr.push(...P[a], ...P[b]);
}

// Triangulated surface y = h(u,v) over a W x D rectangle, plus vertical skirts
// down to y=0. Alternating diagonals give the "geodesic" union-jack lattice.
function surface(mod, ox, oy, oz, W, D, hfn, mat, step = 1.7) {
  const nu = Math.max(2, Math.round(W / step)), nv = Math.max(2, Math.round(D / step));
  const P = (a, b) => [ox - W / 2 + (W * a) / nu, oy + hfn(a / nu, b / nv), oz - D / 2 + (D * b) / nv];
  const pos = [];
  const tri = (p, q, r) => pos.push(...p, ...q, ...r);
  for (let a = 0; a < nu; a++) for (let b = 0; b < nv; b++) {
    const p00 = P(a, b), p10 = P(a + 1, b), p01 = P(a, b + 1), p11 = P(a + 1, b + 1);
    if ((a + b) % 2 === 0) { tri(p00, p01, p11); tri(p00, p11, p10); mod.seg(mod.light, p00, p11); }
    else { tri(p00, p01, p10); tri(p10, p01, p11); mod.seg(mod.light, p10, p01); }
    mod.seg(a === 0 ? mod.heavy : mod.light, p00, p01);
    mod.seg(b === 0 ? mod.heavy : mod.light, p00, p10);
    if (a === nu - 1) mod.seg(mod.heavy, p10, p11);
    if (b === nv - 1) mod.seg(mod.heavy, p01, p11);
  }
  // skirts
  const ring = [];
  for (let a = 0; a < nu; a++) ring.push([P(a, 0), P(a + 1, 0)]);
  for (let b = 0; b < nv; b++) ring.push([P(nu, b), P(nu, b + 1)]);
  for (let a = nu; a > 0; a--) ring.push([P(a, nv), P(a - 1, nv)]);
  for (let b = nv; b > 0; b--) ring.push([P(0, b), P(0, b - 1)]);
  for (const [p, q] of ring) {
    const p0 = [p[0], oy, p[2]], q0 = [q[0], oy, q[2]];
    if (p[1] - oy < 0.05 && q[1] - oy < 0.05) continue;
    tri(p, p0, q0); tri(p, q0, q);
    mod.seg(mod.heavy, p0, q0);
    mod.seg(mod.light, p, p0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat);
  mod.group.add(m);
  return m;
}

const tri01 = (x) => 1 - Math.abs(2 * (x - Math.floor(x)) - 1);
function roofFn(type, W, D, R) {
  switch (type) {
    case 'hip': return (u, v) => R * Math.min(1, Math.min(Math.min(u, 1 - u) * W, Math.min(v, 1 - v) * D) / (0.5 * Math.min(W, D)));
    case 'vault': return W < D ? (u) => R * Math.sin(Math.PI * u) : (u, v) => R * Math.sin(Math.PI * v);
    case 'fold': { const k = Math.max(2, Math.round(W / 3.2)); return (u) => R * (0.3 + 0.7 * tri01(u * k * 0.5)); }
    case 'saddle': return (u, v) => R * (0.5 + 0.45 * ((2 * u - 1) ** 2 - (2 * v - 1) ** 2));
    default: return (u, v) => R * Math.sin(Math.PI * u) * Math.sin(Math.PI * v); // pillow
  }
}

function geodesic(mod, x, y, z, r, mat) {
  const src = new THREE.IcosahedronGeometry(r, 2).attributes.position.array;
  const pos = [];
  for (let i = 0; i < src.length; i += 9) {
    const t = [[src[i], src[i + 1], src[i + 2]], [src[i + 3], src[i + 4], src[i + 5]], [src[i + 6], src[i + 7], src[i + 8]]];
    if ((t[0][1] + t[1][1] + t[2][1]) / 3 < -0.02 * r) continue;
    for (const p of t) { p[1] = Math.max(0, p[1]); pos.push(p[0] + x, p[1] + y, p[2] + z); }
    for (let k = 0; k < 3; k++) {
      const a = t[k], b = t[(k + 1) % 3];
      const base = a[1] < 0.01 && b[1] < 0.01;
      mod.seg(base ? mod.heavy : mod.light, [a[0] + x, a[1] + y, a[2] + z], [b[0] + x, b[1] + y, b[2] + z]);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  mod.group.add(new THREE.Mesh(g, mat));
}

// Instanced field of small prisms (seats / stalls / planters) with an
// instanced inverted-hull outline (a slightly larger black back-faced copy).
function instField(mod, geo, hullGeo, mat, items) {
  const im = new THREE.InstancedMesh(geo, mat, items.length);
  const hm = new THREE.InstancedMesh(hullGeo, HULL_BOX, items.length);
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), T = new THREE.Vector3();
  const col = new THREE.Color();
  items.forEach((it, i) => {
    T.set(it.x, it.y, it.z); S.set(it.sx, it.sy, it.sz); Q.setFromAxisAngle(Y_AXIS, it.rot || 0);
    M.compose(T, Q, S);
    im.setMatrixAt(i, M); hm.setMatrixAt(i, M);
    im.setColorAt(i, col.set(it.color));
  });
  hm.userData.kind = 'hull';
  im.frustumCulled = hm.frustumCulled = false;
  mod.group.add(im, hm);
}
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const HULL_BOX = new THREE.MeshBasicMaterial({ color: PAL.hull, side: THREE.BackSide });
const TILE_GEO = UNIT_BOX;
const TILE_HULL = new THREE.BoxGeometry(1.14, 1.1, 1.14).translate(0, 0.5, 0);
const HEX_GEO = new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0);
const HEX_HULL = new THREE.CylinderGeometry(0.57, 0.57, 1.08, 6).translate(0, 0.5, 0);

// Building categories from the OSM building=* tag -> deck colour + furniture mix.
const CAT = (k) => {
  if (['apartments', 'residential', 'house', 'dormitory', 'terrace'].includes(k)) return 'res';
  if (['school', 'church', 'government', 'public', 'civic', 'hospital', 'temple', 'university', 'college', 'cathedral', 'museum', 'courthouse'].includes(k)) return 'civ';
  if (['train_station', 'transportation', 'parking', 'ferry_terminal'].includes(k)) return 'trans';
  return 'com';
};
const FURNITURE = {
  res: [['pavilion', 4.0], ['dome', 0.4], ['canopy', 1.0], ['tiles', 1.6], ['stalls', 0.6], ['plaza', 1.5]],
  com: [['pavilion', 2.6], ['dome', 0.6], ['canopy', 2.0], ['tiles', 1.0], ['stalls', 2.2], ['plaza', 1.8]],
  civ: [['pavilion', 2.0], ['dome', 2.6], ['canopy', 1.0], ['tiles', 1.6], ['stalls', 0.5], ['plaza', 2.0]],
  trans: [['pavilion', 1.0], ['dome', 0.2], ['canopy', 3.0], ['tiles', 0.4], ['stalls', 2.0], ['plaza', 2.4]],
};
// (array lengths are part of the seeded RNG stream: keep them when recolouring)
const FASCIA = {
  res: [PAL.storm, PAL.night_hi, PAL.storm],
  com: [PAL.storm, PAL.storm, PAL.night_hi, PAL.storm_hi],
  civ: [PAL.storm_hi, PAL.storm],
  trans: [PAL.storm, PAL.night_hi],
};
// real height (m) -> how many decks the building stacks up from its ground level
const stackOf = (h) => (h == null ? 1 : h < 24 ? 1 : h < 60 ? 2 : h < 120 ? 3 : 4);
export const TOWER_MIN_H = 150;         // buildings at least this tall also get a lattice tower

// point in polygon (even-odd), pts = [[x,z],...]
function inPoly(x, z, pts) {
  let inside = false;
  for (let a = 0, b = pts.length - 1; a < pts.length; b = a++) {
    const [xa, za] = pts[a], [xb, zb] = pts[b];
    if ((za > z) !== (zb > z) && x < ((xb - xa) * (z - za)) / (zb - za) + xa) inside = !inside;
  }
  return inside;
}

// ---------------------------------------------------------------------------
export function buildWorld(seed, layers) {
  const rng = new RNG(seed);
  const modules = [];
  const NC = N * N;
  const idx = (i, j) => j * N + i;
  const cc = (i) => -HALF + (i + 0.5) * C; // cell centre
  const cellOf = (x) => Math.floor((x + HALF) / C);
  const inGrid = (i, j) => i >= 0 && j >= 0 && i < N && j < N;

  // ---------------- 1. rasterise the real ground ----------------
  const ground = new Int8Array(NC);          // level index of the terrain, -1 = harbour
  const zone = new Uint8Array(NC);
  let maxG = 0;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const [E, Nn] = L(cc(i), cc(j));
    const g = groundLevelLocal(E, Nn);
    ground[idx(i, j)] = g; maxG = Math.max(maxG, g);
    zone[idx(i, j)] = zoneOfLocal(E, Nn);
  }
  const K = maxG + 6;                                    // number of absolute levels
  const LEV = (k) => k * STEP;
  const deckMap = Array.from({ length: K }, () => new Int16Array(NC).fill(-1));
  const occ = Array.from({ length: K }, () => new Uint8Array(NC)); // 0 free, 1 blocked, 2 plaza/canopy
  const groundY = (c) => (ground[c] < 0 ? -0.8 : LEV(ground[c]));

  // polyline brush: mark every cell within r cells of the line
  const toW = (pts) => pts.map(([E, Nn]) => W(E, Nn));
  function brush(mask, ptsW, r, v = 1) {
    for (let k = 0; k < ptsW.length - 1; k++) {
      const [ax, az] = ptsW[k], [bx, bz] = ptsW[k + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (C * 0.4)));
      for (let s = 0; s <= n; s++) {
        const ci = cellOf(ax + ((bx - ax) * s) / n), cj = cellOf(az + ((bz - az) * s) / n);
        for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) if (inGrid(ci + di, cj + dj)) mask[idx(ci + di, cj + dj)] = v;
      }
    }
  }
  // streets carve gaps between buildings (crowd walks here); widths from the OSM highway class
  const street = new Uint8Array(NC);
  // (only public roads carve; service lanes and footways run inside/along the blocks)
  const CARVE = ['trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'pedestrian'];
  for (const s of DATA.streets) if (s.layer === 0 && CARVE.includes(s.kind)) brush(street, toW(s.pts), s.w >= 14 ? 1 : 0);
  const foot = new Uint8Array(NC);
  for (const s of DATA.streets) if (s.layer === 0 && ['footway', 'steps', 'path', 'pedestrian'].includes(s.kind)) brush(foot, toW(s.pts), 0);
  // minor roads + footways: no carving, but this is where the street crowd walks
  const lane = new Uint8Array(NC);
  for (const s of DATA.streets) if (s.layer === 0 && !CARVE.includes(s.kind)) brush(lane, toW(s.pts), 0);
  const escW = toW(ESCALATOR);
  brush(street, escW, 1);                       // the escalator runs above Cochrane / Shelley Street

  // parks
  const park = new Uint8Array(NC);
  for (const p of DATA.parks) {
    const pw = toW(p.poly);
    const xs = pw.map((q) => q[0]), zs = pw.map((q) => q[1]);
    for (let j = Math.max(0, cellOf(Math.min(...zs))); j <= Math.min(N - 1, cellOf(Math.max(...zs))); j++)
      for (let i = Math.max(0, cellOf(Math.min(...xs))); i <= Math.min(N - 1, cellOf(Math.max(...xs))); i++)
        if (inPoly(cc(i), cc(j), pw)) park[idx(i, j)] = 1;
  }
  // piers: extra walkable land over the water
  for (const p of DATA.piers) {
    const pw = toW(p.pts);
    if (p.closed) {
      const xs = pw.map((q) => q[0]), zs = pw.map((q) => q[1]);
      for (let j = Math.max(0, cellOf(Math.min(...zs))); j <= Math.min(N - 1, cellOf(Math.max(...zs))); j++)
        for (let i = Math.max(0, cellOf(Math.min(...xs))); i <= Math.min(N - 1, cellOf(Math.max(...xs))); i++)
          if (inPoly(cc(i), cc(j), pw)) ground[idx(i, j)] = 0;
    } else { const m = new Uint8Array(NC); brush(m, pw, 1); for (let c = 0; c < NC; c++) if (m[c]) ground[c] = Math.max(0, ground[c]); }
  }

  // buildings -> stack height per cell (tallest building wins) + its category
  const stack = new Uint8Array(NC), bcat = new Array(NC);
  const towers = [];
  for (const b of DATA.buildings) {
    const pw = toW(b.poly);
    const xs = pw.map((q) => q[0]), zs = pw.map((q) => q[1]);
    const i0 = cellOf(Math.min(...xs)), i1 = cellOf(Math.max(...xs)), j0 = cellOf(Math.min(...zs)), j1 = cellOf(Math.max(...zs));
    if (i1 < 0 || j1 < 0 || i0 >= N || j0 >= N) continue;
    const st = stackOf(b.h);
    let n = 0, si = 0, sj = 0;
    for (let j = Math.max(0, j0); j <= Math.min(N - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(N - 1, i1); i++) {
      if (!inPoly(cc(i), cc(j), pw)) continue;
      const c = idx(i, j);
      n++; si += i; sj += j;
      if (ground[c] < 0 || street[c] || park[c]) continue;
      if (st > stack[c]) { stack[c] = st; bcat[c] = CAT(b.kind); }
    }
    if (b.h != null && b.h >= TOWER_MIN_H && n) towers.push({ i: Math.round(si / n), j: Math.round(sj / n), h: b.h, area: b.area, name: b.name });
  }

  const addModule = (mod, anim, delay, dur, extra = {}) => {
    mod.finish();
    layers[mod.layer].add(mod.group);
    modules.push({ group: mod.group, anim, delay, dur, baseY: mod.group.position.y, ...extra });
    return mod;
  };

  // ---------------- 2. ground: harbour + terraces ----------------
  {
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), toon(PAL.sea));
    sea.position.y = -0.8;
    layers.L0_ground.add(sea);
    // land = one instanced box per visible cell, top at its terrace height
    const cells = [];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const c = idx(i, j);
      if (ground[c] < 0) continue;
      if (!inView(cc(i), LEV(ground[c]), cc(j), 8)) continue;
      cells.push(c);
    }
    const land = new THREE.InstancedMesh(UNIT_BOX, toon(PAL.ground, { grid: 4, gridColor: PAL.grid, gridAlpha: 0.35 }), cells.length);
    const M = new THREE.Matrix4();
    cells.forEach((c, k) => {
      const i = c % N, j = (c / N) | 0, top = LEV(ground[c]);
      M.makeScale(C, top + 0.8, C).setPosition(cc(i), -0.8, cc(j));
      land.setMatrixAt(k, M);
    });
    land.frustumCulled = false;
    layers.L0_ground.add(land);
    // ink: terrace edges and harbour wall wherever a neighbour is lower
    const heavy = [], light = [], water = [];
    const g = (i, j) => (inGrid(i, j) ? ground[idx(i, j)] : -1);
    for (const c of cells) {
      const i = c % N, j = (c / N) | 0, gc = ground[c], top = LEV(gc);
      const x0 = -HALF + i * C, z0 = -HALF + j * C, x1 = x0 + C, z1 = z0 + C;
      const sides = [[i - 1, j, [x0, z0], [x0, z1]], [i + 1, j, [x1, z0], [x1, z1]], [i, j - 1, [x0, z0], [x1, z0]], [i, j + 1, [x0, z1], [x1, z1]]];
      for (const [ni, nj, a, b] of sides) {
        const gn = g(ni, nj);
        if (gn >= gc) continue;
        const low = gn < 0 ? -0.8 : LEV(gn);
        heavy.push(a[0], top, a[1], b[0], top, b[1]);
        light.push(a[0], low, a[1], b[0], low, b[1]);
        // risers get the deck-fascia hatching so terraces read as stepped platforms
        if (gn >= 0) for (let y = low + 1.75; y < top - 0.2; y += 1.75) light.push(a[0], y, a[1], b[0], y, b[1]);
      }
    }
    // harbour: short storm-grey wave dashes on a jittered grid
    for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {
      const c = idx(i, j);
      if (ground[c] >= 0 || !inView(cc(i), 0, cc(j), 4)) continue;
      if (rng.chance(0.45)) continue;
      const x = cc(i) + rng.range(-1, 1), z = cc(j) + rng.range(-1, 1), l = rng.range(0.8, 1.8);
      water.push(x - l / SQ2, -0.75, z + l / SQ2, x + l / SQ2, -0.75, z - l / SQ2);
    }
    for (const [arr, mat] of [[heavy, LINES.heavy], [light, LINES.light], [water, LINES.water]]) {
      if (!arr.length) continue;
      const l = new LineSegments2(new LineSegmentsGeometry().setPositions(new Float32Array(arr)), mat);
      l.userData.kind = 'line'; l.frustumCulled = false;
      layers.L0_ground.add(l);
    }
  }

  // ---------------- 3. decks ----------------
  const decks = [];
  const belowTop = (k, c) => { for (let l = k - 1; l >= 0; l--) if (deckMap[l][c] >= 0) return LEV(l); return groundY(c); };
  function createDeck(k, i0, j0, w, d, kind, cat) {
    const id = decks.length;
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) deckMap[k][idx(i, j)] = id;
    const y = LEV(k);
    const Wd = w * C, D = d * C;
    const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
    const zc = zone[idx(i0 + (w >> 1), j0 + (d >> 1))];
    const deck = { id, L: k, i0, j0, w, d, x, z, y, kind, cat, zone: zc };
    decks.push(deck);
    const mod = new Mod('L1_decks', x, y, z);
    const fascia = kind === 'walk' ? PAL.magenta_lo : kind === 'road' ? PAL.storm : rng.pick(FASCIA[cat] || FASCIA.com);
    mod.box(0, -DECK_T, 0, Wd, DECK_T - 0.35, D, toon(fascia));
    mod.box(0, -0.35, 0, Wd, 0.35, D, toon(PAL.surface, { grid: C, gridColor: PAL.grid, gridAlpha: 0.45 }));
    // railing
    const ry = 1.0, x0 = -Wd / 2 + 0.15, x1 = Wd / 2 - 0.15, z0 = -D / 2 + 0.15, z1 = D / 2 - 0.15;
    const rect = [[x0, ry, z0], [x1, ry, z0], [x1, ry, z1], [x0, ry, z1]];
    for (let q = 0; q < 4; q++) mod.seg(mod.light, rect[q], rect[(q + 1) % 4]);
    const post = (px, pz) => mod.seg(mod.light, [px, 0, pz], [px, ry, pz]);
    for (let px = x0; px <= x1 + 1e-3; px += 1.25) { post(px, z0); post(px, z1); }
    for (let pz = z0 + 1.25; pz < z1; pz += 1.25) { post(x0, pz); post(x1, pz); }
    // columns down to whatever is below (a lower deck, a terrace, or the harbour floor)
    const step = kind === 'walk' || kind === 'road' ? 5 : rng.int(5, 8);
    const colMat = toon(PAL.structure);
    for (let j = j0 + (d > 2 ? 1 : 0); j < j0 + Math.max(1, d - 1); j += step) for (let i = i0 + (w > 2 ? 1 : 0); i < i0 + Math.max(1, w - 1); i += step) {
      const c = idx(i, j);
      const bt = belowTop(k, c);
      const h = y - DECK_T - bt;
      if (h < 0.5) continue;
      mod.box(cc(i) - x, -DECK_T - h, cc(j) - z, 0.9, h, 0.9, colMat);
      for (let l = 0; l < k; l++) if (LEV(l) === bt) occ[l][c] = 1;
    }
    deck.delay = buildDelay(x, y, z, rng) + (k - Math.max(0, ground[idx(i0, j0)])) * 0.12;
    addModule(mod, 'drop', deck.delay, 0.45);
    return deck;
  }
  // greedy rectangle cover of a cell mask: from each free cell (scan order) take the
  // largest-area rectangle (up to maxS x maxS) whose sides are >= minW and long side >= minD;
  // cells that cannot start such a rectangle are skipped (they stay open ground).
  function rects(mask, minW, minD, maxS = 19) {
    const used = new Uint8Array(NC), out = [];
    const ok = (i, j) => i < N && j < N && mask[idx(i, j)] && !used[idx(i, j)];
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      if (!ok(i, j)) continue;
      let best = null, wmax = 0;
      while (wmax < maxS && ok(i + wmax, j)) wmax++;
      let dLim = maxS;
      for (let w = 1; w <= wmax; w++) {
        let d = 1;
        while (d < dLim && [...Array(w).keys()].every((q) => ok(i + q, j + d))) d++;
        dLim = d; // a wider rectangle can never be deeper
        if (Math.min(w, d) >= minW && Math.max(w, d) >= minD && (!best || w * d > best[2] * best[3])) best = [i, j, w, d];
      }
      if (!best) continue;
      for (let jj = j; jj < j + best[3]; jj++) for (let ii = i; ii < i + best[2]; ii++) used[idx(ii, jj)] = 1;
      out.push(best);
    }
    return out;
  }
  const maxGround = (i0, j0, w, d) => { let m = 0; for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) m = Math.max(m, ground[idx(i, j)]); return m; };
  const rectFree = (k, i0, j0, w, d) => { for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) if (deckMap[k][idx(i, j)] >= 0) return false; return true; };
  const rectVisible = (k, i0, j0, w, d) => inView(-HALF + (i0 + w / 2) * C, LEV(k), -HALF + (j0 + d / 2) * C, Math.max(w, d) * C * 0.5 + 6);
  const modeCat = (i0, j0, w, d) => { const n = {}; for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) { const k = bcat[idx(i, j)]; if (k) n[k] = (n[k] || 0) + 1; } return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || 'com'; };

  // 3a. building podium stacks: level l of a block covers the cells whose building is at
  //     least l decks tall, eroded by one cell per level so the stacks step back.
  // Morphology on the cell mask: dilate / erode by one cell (4-neighbour).
  const morph = (m, dilate) => {
    const o = new Uint8Array(NC);
    for (let j = 1; j < N - 1; j++) for (let i = 1; i < N - 1; i++) {
      const c = idx(i, j), nb = [m[c], m[c - 1], m[c + 1], m[c - N], m[c + N]];
      o[c] = dilate ? (nb.some(Boolean) ? 1 : 0) : (nb.every(Boolean) ? 1 : 0);
    }
    return o;
  };
  const buildable = (c) => ground[c] >= 0 && !street[c] && !park[c];
  // Closing (dilate x2 then erode x2) merges buildings up to ~24 m apart into one block
  // podium; levels 2-4 are the cells of buildings at least that tall, stepped back one cell.
  for (let l = 1; l <= 4; l++) {
    let region = Uint8Array.from(stack, (s, c) => (s >= l ? 1 : 0));
    region = morph(morph(morph(morph(region, true), true), false), false);
    if (l > 1) region = morph(region, false);
    for (let c = 0; c < NC; c++) if (!buildable(c)) region[c] = 0;
    for (let [i0, j0, w, d] of rects(region, 3, 3)) {
      if (w >= 5) w--; if (d >= 5) d--;               // 1-cell gap between neighbouring decks
      const k = maxGround(i0, j0, w, d) + l;
      if (k >= K || !rectVisible(k, i0, j0, w, d) || !rectFree(k, i0, j0, w, d)) continue;
      createDeck(k, i0, j0, w, d, 'deck', modeCat(i0, j0, w, d));
    }
  }
  // 3b. the footbridge network (uncovered elevated footways), one level above the street
  const walkMask = new Uint8Array(NC);
  for (const wk of DATA.walkways) if (!wk.covered) brush(walkMask, toW(wk.pts), 1);
  for (const [i0, j0, w, d] of rects(walkMask, 2, 3, 40)) {
    const k = maxGround(i0, j0, w, d) + 1;
    if (!rectVisible(k, i0, j0, w, d)) continue;
    // trim the run where it plugs into a podium so it doesn't overlap it
    let ok = true; for (let j = j0; j < j0 + d && ok; j++) for (let i = i0; i < i0 + w; i++) if (deckMap[k][idx(i, j)] >= 0) { ok = false; break; }
    if (ok) createDeck(k, i0, j0, w, d, 'walk', 'trans');
  }
  // 3c. flyovers (elevated roads): bare decks, no crowd
  const roadMask = new Uint8Array(NC);
  for (const s of DATA.streets) if (s.layer >= 1) brush(roadMask, toW(s.pts), Math.max(1, Math.round(s.w / S / C / 2)));
  for (const [i0, j0, w, d] of rects(roadMask, 2, 4, 40)) {
    const k = maxGround(i0, j0, w, d) + 1;
    if (!rectVisible(k, i0, j0, w, d) || !rectFree(k, i0, j0, w, d)) continue;
    createDeck(k, i0, j0, w, d, 'road', 'trans');
  }
  const coveredAbove = (k, c) => { for (let l = k + 1; l < K; l++) if (deckMap[l][c] >= 0) return true; return false; };

  // ---------------- 4. lattice towers (real buildings >= TOWER_MIN_H) ----------------
  for (const tw of towers) {
    const s = tw.area > 2600 ? 4 : 3;
    const i0 = tw.i - (s >> 1), j0 = tw.j - (s >> 1);
    if (!inGrid(i0, j0) || !inGrid(i0 + s, j0 + s)) continue;
    const gl = Math.max(0, ground[idx(tw.i, tw.j)]);
    const x = -HALF + (i0 + s / 2) * C, z = -HALF + (j0 + s / 2) * C;
    const H = Math.min(64, Math.max(34, Y(tw.h) * 0.42)) + 4;   // compressed so the decks stay readable
    if (!inView(x, LEV(gl) + H * 0.5, z, 10)) continue;
    for (let l = 0; l < K; l++) for (let j = j0; j < j0 + s; j++) for (let i = i0; i < i0 + s; i++) occ[l][idx(i, j)] = 1;
    const S2 = s * C;
    const mod = new Mod('L3_tubes_roofs', x, LEV(gl), z);
    mod.box(0, 0, 0, S2 * 0.84, H, S2 * 0.84, toon(rng.pick([PAL.night_hi, PAL.night_hi, PAL.night_hi])), null);
    const h = S2 / 2;
    const corners = [[-h, -h], [h, -h], [h, h], [-h, h]];
    for (const [cx, cz] of corners) mod.seg(mod.heavy, [cx, 0, cz], [cx, H, cz]);
    const bay = 2.4;
    for (let yy = 0; yy <= H - bay + 0.01; yy += bay) {
      for (let q = 0; q < 4; q++) {
        const [ax, az] = corners[q], [bx, bz] = corners[(q + 1) % 4];
        mod.seg(mod.light, [ax, yy + bay, az], [bx, yy + bay, bz]);
        mod.seg(mod.light, [ax, yy, az], [bx, yy + bay, bz]);   // cross-bracing
        mod.seg(mod.light, [bx, yy, bz], [ax, yy + bay, az]);
      }
    }
    for (let yy = 9; yy < H - 4; yy += rng.pick([9.6, 12])) mod.box(0, yy, 0, S2 + 1.4, 0.5, S2 + 1.4, toon(PAL.structure));
    surface(mod, 0, H, 0, S2 + 1.2, S2 + 1.2, roofFn('hip', S2 + 1.2, S2 + 1.2, rng.range(3, 6)), toon(PAL.accent, { side: THREE.DoubleSide }), 1.4);
    mod.box(0, H - 0.4, 0, S2 + 1.2, 0.4, S2 + 1.2, toon(PAL.accentLo));
    addModule(mod, 'grow', buildDelay(x, LEV(gl) + 10, z, rng) + 0.25, 1.0);
  }

  // ---------------- 5. tubes: the Mid-Levels escalator + covered footbridges ----------------
  const TUBE_R = 1.5;
  const tubes = [];
  function addRun(pts, to) {
    const from = pts[pts.length - 1];
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / 3));
    for (let s = 1; s <= n; s++) pts.push(from.clone().lerp(to, s / n));
  }
  function makeTube(corners, colorA, kind, zoneIdx) {
    // dense polyline: straight runs + quadratic-bezier fillets at each corner
    const pts = [corners[0].clone()];
    for (let c = 1; c < corners.length; c++) {
      const P = corners[c], prev = corners[c - 1];
      if (c === corners.length - 1) { addRun(pts, P); break; }
      const next = corners[c + 1];
      const r = Math.min(6, 0.45 * P.distanceTo(prev), 0.45 * P.distanceTo(next));
      const A = P.clone().addScaledVector(prev.clone().sub(P).normalize(), r);
      const Bq = P.clone().addScaledVector(next.clone().sub(P).normalize(), r);
      addRun(pts, A);
      for (let s = 1; s <= 8; s++) { const t = s / 8; pts.push(A.clone().multiplyScalar((1 - t) ** 2).addScaledVector(P, 2 * t * (1 - t)).addScaledVector(Bq, t * t)); }
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    if (len < 8) return;
    const mid = curve.getPointAt(0.5);
    if (!inView(mid.x, mid.y, mid.z, len * 0.5 + 6)) return;
    const segsN = Math.ceil(len / 0.8), radial = 14;
    const geo = new THREE.TubeGeometry(curve, segsN, TUBE_R, radial, false);
    const mod = new Mod('L3_tubes_roofs', 0, 0, 0);
    const mat = bandMat(colorA, kind === 'escalator' ? PAL.accentLo : PAL.dataLo, len, kind === 'escalator' ? 2.4 : rng.pick([1.8, 2.4, 3.0]), 0.12);
    const tube = new THREE.Mesh(geo, mat);
    const hull = new THREE.Mesh(geo, hullMat(0.09));
    hull.userData.kind = 'hull';
    mod.group.add(tube, hull);
    for (const e of [0, 1]) {
      const p = curve.getPointAt(e);
      mod.box(p.x, p.y - TUBE_R - 0.8, p.z, 4.2, TUBE_R * 2 + 1.6, 4.2, toon(kind === 'escalator' ? PAL.structure : rng.pick([PAL.structure, PAL.structure, PAL.structure])));
    }
    const hang = new Mod('L3_tubes_roofs', 0, 0, 0);
    for (let s = 5; s < len - 5; s += 8) {
      const p = curve.getPointAt(s / len);
      const c = idx(Math.min(N - 1, Math.max(0, cellOf(p.x))), Math.min(N - 1, Math.max(0, cellOf(p.z))));
      let by = groundY(c); for (let l = K - 1; l >= 0; l--) if (deckMap[l][c] >= 0 && LEV(l) < p.y - TUBE_R) { by = LEV(l); break; }
      hang.seg(hang.light, [p.x - 0.5, p.y - TUBE_R, p.z - 0.5], [p.x - 0.5, by, p.z - 0.5]);
      hang.seg(hang.light, [p.x + 0.5, p.y - TUBE_R, p.z + 0.5], [p.x + 0.5, by, p.z + 0.5]);
    }
    hang.finish();
    mod.group.add(hang.group);
    const delay = buildDelay(mid.x, mid.y, mid.z, rng) + 0.7;
    const t = { kind, zone: zoneIdx, speed: rng.range(1.2, 2.0) * rng.sign() };
    addModule(mod, 'tube', delay, 0.9, { tubeMeshes: [tube, hull], radial, segs: segsN, hangers: hang.group, mat, tube: t });
    tubes.push({ curve, mat, ...t });
  }
  // escalator: follows the real slope (smooth terrain height + clearance), lower end first
  {
    const corners = ESCALATOR.map(([E, Nn]) => {
      const [x, z] = W(E, Nn);
      const g = Math.max(0, groundLevelLocal(E, Nn));
      return new THREE.Vector3(x, Math.max(Y(elevLocal(E, Nn)) + 7, LEV(g) + 4.2), z);
    });
    // occupy the escalator corridor so no furniture grows through it
    const m = new Uint8Array(NC); brush(m, escW, 1);
    for (let c = 0; c < NC; c++) if (m[c]) for (let l = 0; l < K; l++) occ[l][c] = 1;
    makeTube(corners, PAL.accent, 'escalator', zone[idx(cellOf(corners[0].x), cellOf(corners[0].z))]);
  }
  // covered footbridges: real glazed links become the banded tubes, one level up
  for (const wk of DATA.walkways) {
    if (!wk.covered) continue;
    const pw = toW(wk.pts);
    let len = 0; for (let k = 1; k < pw.length; k++) len += Math.hypot(pw[k][0] - pw[k - 1][0], pw[k][1] - pw[k - 1][1]);
    if (len * S < 40) continue;
    const corners = pw.map(([x, z]) => {
      const c = idx(Math.min(N - 1, Math.max(0, cellOf(x))), Math.min(N - 1, Math.max(0, cellOf(z))));
      return new THREE.Vector3(x, LEV(Math.max(0, ground[c]) + 1) + 4.2, z);
    });
    const c0 = idx(Math.min(N - 1, Math.max(0, cellOf(pw[0][0]))), Math.min(N - 1, Math.max(0, cellOf(pw[0][1]))));
    makeTube(corners, rng.pick([PAL.data, PAL.data, PAL.data]), 'bridge', zone[c0]);
  }

  // ---------------- 6. deck furniture (seeded, mix set by the real building type) ----------------
  function regionFree(k, owner, i0, j0, w, d) {
    for (let j = j0 - 1; j < j0 + d + 1; j++) for (let i = i0 - 1; i < i0 + w + 1; i++) {
      if (!inGrid(i, j)) return false;
      const c = idx(i, j);
      const inside = i >= i0 && i < i0 + w && j >= j0 && j < j0 + d;
      if (inside && owner >= 0 && deckMap[k][c] !== owner) return false;
      if (inside && owner < 0 && (ground[c] !== k || coveredAbove(k, c))) return false;
      if (occ[k][c]) return false;
    }
    return true;
  }
  const mark = (k, i0, j0, w, d, v) => { for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) occ[k][idx(i, j)] = v; };

  function furnish(k, owner, ri, rj, rw, rd, baseDelay, weights) {
    const y = LEV(k);
    const tries = Math.ceil((rw * rd) / 1.6);
    for (let t = 0; t < tries; t++) {
      const type = rng.weighted(weights);
      let w, d;
      if (type === 'dome') { w = d = rng.int(3, 6); }
      else if (type === 'canopy') { w = rng.int(4, 9); d = rng.int(4, 9); }
      else if (type === 'plaza') { w = rng.int(3, 7); d = rng.int(3, 7); }
      else { w = rng.int(2, 7); d = rng.int(2, 7); }
      if (w > rw - 1 || d > rd - 1) continue;
      const i0 = ri + rng.int(0, rw - w), j0 = rj + rng.int(0, rd - d);
      if (!regionFree(k, owner, i0, j0, w, d)) continue;
      const Wd = w * C, D = d * C;
      const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
      if (!inView(x, y, z, 8)) continue;
      const dl = baseDelay + 0.36 + rng.range(0, 0.15);
      if (type === 'plaza') { mark(k, i0, j0, w, d, 2); continue; }
      if (type === 'canopy') {
        mark(k, i0, j0, w, d, 2);
        const mod = new Mod('L3_tubes_roofs', x, y, z);
        const ph = rng.range(4.2, 5.6);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) mod.box(sx * (Wd / 2 - 0.8), 0, sz * (D / 2 - 0.8), 0.35, ph, 0.35, toon(PAL.structure));
        surface(mod, 0, ph, 0, Wd, D, roofFn(rng.pick(['fold', 'saddle', 'vault', 'pillow']), Wd, D, rng.range(1.0, 1.3)),
          toon(rng.pick([PAL.surface, PAL.surface, PAL.surface]), { side: THREE.DoubleSide }), 1.6);
        addModule(mod, 'drop', dl + 0.1, 0.35);
        continue;
      }
      mark(k, i0, j0, w, d, 1);
      if (type === 'dome') {
        const mod = new Mod('L3_tubes_roofs', x, y, z);
        geodesic(mod, 0, 0, 0, Math.min(Wd / 2 - 0.2, 5.6), toon(rng.weighted([[PAL.surface, 5], [PAL.accent, 2], [PAL.storm, 1]])));
        addModule(mod, 'grow', dl, 0.4);
      } else if (type === 'pavilion') {
        const hw = rng.range(2.6, 3.6);
        const walls = new Mod('L1_decks', x, y, z);
        walls.box(0, 0, 0, Wd - 0.6, hw, D - 0.6, toon(rng.weighted([[PAL.night_hi, 4], [PAL.storm, 2], [PAL.night_hi, 1], [PAL.storm, 1]])));
        const fx = (Wd - 0.6) / 2, fz = (D - 0.6) / 2;
        for (let s = -fx + 1.1; s < fx - 0.5; s += 1.1) walls.seg(walls.light, [s, 0, fz], [s, hw, fz]);
        for (let s = -fz + 1.1; s < fz - 0.5; s += 1.1) walls.seg(walls.light, [fx, 0, s], [fx, hw, s]);
        walls.seg(walls.light, [-fx, hw * 0.55, fz], [fx, hw * 0.55, fz]);
        walls.seg(walls.light, [fx, hw * 0.55, -fz], [fx, hw * 0.55, fz]);
        addModule(walls, 'grow', dl, 0.3);
        const roof = new Mod('L3_tubes_roofs', x, y + hw, z);
        const rt = rng.weighted([['hip', 3], ['vault', 2], ['fold', 2], ['saddle', 1], ['pillow', 1]]);
        roof.box(0, 0, 0, Wd, 0.35, D, toon(PAL.storm));
        // keep the roof under the deck above (5.8 units of clearance)
        surface(roof, 0, 0.35, 0, Wd, D, roofFn(rt, Wd, D, rng.range(1.2, Math.min(5.6 - hw - 0.4, Math.min(Wd, D) * 0.4))),
          toon(PAL.surface, { side: THREE.DoubleSide }), 1.6);
        addModule(roof, 'drop', dl + 0.14, 0.35);
      } else if (type === 'tiles') {
        tileField(k, x, y, z, Wd, D, dl, rng.chance(0.4));
      } else if (type === 'stalls') {
        const mod = new Mod('L1_decks', x, y, z);
        const items = [];
        const along = Wd > D;
        const cols = rng.pick([PAL.storm, PAL.night_hi, PAL.storm, PAL.storm_hi]);
        for (let px = -Wd / 2 + 1; px < Wd / 2 - 0.4; px += along ? 1.7 : 2.6)
          for (let pz = -D / 2 + 1; pz < D / 2 - 0.4; pz += along ? 2.6 : 1.7)
            items.push({ x: px, y: 0, z: pz, sx: 1.2, sy: rng.range(0.9, 1.6), sz: 1.2, color: rng.chance(0.15) ? PAL.storm_hi : cols });
        instField(mod, TILE_GEO, TILE_HULL, toon('#FFFFFF'), items);
        addModule(mod, 'grow', dl, 0.4);
      }
    }
  }
  function tileField(k, x, y, z, Wd, D, dl, hex, colorOverride) {
    const mod = new Mod('L1_decks', x, y, z);
    const color = colorOverride || (hex ? PAL.storm : rng.pick([PAL.storm, PAL.storm_hi, PAL.storm, PAL.storm]));
    const pitch = hex ? 1.25 : 1.15, items = [];
    const hgt = rng.range(0.3, 0.7);
    for (let px = -Wd / 2 + pitch / 2 + 0.2; px < Wd / 2 - 0.3; px += pitch)
      for (let pz = -D / 2 + pitch / 2 + 0.2; pz < D / 2 - 0.3; pz += pitch) {
        if (rng.chance(0.08)) continue;
        const off = hex ? ((Math.round(pz / pitch) & 1) * pitch * 0.5) : 0;
        if (px + off > Wd / 2 - 0.4) continue;
        items.push({ x: px + off, y: 0, z: pz, sx: hex ? 1.0 : 0.8, sy: hgt, sz: hex ? 1.0 : 0.8, color, rot: hex ? Math.PI / 6 : 0 });
      }
    instField(mod, hex ? HEX_GEO : TILE_GEO, hex ? HEX_HULL : TILE_HULL, toon('#FFFFFF'), items);
    addModule(mod, 'grow', dl, 0.4);
  }

  for (const d of decks) if (d.kind === 'deck') furnish(d.L, d.id, d.i0, d.j0, d.w, d.d, d.delay, FURNITURE[d.cat] || FURNITURE.com);
  // real parks and gardens: storm_hi hex "tree" fields on the terraces, with plazas left open
  for (const [i0, j0, w, d] of rects(park, 3, 3, 9)) {
    const k = ground[idx(i0, j0)];
    if (k < 0) continue;
    let flat = true; for (let j = j0; j < j0 + d && flat; j++) for (let i = i0; i < i0 + w; i++) if (ground[idx(i, j)] !== k || coveredAbove(k, idx(i, j))) { flat = false; break; }
    if (!flat) continue;
    const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
    if (!inView(x, LEV(k), z, 8)) continue;
    if (rng.chance(0.3)) { mark(k, i0, j0, w, d, 2); continue; }
    mark(k, i0, j0, w, d, 1);
    tileField(k, x, LEV(k), z, w * C - 0.4, d * C - 0.4, buildDelay(x, LEV(k), z, rng) + 0.2, true, PAL.storm_hi);
  }

  // ---------------- 7. crowd agents ----------------
  const agents = [];
  const groundWalk = (c) => ground[c] >= 0 && (street[c] || lane[c] || (park[c] && occ[ground[c]][c] === 2));
  const walkable = (k, owner, c) => occ[k][c] !== 1 && (owner >= 0 ? deckMap[k][c] === owner : (ground[c] === k && groundWalk(c) && !coveredAbove(k, c)));
  function populate(k, owner, i0, j0, w, d, zoneFixed, appear, dens) {
    const y = LEV(k);
    let free = 0;
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) if (inGrid(i, j) && walkable(k, owner, idx(i, j))) free++;
    if (!free) return;
    const target = Math.round(free * C * C * dens);
    let made = 0, guard = 0;
    while (made < target * 0.55 && guard++ < target * 6) {
      const i = i0 + rng.int(0, w - 1), j = j0 + rng.int(0, d - 1);
      if (!inGrid(i, j) || !walkable(k, owner, idx(i, j))) continue;
      const ax = owner >= 0 && decks[owner].kind === 'walk' ? (decks[owner].w > decks[owner].d ? 0 : 1) : rng.int(0, 1);
      let a = 0, b = 0;
      const at = (q) => ax === 0 ? idx(i + q, j) : idx(i, j + q);
      const inR = (q) => ax === 0 ? (i + q >= i0 && i + q < i0 + w) : (j + q >= j0 && j + q < j0 + d);
      while (inR(a - 1) && walkable(k, owner, at(a - 1))) a--;
      while (inR(b + 1) && walkable(k, owner, at(b + 1))) b++;
      if (b - a < 2) continue;
      const lat = rng.range(-0.75, 0.75);
      const x0 = ax === 0 ? cc(i + a) : cc(i) + lat, z0 = ax === 0 ? cc(j) + lat : cc(j + a);
      const n = rng.int(1, 3);
      for (let q = 0; q < n; q++) {
        const xx = x0 + rng.range(-0.25, 0.25), zz = z0 + rng.range(-0.25, 0.25);
        agents.push({ kind: 0, x: xx, y, z: zz, ax, len: (b - a) * C, phase: rng.range(0, 100), speed: rng.range(0.9, 1.7),
          zone: zoneFixed ?? zone[idx(i, j)], thr: 0.03 + 0.82 * Math.pow(rng.next(), 1.15), size: rng.range(0.85, 1.08),
          color: rng.chance(0.05) ? rng.pick([PAL.data, PAL.data, PAL.data]) : PAL.paper, appear: appear + rng.range(0, 0.5) });
        made++;
      }
    }
    const clusters = Math.max(1, Math.round((target * 0.45) / 18));
    for (let q0 = 0; q0 < clusters; q0++) {
      const ci = i0 + rng.int(0, w - 1), cj = j0 + rng.int(0, d - 1);
      if (!inGrid(ci, cj) || !walkable(k, owner, idx(ci, cj))) continue;
      const m = rng.int(8, 34), sig = rng.range(0.9, 2.2);
      const cthr = 0.05 + 0.7 * rng.next();
      for (let q = 0; q < m; q++) {
        const xx = cc(ci) + rng.gauss() * sig, zz = cc(cj) + rng.gauss() * sig;
        const ii = cellOf(xx), jj = cellOf(zz);
        if (ii < i0 || jj < j0 || ii >= i0 + w || jj >= j0 + d || !inGrid(ii, jj) || !walkable(k, owner, idx(ii, jj))) continue;
        agents.push({ kind: 1, x: xx, y, z: zz, ax: 0, len: 0, phase: rng.range(0, 100), speed: rng.range(0.6, 1.4),
          zone: zoneFixed ?? zone[idx(ii, jj)], thr: Math.min(0.95, cthr + rng.range(-0.08, 0.25)), size: rng.range(0.85, 1.08),
          color: rng.chance(0.05) ? rng.pick([PAL.data, PAL.data, PAL.data]) : PAL.paper, appear: appear + rng.range(0, 0.5) });
      }
    }
  }
  for (const d of decks) {
    if (d.kind === 'road' || !inView(d.x, d.y, d.z, 10)) continue;
    populate(d.L, d.id, d.i0, d.j0, d.w, d.d, d.zone, d.delay + 0.75, d.kind === 'walk' ? 0.6 : 0.42);
  }
  // streets, squares and piers: 12x12-cell blocks, one per terrace level present in the block
  for (let bj = 0; bj < N; bj += 12) for (let bi = 0; bi < N; bi += 12) {
    const levels = new Set();
    for (let j = bj; j < Math.min(N, bj + 12); j++) for (let i = bi; i < Math.min(N, bi + 12); i++) if (ground[idx(i, j)] >= 0) levels.add(ground[idx(i, j)]);
    for (const k of levels) {
      const x = cc(bi + 6), z = cc(bj + 6);
      if (!inView(x, LEV(k), z, 10)) continue;
      populate(k, -1, bi, bj, Math.min(12, N - bi), Math.min(12, N - bj), null, buildDelay(x, LEV(k), z, rng) + 0.5, 0.3);
    }
  }
  // coarse zone map for the HUD minimap (every 6th cell)
  const mini = [];
  for (let j = 0; j < N; j += 6) for (let i = 0; i < N; i += 6) mini.push({ i, j, z: ground[idx(i, j)] < 0 ? -1 : zone[idx(i, j)] });

  return { modules, agents, decks, tubes, mini, escW, grid: { N, C, HALF }, towers: towers.length };
}

// ---------------------------------------------------------------------------
// Intro animation + conveyor scrolling. Pure function of the frame number n.
const easeOutCubic = (p) => 1 - (1 - p) ** 3;
const easeOutBack = (p) => { const c1 = 1.2, c3 = c1 + 1; return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2; };

// Central-Mid-Levels Escalator timetable (Transport Department): downhill 06:00-10:00,
// uphill 10:00-24:00, stopped 00:00-06:00. +1 = uphill (lower end -> upper end).
export const escalatorDir = (hour) => (hour < 6 ? 0 : hour < 10 ? -1 : 1);

// world, frame n, hourAt(n), densAt(n) -> per-zone 0..1
export function updateWorld(world, n, hourAt, densAt) {
  const t = n / FPS;
  for (const m of world.modules) {
    const p = THREE.MathUtils.clamp((t - m.delay) / m.dur, 0, 1);
    m.group.visible = p > 0;
    if (m.anim === 'drop') {
      m.group.position.y = m.baseY + (1 - easeOutCubic(p)) * 12;
    } else if (m.anim === 'grow') {
      m.group.scale.y = Math.max(1e-3, easeOutBack(p));
    } else if (m.anim === 'tube') {
      const segs = Math.max(1, Math.ceil(easeOutCubic(p) * m.segs));
      for (const tm of m.tubeMeshes) tm.geometry.setDrawRange(0, segs * m.radial * 6);
      m.hangers.visible = p >= 1;
      // band offset = integral of speed over the frames so far (no hidden state)
      let off = 0;
      for (let k = 0; k < n; k++) {
        const v = m.tube.kind === 'escalator' ? 2.2 * escalatorDir(hourAt(k)) : m.tube.speed * (0.25 + 1.5 * densAt(k)[m.tube.zone]);
        off += v / FPS;
      }
      m.mat.uniforms.uOffset.value = off;
    }
  }
}
