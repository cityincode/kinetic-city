import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { RNG } from './rng.js';
import { PAL, toon, bandMat, hullMat, LINES } from './materials.js';

// ---------------------------------------------------------------------------
// World = a square grid of cells, several stacked deck levels.
// Everything is generated from one seed; the same seed always yields the same
// megastructure.
// ---------------------------------------------------------------------------
export const C = 2;                    // cell size in world units (~ metres)
export const N = 130;                  // cells per side
export const HALF = (N * C) / 2;
export const LEVELS = [0, 7, 14, 21, 28];
const DECK_T = 1.2;                    // slab thickness
const SQ2 = Math.SQRT2, SQ6 = Math.sqrt(6);

// Screen coordinates of a world point for the iso camera (see main.js):
// u = right, v = up. Used to cull generation to what the camera will ever see.
export const screenU = (x, z) => (x - z) / SQ2;
export const screenV = (x, y, z) => (-x + 2 * y - z) / SQ6;
const inView = (x, y, z, m = 0) => {
  const u = screenU(x, z), v = screenV(x, y, z);
  return Math.abs(u) < 114 + m && v > -52 - m && v < 60 + m;
};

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
const HULL_BOX = new THREE.MeshBasicMaterial({ color: PAL.ink, side: THREE.BackSide });
const TILE_GEO = UNIT_BOX;
const TILE_HULL = new THREE.BoxGeometry(1.14, 1.1, 1.14).translate(0, 0.5, 0);
const HEX_GEO = new THREE.CylinderGeometry(0.5, 0.5, 1, 6).translate(0, 0.5, 0);
const HEX_HULL = new THREE.CylinderGeometry(0.57, 0.57, 1.08, 6).translate(0, 0.5, 0);

// ---------------------------------------------------------------------------
export function buildWorld(seed, layers) {
  const rng = new RNG(seed);
  const modules = [];
  const NC = N * N;
  const deckMap = LEVELS.map(() => new Int16Array(NC).fill(-1));
  const occ = LEVELS.map(() => new Uint8Array(NC)); // 0 free, 1 blocked, 2 plaza/canopy (walkable)
  const decks = [];
  const tubes = [];
  const idx = (i, j) => j * N + i;
  const cc = (i) => -HALF + (i + 0.5) * C; // cell centre
  const zoneOf = (x, z) => (z < 0 ? (x < 0 ? 0 : 1) : (x < 0 ? 3 : 2)); // A far, B right, C near, D left
  const wave = (x, z) => 0.32 * (screenU(x, z) + 114) / 228; // build ripples left -> right

  const addModule = (mod, anim, delay, dur, extra = {}) => {
    mod.finish();
    layers[mod.layer].add(mod.group);
    modules.push({ group: mod.group, anim, delay, dur, baseY: mod.group.position.y, ...extra });
    return mod;
  };

  // ---------------- ground ----------------
  {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000).rotateX(-Math.PI / 2),
      toon(PAL.paper, { grid: 4, gridColor: '#D9D3C6', gridAlpha: 0.9 }));
    g.position.y = -0.02;
    layers.L0_ground.add(g);
  }

  // ---------------- decks ----------------
  const belowTop = (L, c) => { for (let l = L - 1; l >= 1; l--) if (deckMap[l][c] >= 0) return LEVELS[l]; return 0; };
  const rectFree = (map, i0, j0, w, d, m) => {
    for (let j = j0 - m; j < j0 + d + m; j++) for (let i = i0 - m; i < i0 + w + m; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) return false;
      if (map[idx(i, j)] >= 0) return false;
    }
    return true;
  };

  function createDeck(L, i0, j0, w, d, kind) {
    const id = decks.length;
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) deckMap[L][idx(i, j)] = id;
    const y = LEVELS[L];
    const W = w * C, D = d * C;
    const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
    const deck = { id, L, i0, j0, w, d, x, z, y, kind, zone: zoneOf(x, z) };
    decks.push(deck);
    const mod = new Mod('L1_decks', x, y, z);
    const fascia = kind === 'walk' ? PAL.coralLight : rng.pick([PAL.white, PAL.ice, PAL.coralLight, PAL.coralLight, PAL.trussPink, PAL.coral]);
    mod.box(0, -DECK_T, 0, W, DECK_T - 0.35, D, toon(fascia));
    mod.box(0, -0.35, 0, W, 0.35, D, toon(PAL.white, { grid: C, gridColor: '#C9C4BA', gridAlpha: 0.55 }));
    // railing
    const ry = 1.0, x0 = -W / 2 + 0.15, x1 = W / 2 - 0.15, z0 = -D / 2 + 0.15, z1 = D / 2 - 0.15;
    const rect = [[x0, ry, z0], [x1, ry, z0], [x1, ry, z1], [x0, ry, z1]];
    for (let k = 0; k < 4; k++) mod.seg(mod.light, rect[k], rect[(k + 1) % 4]);
    const post = (px, pz) => mod.seg(mod.light, [px, 0, pz], [px, ry, pz]);
    for (let px = x0; px <= x1 + 1e-3; px += 1.25) { post(px, z0); post(px, z1); }
    for (let pz = z0 + 1.25; pz < z1; pz += 1.25) { post(x0, pz); post(x1, pz); }
    // columns down to whatever is below
    const step = kind === 'walk' ? 7 : rng.int(5, 8);
    const colMat = toon(PAL.white);
    for (let j = j0 + 1; j < j0 + d - 1; j += step) for (let i = i0 + 1; i < i0 + w - 1; i += step) {
      const c = idx(i, j);
      const bt = belowTop(L, c);
      const h = y - DECK_T - bt;
      if (h < 0.5) continue;
      mod.box(cc(i) - x, -DECK_T - h, cc(j) - z, 0.9, h, 0.9, colMat);
      for (let l = 0; l < L; l++) if (LEVELS[l] === bt) occ[l][c] = 1;
    }
    deck.delay = 0.04 + (L - 1) * 0.2 + wave(x, z) + rng.range(0, 0.12);
    addModule(mod, 'drop', deck.delay, 0.45);
    return deck;
  }

  const walkCount = [0, 2, 3, 3, 1];
  const deckCount = [0, 58, 46, 34, 18];
  for (let L = 1; L < LEVELS.length; L++) {
    const y = LEVELS[L];
    let placed = 0;
    for (let a = 0; a < 400 && placed < walkCount[L]; a++) {
      const alongX = rng.chance(0.5);
      const len = rng.int(45, 95), wid = rng.int(3, 4);
      const w = alongX ? len : wid, d = alongX ? wid : len;
      const i0 = rng.int(2, N - w - 2), j0 = rng.int(2, N - d - 2);
      const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
      if (!inView(x, y, z, -20)) continue;
      if (!rectFree(deckMap[L], i0, j0, w, d, 1)) continue;
      createDeck(L, i0, j0, w, d, 'walk'); placed++;
    }
    placed = 0;
    for (let a = 0; a < 3000 && placed < deckCount[L]; a++) {
      const w = rng.int(6, 19), d = rng.int(6, 19);
      const i0 = rng.int(1, N - w - 1), j0 = rng.int(1, N - d - 1);
      const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
      if (!inView(x, y, z, 6)) continue;
      // upper levels prefer to sit over something (stacking), lower levels fill freely
      if (L >= 2 && deckMap[L - 1][idx(i0 + (w >> 1), j0 + (d >> 1))] < 0 && rng.chance(0.6)) continue;
      if (!rectFree(deckMap[L], i0, j0, w, d, 1)) continue;
      createDeck(L, i0, j0, w, d, 'deck'); placed++;
    }
  }
  const coveredAbove = (L, c) => { for (let l = L + 1; l < LEVELS.length; l++) if (deckMap[l][c] >= 0) return true; return false; };

  // ---------------- lattice towers ----------------
  for (let k = 0, a = 0; k < 9 && a < 500; a++) {
    const s = rng.pick([2, 3, 3]);
    const i0 = rng.int(4, N - 8), j0 = rng.int(4, N - 8);
    const x = -HALF + (i0 + s / 2) * C, z = -HALF + (j0 + s / 2) * C;
    if (!inView(x, 10, z, -12)) continue;
    let ok = true;
    for (let j = j0 - 2; j < j0 + s + 2 && ok; j++) for (let i = i0 - 2; i < i0 + s + 2; i++) if (occ[0][idx(i, j)] === 9) ok = false;
    if (!ok) continue;
    for (let l = 0; l < LEVELS.length; l++) for (let j = j0; j < j0 + s; j++) for (let i = i0; i < i0 + s; i++) occ[l][idx(i, j)] = l === 0 ? 9 : 1;
    const S = s * C, H = rng.range(34, 50);
    const mod = new Mod('L3_tubes_roofs', x, 0, z);
    mod.box(0, 0, 0, S * 0.84, H, S * 0.84, toon(rng.pick([PAL.white, PAL.ice, PAL.white])), null);
    const h = S / 2;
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
    for (let yy = 9; yy < H - 4; yy += rng.pick([9.6, 12])) mod.box(0, yy, 0, S + 1.4, 0.5, S + 1.4, toon(PAL.white));
    surface(mod, 0, H, 0, S + 1.2, S + 1.2, roofFn('hip', S + 1.2, S + 1.2, rng.range(3, 6)), toon(PAL.coral, { side: THREE.DoubleSide }), 1.4);
    mod.box(0, H - 0.4, 0, S + 1.2, 0.4, S + 1.2, toon(PAL.coralLight));
    addModule(mod, 'grow', 0.25 + wave(x, z) * 1.6 + rng.range(0, 0.25), 1.0);
    k++;
  }

  // ---------------- conveyor tubes ----------------
  const TUBE_R = 1.5;
  for (let k = 0, a = 0; k < 9 && a < 300; a++) {
    const L = rng.int(1, 3);
    let y = LEVELS[L] + 4.2;
    const sx = rng.range(-90, 90), sz = rng.range(-90, 90);
    if (!inView(sx, y, sz, -25)) continue;
    const corners = [new THREE.Vector3(sx, y, sz)];
    let dir = rng.chance(0.5) ? new THREE.Vector3(rng.sign(), 0, 0) : new THREE.Vector3(0, 0, rng.sign());
    const segs = rng.int(3, 5);
    for (let s = 0; s < segs; s++) {
      const len = rng.range(26, 60);
      if (rng.chance(0.4)) y = THREE.MathUtils.clamp(y + rng.sign() * 7, LEVELS[1] + 4.2, LEVELS[4] + 4.2);
      const p = corners[corners.length - 1].clone().addScaledVector(dir, len); p.y = y;
      corners.push(p);
      dir = dir.x !== 0 ? new THREE.Vector3(0, 0, rng.sign()) : new THREE.Vector3(rng.sign(), 0, 0);
    }
    // dense polyline: straight runs + quadratic-bezier fillets at each corner
    const pts = [corners[0].clone()];
    for (let c = 1; c < corners.length; c++) {
      const P = corners[c], prev = corners[c - 1];
      if (c === corners.length - 1) { addRun(pts, P); break; }
      const next = corners[c + 1];
      const r = Math.min(9, 0.45 * P.distanceTo(prev), 0.45 * P.distanceTo(next));
      const A = P.clone().addScaledVector(prev.clone().sub(P).normalize(), r);
      const B = P.clone().addScaledVector(next.clone().sub(P).normalize(), r);
      addRun(pts, A);
      for (let s = 1; s <= 10; s++) {
        const t = s / 10;
        pts.push(A.clone().multiplyScalar((1 - t) ** 2).addScaledVector(P, 2 * t * (1 - t)).addScaledVector(B, t * t));
      }
    }
    const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
    const len = curve.getLength();
    const segsN = Math.ceil(len / 0.8), radial = 14;
    const geo = new THREE.TubeGeometry(curve, segsN, TUBE_R, radial, false);
    const mod = new Mod('L3_tubes_roofs', 0, 0, 0);
    const mat = bandMat(rng.pick([PAL.coral, PAL.coral, PAL.coralLight]), PAL.trussPink, len, rng.pick([1.8, 2.4, 3.0]), 0.12);
    const tube = new THREE.Mesh(geo, mat);
    const hull = new THREE.Mesh(geo, hullMat(0.09));
    hull.userData.kind = 'hull';
    mod.group.add(tube, hull);
    // end stations
    for (const e of [0, 1]) {
      const p = curve.getPointAt(e);
      mod.box(p.x, p.y - TUBE_R - 0.8, p.z, 4.2, TUBE_R * 2 + 1.6, 4.2, toon(rng.pick([PAL.ochre, PAL.teal, PAL.coral])));
    }
    // hangers (separate so they only appear once the tube has fully grown)
    const hang = new Mod('L3_tubes_roofs', 0, 0, 0);
    for (let s = 6; s < len - 6; s += 9) {
      const p = curve.getPointAt(s / len);
      hang.seg(hang.light, [p.x - 0.5, p.y - TUBE_R, p.z - 0.5], [p.x - 0.5, 0, p.z - 0.5]);
      hang.seg(hang.light, [p.x + 0.5, p.y - TUBE_R, p.z + 0.5], [p.x + 0.5, 0, p.z + 0.5]);
    }
    hang.finish();
    mod.group.add(hang.group);
    const delay = 0.95 + wave(sx, sz) + rng.range(0, 0.3);
    addModule(mod, 'tube', delay, 0.8, { tubeMeshes: [tube, hull], radial, segs: segsN, hangers: hang.group, mat, speed: rng.range(1.2, 2.2) * rng.sign() });
    tubes.push({ curve, mat });
    k++;
  }
  function addRun(pts, to) {
    const from = pts[pts.length - 1];
    const n = Math.max(1, Math.ceil(from.distanceTo(to) / 4));
    for (let s = 1; s <= n; s++) pts.push(from.clone().lerp(to, s / n));
  }

  // ---------------- deck furniture ----------------
  function regionFree(L, owner, i0, j0, w, d) {
    for (let j = j0 - 1; j < j0 + d + 1; j++) for (let i = i0 - 1; i < i0 + w + 1; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) return false;
      const c = idx(i, j);
      const inside = i >= i0 && i < i0 + w && j >= j0 && j < j0 + d;
      if (inside && owner >= 0 && deckMap[L][c] !== owner) return false;
      if (inside && owner < 0 && deckMap[1][c] >= 0) return false;
      if (occ[L][c]) return false;
    }
    return true;
  }
  const mark = (L, i0, j0, w, d, v) => { for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) occ[L][idx(i, j)] = v; };

  function furnish(L, owner, ri, rj, rw, rd, baseDelay) {
    const y = LEVELS[L];
    const tries = Math.ceil((rw * rd) / 4);
    for (let t = 0; t < tries; t++) {
      const type = rng.weighted([['pavilion', 3.2], ['dome', 0.9], ['canopy', 1.6], ['tiles', 2.2], ['stalls', 1.6], ['plaza', 1.6]]);
      let w, d;
      if (type === 'dome') { w = d = rng.int(3, 6); }
      else if (type === 'canopy') { w = rng.int(4, 9); d = rng.int(4, 9); }
      else if (type === 'plaza') { w = rng.int(3, 7); d = rng.int(3, 7); }
      else { w = rng.int(2, 7); d = rng.int(2, 7); }
      if (w > rw - 1 || d > rd - 1) continue;
      const i0 = ri + rng.int(0, rw - w), j0 = rj + rng.int(0, rd - d);
      if (!regionFree(L, owner, i0, j0, w, d)) continue;
      const W = w * C, D = d * C;
      const x = -HALF + (i0 + w / 2) * C, z = -HALF + (j0 + d / 2) * C;
      if (!inView(x, y, z, 8)) continue;
      const dl = baseDelay + 0.36 + rng.range(0, 0.15);
      if (type === 'plaza') { mark(L, i0, j0, w, d, 2); continue; }
      if (type === 'canopy') {
        mark(L, i0, j0, w, d, 2);
        const mod = new Mod('L3_tubes_roofs', x, y, z);
        const ph = rng.range(4.2, 6);
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) mod.box(sx * (W / 2 - 0.8), 0, sz * (D / 2 - 0.8), 0.35, ph, 0.35, toon(PAL.white));
        surface(mod, 0, ph, 0, W, D, roofFn(rng.pick(['fold', 'saddle', 'vault', 'pillow']), W, D, rng.range(1.2, 3)),
          toon(rng.pick([PAL.coral, PAL.coral, PAL.coralLight]), { side: THREE.DoubleSide }), 1.6);
        addModule(mod, 'drop', dl + 0.1, 0.35);
        continue;
      }
      mark(L, i0, j0, w, d, 1);
      if (type === 'dome') {
        const mod = new Mod('L3_tubes_roofs', x, y, z);
        geodesic(mod, 0, 0, 0, W / 2 - 0.2, toon(rng.weighted([[PAL.coral, 5], [PAL.coralLight, 2], [PAL.teal, 1]])));
        addModule(mod, 'grow', dl, 0.4);
      } else if (type === 'pavilion') {
        const hw = rng.range(2.6, 4.6);
        const walls = new Mod('L1_decks', x, y, z);
        walls.box(0, 0, 0, W - 0.6, hw, D - 0.6, toon(rng.weighted([[PAL.white, 4], [PAL.ice, 2], [PAL.teal, 1], [PAL.ochre, 1]])));
        // mullions on the two camera-facing walls
        const fx = (W - 0.6) / 2, fz = (D - 0.6) / 2;
        for (let s = -fx + 1.1; s < fx - 0.5; s += 1.1) walls.seg(walls.light, [s, 0, fz], [s, hw, fz]);
        for (let s = -fz + 1.1; s < fz - 0.5; s += 1.1) walls.seg(walls.light, [fx, 0, s], [fx, hw, s]);
        walls.seg(walls.light, [-fx, hw * 0.55, fz], [fx, hw * 0.55, fz]);
        walls.seg(walls.light, [fx, hw * 0.55, -fz], [fx, hw * 0.55, fz]);
        addModule(walls, 'grow', dl, 0.3);
        const roof = new Mod('L3_tubes_roofs', x, y + hw, z);
        const rt = rng.weighted([['hip', 3], ['vault', 2], ['fold', 2], ['saddle', 1], ['pillow', 1]]);
        roof.box(0, 0, 0, W, 0.35, D, toon(PAL.coralLight));
        surface(roof, 0, 0.35, 0, W, D, roofFn(rt, W, D, rng.range(1.4, Math.min(4.5, Math.min(W, D) * 0.4))),
          toon(PAL.coral, { side: THREE.DoubleSide }), 1.6);
        addModule(roof, 'drop', dl + 0.14, 0.35);
      } else if (type === 'tiles') {
        const mod = new Mod('L1_decks', x, y, z);
        const hex = rng.chance(0.4);
        const color = hex ? PAL.ochre : rng.pick([PAL.teal, PAL.ochre, PAL.teal, PAL.coralLight]);
        const pitch = hex ? 1.25 : 1.15, items = [];
        const hgt = rng.range(0.3, 0.7);
        for (let px = -W / 2 + pitch / 2 + 0.2; px < W / 2 - 0.3; px += pitch)
          for (let pz = -D / 2 + pitch / 2 + 0.2; pz < D / 2 - 0.3; pz += pitch) {
            if (rng.chance(0.08)) continue;
            const off = hex ? ((Math.round(pz / pitch) & 1) * pitch * 0.5) : 0;
            if (px + off > W / 2 - 0.4) continue;
            items.push({ x: px + off, y: 0, z: pz, sx: hex ? 1.0 : 0.8, sy: hgt, sz: hex ? 1.0 : 0.8, color, rot: hex ? Math.PI / 6 : 0 });
          }
        instField(mod, hex ? HEX_GEO : TILE_GEO, hex ? HEX_HULL : TILE_HULL, toon(PAL.white), items);
        addModule(mod, 'grow', dl, 0.4);
      } else if (type === 'stalls') {
        const mod = new Mod('L1_decks', x, y, z);
        const items = [];
        const along = W > D;
        const cols = rng.pick([PAL.white, PAL.slate, PAL.white, PAL.ice]);
        for (let px = -W / 2 + 1; px < W / 2 - 0.4; px += along ? 1.7 : 2.6)
          for (let pz = -D / 2 + 1; pz < D / 2 - 0.4; pz += along ? 2.6 : 1.7)
            items.push({ x: px, y: 0, z: pz, sx: 1.2, sy: rng.range(0.9, 1.6), sz: 1.2, color: rng.chance(0.15) ? PAL.coral : cols });
        instField(mod, TILE_GEO, TILE_HULL, toon(PAL.white), items);
        addModule(mod, 'grow', dl, 0.4);
      }
    }
  }

  for (const d of decks) furnish(d.L, d.id, d.i0, d.j0, d.w, d.d, d.delay);
  // ground: city blocks of 14x14 cells with 2-cell streets, only where open to the sky
  for (let bj = 1; bj < N - 14; bj += 16) for (let bi = 1; bi < N - 14; bi += 16) {
    const x = -HALF + (bi + 7) * C, z = -HALF + (bj + 7) * C;
    if (!inView(x, 0, z, 20)) continue;
    furnish(0, -1, bi, bj, 14, 14, 0.0 + wave(x, z) - 0.3);
  }

  // ---------------- crowd agents ----------------
  const agents = [];
  const walkable = (L, owner, c) => occ[L][c] !== 1 && (owner >= 0 ? deckMap[L][c] === owner : (deckMap[1][c] < 0 && !coveredAbove(0, c)));
  function populate(L, owner, i0, j0, w, d, zoneFixed, appear) {
    const y = LEVELS[L];
    let free = 0;
    for (let j = j0; j < j0 + d; j++) for (let i = i0; i < i0 + w; i++) if (walkable(L, owner, idx(i, j))) free++;
    const target = Math.round(free * C * C * (owner >= 0 && decks[owner].kind === 'walk' ? 0.6 : 0.42));
    // walkers along lanes
    let made = 0, guard = 0;
    while (made < target * 0.55 && guard++ < target * 6) {
      const i = i0 + rng.int(0, w - 1), j = j0 + rng.int(0, d - 1);
      if (!walkable(L, owner, idx(i, j))) continue;
      const ax = owner >= 0 && decks[owner].kind === 'walk' ? (decks[owner].w > decks[owner].d ? 0 : 1) : rng.int(0, 1);
      let a = 0, b = 0;
      const at = (k) => ax === 0 ? idx(i + k, j) : idx(i, j + k);
      const inR = (k) => ax === 0 ? (i + k >= i0 && i + k < i0 + w) : (j + k >= j0 && j + k < j0 + d);
      while (inR(a - 1) && walkable(L, owner, at(a - 1))) a--;
      while (inR(b + 1) && walkable(L, owner, at(b + 1))) b++;
      if (b - a < 2) continue;
      const lat = rng.range(-0.75, 0.75);
      const x0 = ax === 0 ? cc(i + a) : cc(i) + lat, z0 = ax === 0 ? cc(j) + lat : cc(j + a);
      const n = rng.int(1, 3);
      for (let q = 0; q < n; q++) {
        const xx = x0 + rng.range(-0.25, 0.25), zz = z0 + rng.range(-0.25, 0.25);
        agents.push({ kind: 0, x: xx, y, z: zz, ax, len: (b - a) * C, phase: rng.range(0, 100), speed: rng.range(0.9, 1.7),
          zone: zoneFixed ?? zoneOf(xx, zz), thr: 0.03 + 0.82 * Math.pow(rng.next(), 1.15), size: rng.range(0.85, 1.08),
          color: rng.chance(0.05) ? rng.pick([PAL.coral, PAL.teal, PAL.ochre]) : PAL.ink, appear: appear + rng.range(0, 0.5) });
        made++;
      }
    }
    // standing clusters
    let clusters = Math.max(1, Math.round((target * 0.45) / 18));
    for (let k = 0; k < clusters; k++) {
      const ci = i0 + rng.int(0, w - 1), cj = j0 + rng.int(0, d - 1);
      if (!walkable(L, owner, idx(ci, cj))) continue;
      const m = rng.int(8, 34), sig = rng.range(0.9, 2.2);
      const cthr = 0.05 + 0.7 * rng.next();
      for (let q = 0; q < m; q++) {
        const xx = cc(ci) + rng.gauss() * sig, zz = cc(cj) + rng.gauss() * sig;
        const ii = Math.floor((xx + HALF) / C), jj = Math.floor((zz + HALF) / C);
        if (ii < i0 || jj < j0 || ii >= i0 + w || jj >= j0 + d || !walkable(L, owner, idx(ii, jj))) continue;
        agents.push({ kind: 1, x: xx, y, z: zz, ax: 0, len: 0, phase: rng.range(0, 100), speed: rng.range(0.6, 1.4),
          zone: zoneFixed ?? zoneOf(xx, zz), thr: Math.min(0.95, cthr + rng.range(-0.08, 0.25)), size: rng.range(0.85, 1.08),
          color: rng.chance(0.05) ? rng.pick([PAL.coral, PAL.teal, PAL.ochre]) : PAL.ink, appear: appear + rng.range(0, 0.5) });
      }
    }
  }
  for (const d of decks) {
    if (!inView(d.x, d.y, d.z, 10)) continue;
    populate(d.L, d.id, d.i0, d.j0, d.w, d.d, d.zone, d.delay + 0.75);
  }
  for (let bj = 0; bj < N - 16; bj += 16) for (let bi = 0; bi < N - 16; bi += 16) {
    const x = -HALF + (bi + 8) * C, z = -HALF + (bj + 8) * C;
    if (!inView(x, 0, z, 10)) continue;
    populate(0, -1, bi, bj, 16, 16, null, 0.6 + wave(x, z));
  }

  return { modules, agents, decks, tubes };
}

// ---------------------------------------------------------------------------
// Intro animation: every module has a delay; progress p in [0,1] drives it.
const easeOutCubic = (p) => 1 - (1 - p) ** 3;
const easeOutBack = (p) => { const c1 = 1.2, c3 = c1 + 1; return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2; };

export function updateWorld(world, t) {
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
      m.mat.uniforms.uOffset.value = t * m.speed; // conveyor bands scroll
    }
  }
}
