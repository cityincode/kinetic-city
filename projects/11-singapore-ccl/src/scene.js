// scene.js - (dataset, frame) -> one SVG drawing. Pure: no clocks, no Math.random.
//
// The drawing: one HDB slab block in section, the Circle Line wound up it. The C as it was
// built (CC4 Promenade to CC29 HarbourFront) runs along the access corridors, floor by floor,
// spaced by real run time, climbing at the stair towers; the three-station Dhoby Ghaut stub
// (CC1 to CC3) runs along the void deck. Each station is a cut-away flat behind the corridor,
// sized by its real daily passengers. Stage 6 is the lift shaft bolted to the end of the block
// (as HDB's Lift Upgrading Programme bolted lifts onto old blocks): from HarbourFront at the
// top it drops below the ground to the three new deep stations, drawn at their real depth in
// storeys (LTA: "20-metre-deep ... equivalent to the height of a 6-storey HDB block"), then
// rises through Marina Bay and Bayfront back to Promenade. Before the loop closes, that shaft
// is the gap.

import * as G from './geometry.js';
import * as S from './svg.js';
import { buildService, positionAt, profile } from './schedule.js';
import { fmt } from './data.js';
import HOUSE from '../../../shared/house-style.json' with { type: 'json' };

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const FRAMES = 450; // 15.0 s
export const FONT_FAMILY = HOUSE.type.latin; // JetBrains Mono (fonts/JetBrainsMono-VF.ttf)
export const ZH_FAMILY = 'Noto Sans SC';     // fonts/NotoSansSC-subset.ttf (SIL OFL)
const C = { ...HOUSE.palette, ...HOUSE.tints };
export const PALETTE = C;
const MONO = `'${FONT_FAMILY}', monospace`;
const ZH = `'${ZH_FAMILY}', '${FONT_FAMILY}', sans-serif`;
const TRACK = 0.08;

// derived tones, all mixed from house colours
const T = {
  soil: S.mix(C.night, C.night_lo, 0.6),
  strata: S.mix(C.night, C.storm, 0.22),
  slab: S.mix(C.night, C.storm, 0.62),
  slabLo: S.mix(C.night, C.storm, 0.36),
  bay: S.mix(C.night, C.storm, 0.24),
  lane: S.mix(C.night, C.storm_hi, 0.6),
  roomFloor: S.mix(C.night, C.storm, 0.17),
  roomWall: S.mix(C.night_lo, C.storm, 0.12),
  roomWallLit: S.mix(C.night, C.cyan, 0.24),
  roomEdge: S.mix(C.night, C.paper, 0.6),
  dim: S.mix(C.night, C.paper, 0.7),
  faint: S.mix(C.night, C.paper, 0.42),
  cw: S.mix(C.paper, C.cyan, 0.18), // clockwise trains: paper leaning cyan
  acw: C.cyan,                       // anticlockwise trains
  spur: S.mix(C.paper, C.storm, 0.35),
  gap: C.violet,
};

// ------------------------------------------------------------------ timeline
export const TL = {
  gapEnd: 48,     // 0 to 1.6 s: the C, with Stage 6 as a gap
  closeEnd: 72,   // 1.6 to 2.4 s: Stage 6 draws in, 12 JUL 2026
  dayEnd: 426,    // 2.4 to 14.2 s: one weekday, 05:00 to 01:00
  t0: 5 * 60,
  t1: 25 * 60,
};
export function frameState(frame, mode = 'video', minute) {
  if (mode !== 'video') return { phase: 'day', t: minute, closeK: 1 };
  if (frame < TL.gapEnd) return { phase: 'gap', t: TL.t0, closeK: 0 };
  if (frame < TL.closeEnd) return { phase: 'close', t: TL.t0, closeK: (frame - TL.gapEnd) / (TL.closeEnd - TL.gapEnd) };
  if (frame < TL.dayEnd) return { phase: 'day', t: TL.t0 + ((frame - TL.closeEnd) / (TL.dayEnd - TL.closeEnd)) * (TL.t1 - TL.t0), closeK: 1 };
  return { phase: 'still', t: TL.t1, closeK: 1 };
}
export const MIN_PER_FRAME = (TL.t1 - TL.t0) / (TL.dayEnd - TL.closeEnd);

// ------------------------------------------------------------------ world
export const GEO = {
  F: 9,          // storeys of flats (odd, so the corridor ends on the far side from Promenade)
  hs: 2.6,       // one storey
  vd: 3.3,       // void deck height
  x0: -12, x1: 12, // corridor run
  tower: 13.8,   // stair tower track x (both ends)
  shaft: 17.4,   // Stage 6 lift shaft x
  riser: -17.0,  // Bayfront -> Promenade riser x
  front: -1.9,   // corridor front edge (parapet)
  laneAcw: -0.6, laneCw: -1.25,
  back: 4.6,     // flats' back wall
  storeyM: 20 / 6, // metres per storey, LTA's own comparison
};
const zFloor = (f) => GEO.vd + f * GEO.hs;
export const ROOF = zFloor(GEO.F);
const depthZ = (m) => -(m / GEO.storeyM) * GEO.hs;

// station layout: world anchor [x, z], level ('floor'|'void'|'deep'), room box
export function layout(ds) {
  const st = Object.fromEntries(ds.stations.map((s) => [s.code, s]));
  const maxR = Math.max(...ds.stations.map((s) => s.riders || 0));
  const out = {};
  // the C on the corridors: CC4 .. CC29 by cumulative run time
  const iEnd = ds.loop.indexOf('CC29');
  const cum = [0];
  for (let i = 0; i < iEnd; i++) cum.push(cum[i] + ds.link[i].min);
  const runLen = GEO.x1 - GEO.x0, total = GEO.F * runLen, m = 1.6;
  ds.loop.slice(0, iEnd + 1).forEach((c, i) => {
    const s = m + (cum[i] / cum[iEnd]) * (total - 2 * m);
    let f = Math.min(GEO.F - 1, Math.floor(s / runLen));
    let o = s - f * runLen;
    o = Math.min(runLen - 1.3, Math.max(1.3, o));
    const x = f % 2 === 0 ? GEO.x0 + o : GEO.x1 - o;
    out[c] = { code: c, x, z: zFloor(f), floor: f + 1, level: 'floor' };
  });
  // void deck: the Dhoby Ghaut stub, CC1 nearest the far end
  [['CC1', 8.5], ['CC2', 2.5], ['CC3', -3.5]].forEach(([c, x]) => (out[c] = { code: c, x, z: 0, floor: 0, level: 'void' }));
  // below ground: Stage 6 at real depth (LTA), Marina Bay and Bayfront drawn, not to depth
  out.CC30 = { code: 'CC30', x: 10.5, z: depthZ(st.CC30.depthM ?? 20), level: 'deep', realDepth: true };
  out.CC31 = { code: 'CC31', x: 3.8, z: depthZ(st.CC31.depthM ?? 28), level: 'deep', realDepth: true };
  out.CC32 = { code: 'CC32', x: -2.9, z: depthZ(st.CC32.depthM ?? 30), level: 'deep', realDepth: true };
  out.CC33 = { code: 'CC33', x: -8.2, z: -5.2 * GEO.hs, level: 'deep' };
  out.CC34 = { code: 'CC34', x: -13.2, z: -3.4 * GEO.hs, level: 'deep' };
  // rooms
  const floorCodes = Object.values(out);
  for (const a of floorCodes) {
    const s = st[a.code];
    const k = s.riders ? Math.sqrt(s.riders / maxR) : null;
    let w = k != null ? 1.4 + 3.4 * k : 4.4;
    // never wider than the gap to the neighbours on the same level
    for (const b of floorCodes) if (b !== a && b.z === a.z) w = Math.min(w, 2 * Math.abs(b.x - a.x) - 0.9);
    a.k = k;
    a.room = {
      w, d: k != null ? 1.3 + 1.6 * k : 3.2, h: k != null ? 0.55 + 0.8 * k : 1.6,
      dots: s.riders ? Math.max(1, Math.round(s.riders / 1000)) : 0,
    };
    a.s6 = s.stage === 'S6';
  }
  return out;
}

// polylines of every link, per direction lane: key 'A>B'
export function buildPaths(ds, L) {
  const wp = []; // loop waypoints, ACW order: { x, z, code? }
  const iEnd = ds.loop.indexOf('CC29');
  let prev = null;
  for (let i = 0; i <= iEnd; i++) {
    const a = L[ds.loop[i]];
    if (prev && prev.z !== a.z) {
      // climb at the end tower(s) of every floor in between
      for (let f = prev.floor; f < a.floor; f++) {
        const side = (f - 1) % 2 === 0 ? 1 : -1;
        const z0 = zFloor(f - 1), z1 = zFloor(f);
        wp.push({ x: side * (GEO.x1 + 0.6), z: z0 }, { x: side * GEO.tower, z: z0 }, { x: side * GEO.tower, z: z1 }, { x: side * (GEO.x1 + 0.6), z: z1 });
      }
    }
    wp.push({ x: a.x, z: a.z, code: a.code });
    prev = a;
  }
  // Stage 6: out along the top corridor, over to the shaft, down, and through the deep boxes
  const zTop = L.CC29.z;
  wp.push({ x: GEO.x1 + 0.6, z: zTop, s6: true }, { x: GEO.shaft, z: zTop, s6: true }, { x: GEO.shaft, z: L.CC30.z, s6: true });
  for (const c of ['CC30', 'CC31', 'CC32']) wp.push({ x: L[c].x, z: L[c].z, code: c, s6: true });
  wp.push({ x: L.CC33.x, z: L.CC33.z, code: 'CC33' }, { x: L.CC34.x, z: L.CC34.z, code: 'CC34' });
  wp.push({ x: GEO.riser, z: L.CC34.z }, { x: GEO.riser, z: zFloor(0) }, { x: GEO.x0 - 0.6, z: zFloor(0) });
  wp.push({ x: L.CC4.x, z: L.CC4.z, code: 'CC4' });

  const paths = {};
  const idx = wp.map((w, i) => (w.code ? i : -1)).filter((i) => i >= 0);
  for (let k = 0; k < idx.length - 1; k++) {
    const seg = wp.slice(idx[k], idx[k + 1] + 1);
    const a = wp[idx[k]].code, b = wp[idx[k + 1]].code;
    const s6 = ['CC29>CC30', 'CC30>CC31', 'CC31>CC32', 'CC32>CC33'].includes(`${a}>${b}`);
    paths[`${a}>${b}`] = { pts: seg.map((w) => [w.x, GEO.laneAcw, w.z]), s6 };
    paths[`${b}>${a}`] = { pts: [...seg].reverse().map((w) => [w.x, GEO.laneCw, w.z]), s6 };
  }
  // the stub along the void deck, then up the near stair tower to Promenade
  const stub = [{ x: L.CC1.x, z: 0, code: 'CC1' }, { x: L.CC2.x, z: 0, code: 'CC2' }, { x: L.CC3.x, z: 0, code: 'CC3' },
    { x: -GEO.tower, z: 0 }, { x: -GEO.tower, z: zFloor(0) }, { x: GEO.x0 - 0.6, z: zFloor(0) }, { x: L.CC4.x, z: L.CC4.z, code: 'CC4' }];
  const sIdx = stub.map((w, i) => (w.code ? i : -1)).filter((i) => i >= 0);
  for (let k = 0; k < sIdx.length - 1; k++) {
    const seg = stub.slice(sIdx[k], sIdx[k + 1] + 1);
    const a = stub[sIdx[k]].code, b = stub[sIdx[k + 1]].code;
    paths[`${a}>${b}`] = { pts: seg.map((w) => [w.x, GEO.laneAcw - 0.15, w.z]), stub: true };
    paths[`${b}>${a}`] = { pts: [...seg].reverse().map((w) => [w.x, GEO.laneCw + 0.15, w.z]), stub: true };
  }
  for (const p of Object.values(paths)) {
    p.cum = [0];
    for (let i = 1; i < p.pts.length; i++) p.cum.push(p.cum[i - 1] + G.len(G.sub(p.pts[i], p.pts[i - 1])));
    p.len = p.cum[p.cum.length - 1];
  }
  return paths;
}
const pointAlong = (p, u) => {
  const d = G.clamp(u) * p.len;
  let i = 1;
  while (i < p.cum.length - 1 && p.cum[i] < d) i++;
  const span = p.cum[i] - p.cum[i - 1] || 1;
  return G.vlerp(p.pts[i - 1], p.pts[i], (d - p.cum[i - 1]) / span);
};
const easeRun = (f) => {
  // accelerate, cruise, brake: a smooth S on the fraction of the link
  const a = 0.18;
  if (f < a) return (f * f) / (2 * a * (1 - a));
  if (f > 1 - a) return 1 - ((1 - f) * (1 - f)) / (2 * a * (1 - a));
  return (f - a / 2) / (1 - a);
};

// ------------------------------------------------------------------ preparation
export function prepare(ds) {
  const L = layout(ds);
  const paths = buildPaths(ds, L);
  const runs = buildService(ds);
  runs.sort((a, b) => a.times[0][1] - b.times[0][1]);
  const st = Object.fromEntries(ds.stations.map((s) => [s.code, s]));
  const prof = profile(runs, TL.t0, TL.t1, 5);
  const pk = prof.reduce((a, b) => (b[1] > a[1] ? b : a));
  // the fit: project the extreme corners at the central azimuth and fit the target box
  const AZ = -5 * G.DEG;
  const corners = [];
  for (const x of [GEO.riser - 1.2, GEO.shaft + 1.4]) for (const y of [GEO.front - 0.3, GEO.back + 0.3])
    for (const z of [L.CC32.z - 1.6, ROOF + 1.9]) corners.push([x, y, z]);
  const P0 = G.makeProjector({ preset: 'axo20', azimuth: AZ, s: 1, cx: 0, cy: 0 });
  const pc = corners.map(P0);
  const minX = Math.min(...pc.map((p) => p[0])), maxX = Math.max(...pc.map((p) => p[0]));
  const minY = Math.min(...pc.map((p) => p[1])), maxY = Math.max(...pc.map((p) => p[1]));
  const box = { x0: 64, x1: 1016, y0: 318, y1: 1592 };
  const s = Math.min((box.x1 - box.x0) / (maxX - minX), (box.y1 - box.y0) / (maxY - minY));
  const cx = (box.x0 + box.x1) / 2 - s * (minX + maxX) / 2;
  const cy = (box.y0 + box.y1) / 2 - s * (minY + maxY) / 2;
  // real map for the key plan
  const lat0 = ds.stations.reduce((a, q) => a + q.lat, 0) / ds.stations.length;
  const lon0 = ds.stations.reduce((a, q) => a + q.lon, 0) / ds.stations.length;
  const km = Object.fromEntries(ds.stations.map((q) => [q.code, [(q.lon - lon0) * 111.32 * Math.cos(lat0 * G.DEG), (q.lat - lat0) * 110.57]]));
  const Pk = G.makeProjector({ preset: 'axo20', azimuth: AZ, s, cx, cy });
  const callY = Pk([L.CC30.x, -0.2, L.CC30.z])[1] + 50;
  return { ds, L, paths, runs, st, prof, peak: pk, profMax: pk[1], AZ, s, cx, cy, km, callY, hero: runs.filter((r) => r.hero) };
}

// ------------------------------------------------------------------ drawing helpers
const poly = (P, pts, close = false) => S.pathD(pts.map(P), close);
function box3(P, x0, x1, y0, y1, z0, z1) {
  const c = (x, y, z) => P([x, y, z]);
  return {
    floor: [c(x0, y0, z0), c(x1, y0, z0), c(x1, y1, z0), c(x0, y1, z0)],
    back: [c(x0, y1, z0), c(x1, y1, z0), c(x1, y1, z1), c(x0, y1, z1)],
    left: [c(x0, y0, z0), c(x0, y1, z0), c(x0, y1, z1), c(x0, y0, z1)],
    right: [c(x1, y0, z0), c(x1, y1, z0), c(x1, y1, z1), c(x1, y0, z1)],
    top: [c(x0, y0, z1), c(x1, y0, z1), c(x1, y1, z1), c(x0, y1, z1)],
    front: [c(x0, y0, z0), c(x1, y0, z0), c(x1, y0, z1), c(x0, y0, z1)],
  };
}
const halo = { stroke: C.night, 'stroke-width': 3.2, 'paint-order': 'stroke', 'stroke-linejoin': 'round' };

// ------------------------------------------------------------------ the frame
export function buildFrame(prep, frame, opt = {}) {
  const mode = opt.mode || 'video';
  const Wd = opt.W || W, Hd = opt.H || H;
  const fs = frameState(frame, mode, opt.minute);
  const t = fs.t;
  const shutter = mode === 'video' && fs.phase === 'day' ? MIN_PER_FRAME : 1.6;
  const az = prep.AZ + (mode === 'video' ? Math.sin((frame / FRAMES) * Math.PI * 2 - Math.PI / 2) * 1.2 * G.DEG : 0);
  const P = G.makeProjector({ preset: 'axo20', azimuth: az, s: prep.s, cx: prep.cx, cy: prep.cy });
  const { L, paths, st, ds } = prep;
  const out = [];
  const s6On = fs.closeK; // 0 gap, 0..1 closing, 1 closed
  const dayOn = fs.phase === 'day' || fs.phase === 'still';

  // ---- ground and section
  const gl = P([GEO.riser - 1.2, GEO.front, 0]), gr = P([GEO.shaft + 1.4, GEO.front, 0]);
  const bl = P([GEO.riser - 1.2, GEO.front, L.CC32.z - 1.6]), br = P([GEO.shaft + 1.4, GEO.front, L.CC32.z - 1.6]);
  out.push(S.path(S.pathD([gl, gr, br, bl], true), { fill: T.soil }));
  // strata every storey, depth scale in metres on the left
  const strata = [];
  for (let k = 1; k * GEO.hs <= -L.CC32.z + 1.2; k++) {
    const z = -k * GEO.hs;
    strata.push([P([GEO.riser - 1.2, GEO.front, z]), P([GEO.shaft + 1.4, GEO.front, z])]);
  }
  out.push(S.path(S.segmentsD(strata), { stroke: T.strata, 'stroke-width': 0.8, 'stroke-dasharray': '2 6', fill: 'none' }));
  for (const m of [10, 20, 30]) {
    const p = P([GEO.riser - 1.2, GEO.front, depthZ(m)]);
    out.push(S.line([p[0] - 6, p[1]], [p[0], p[1]], { stroke: T.faint, 'stroke-width': 1 }));
    out.push(S.text({ x: p[0] - 10, y: p[1] + 3.5, 'font-size': 10, fill: T.faint, 'text-anchor': 'end', 'font-family': MONO }, `-${m} M`));
  }
  {
    const p = P([GEO.riser - 1.2, GEO.front, 0]);
    out.push(S.text({ x: p[0] - 10, y: p[1] + 3.5, 'font-size': 10, fill: T.dim, 'text-anchor': 'end', 'font-family': MONO }, 'GROUND'));
    const q = P([GEO.riser - 1.2, GEO.front, depthZ(20)]);
    out.push(S.text({ x: q[0] - 10, y: q[1] + 16, 'font-size': 9, fill: T.faint, 'text-anchor': 'end', 'font-family': MONO }, '1 STOREY'));
    out.push(S.text({ x: q[0] - 10, y: q[1] + 27, 'font-size': 9, fill: T.faint, 'text-anchor': 'end', 'font-family': MONO }, '= 3.3 M'));
  }
  out.push(S.line(gl, gr, { stroke: T.dim, 'stroke-width': 1.3 }));

  // ---- the block (behind everything that moves)
  out.push(drawBlock(P, prep));

  // ---- rooms (back to front by z then x: same depth plane, so order is cosmetic)
  const active = activeRuns(prep, t, shutter);
  const lit = new Set();
  if (dayOn) for (const r of active) {
    const pos = positionAt(r, t);
    if (pos?.code) lit.add(pos.code);
  }
  const roomItems = Object.values(L).sort((a, b) => b.z - a.z);
  for (const a of roomItems) out.push(drawRoom(P, a, st[a.code], { lit: lit.has(a.code), s6On, phase: fs.phase }));

  // ---- lanes
  const laneSegs = [], stubSegs = [];
  for (const [k, p] of Object.entries(paths)) {
    if (p.s6) continue;
    const pts = p.pts.map(P);
    for (let i = 1; i < pts.length; i++) (p.stub ? stubSegs : laneSegs).push([pts[i - 1], pts[i]]);
  }
  out.push(S.path(S.segmentsD(laneSegs), { stroke: T.lane, 'stroke-width': 1.1, fill: 'none', 'stroke-linecap': 'round' }));
  out.push(S.path(S.segmentsD(stubSegs), { stroke: T.lane, 'stroke-width': 1.1, fill: 'none', 'stroke-dasharray': '5 3' }));
  // Stage 6 lanes: dashed violet gap, drawn in (closing), then thin violet
  for (const [k, p] of Object.entries(paths)) {
    if (!p.s6) continue;
    const d = poly(P, p.pts);
    if (fs.phase === 'gap') {
      out.push(S.path(d, { stroke: T.gap, 'stroke-width': 1.2, fill: 'none', 'stroke-dasharray': '3 5', opacity: 0.75 }));
    } else {
      // the closing stroke runs from HarbourFront down to Marina Bay
      const order = ['CC29>CC30', 'CC30>CC31', 'CC31>CC32', 'CC32>CC33'];
      const rev = order.indexOf(k) < 0;
      const idx = rev ? order.indexOf(k.split('>').reverse().join('>')) : order.indexOf(k);
      const local = G.clamp(s6On * 4 - idx);
      if (local < 1) out.push(S.path(d, { stroke: T.gap, 'stroke-width': 1.2, fill: 'none', 'stroke-dasharray': '3 5', opacity: 0.5 }));
      if (local > 0) {
        const pts = [];
        const n = 40;
        for (let i = 0; i <= n; i++) pts.push(P(pointAlong(p, rev ? 1 - (i / n) * local : (i / n) * local)));
        out.push(S.path(S.pathD(pts), { stroke: T.gap, 'stroke-width': fs.phase === 'close' ? 2.6 : 1.5, fill: 'none', 'stroke-linecap': 'round', opacity: fs.phase === 'close' ? 1 : 0.85 }));
      }
    }
  }
  // the shaft itself (glass lift tower), drawn over the lane
  out.push(drawShaft(P, prep, fs));

  // ---- trains
  if (dayOn) out.push(drawTrains(P, prep, active, t, shutter));

  // ---- labels
  out.push(drawLabels(P, prep, fs));

  // ---- overlay
  out.push(drawOverlay(prep, fs, active, t, mode, Wd, Hd));
  return { svg: S.doc(Wd, Hd, `<g>${out.join('')}</g>`, { background: C.night }), active: active.length };
}

function activeRuns(prep, t, shutter) {
  const out = [];
  for (const r of prep.runs) {
    if (r.times[0][1] > t) break;
    if (r.times[r.times.length - 1][2] >= t - shutter) out.push(r);
  }
  return out;
}

// ------------------------------------------------------------------ block
function drawBlock(P, prep) {
  const out = [];
  const xa = GEO.x0 - 1.0, xb = GEO.x1 + 1.0; // slab ends
  const yf = 0, yb = GEO.back;
  // gables and back plane of every storey (flats), with bay lines: an HDB face, drawn as line
  const back = [], slabs = [], bays = [], fronts = [];
  for (let f = 0; f <= GEO.F; f++) {
    const z = zFloor(f);
    slabs.push([P([xa, GEO.front, z]), P([xb, GEO.front, z])]);
    back.push([P([xa, yb, z]), P([xb, yb, z])]);
    slabs.push([P([xa, GEO.front, z]), P([xa, yb, z])], [P([xb, GEO.front, z]), P([xb, yb, z])]);
    if (f < GEO.F) {
      // parapet rail of this storey's corridor
      fronts.push([P([xa, GEO.front, z + 0.95]), P([xb, GEO.front, z + 0.95])]);
      // party walls between flats (every 2.0 units), back half only, faint
      for (let x = xa + 2; x < xb - 0.5; x += 2) bays.push([P([x, yf, z]), P([x, yf, z + GEO.hs]), P([x, yb, z + GEO.hs])]);
    }
  }
  // stair towers at both ends, with the zigzag of the stair
  const towers = [];
  for (const side of [-1, 1]) {
    const x0 = side * (GEO.x1 + 1.0), x1 = side * (GEO.tower + 0.9);
    const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
    for (const x of [lo, hi]) towers.push([P([x, GEO.front, 0]), P([x, GEO.front, ROOF + 1.2])]);
    towers.push([P([lo, GEO.front, ROOF + 1.2]), P([hi, GEO.front, ROOF + 1.2])]);
    for (let f = 0; f <= GEO.F; f++) {
      const z = f === 0 ? 0 : zFloor(f - 1);
      const z2 = zFloor(f);
      towers.push([P([lo + 0.2, GEO.front, z]), P([hi - 0.2, GEO.front, (z + z2) / 2])]);
      towers.push([P([hi - 0.2, GEO.front, (z + z2) / 2]), P([lo + 0.2, GEO.front, z2])]);
    }
  }
  // void deck pilotis
  const cols = [];
  for (let x = xa + 1; x <= xb - 0.9; x += 4) {
    cols.push([P([x, GEO.front + 0.3, 0]), P([x, GEO.front + 0.3, GEO.vd])], [P([x, yb - 0.3, 0]), P([x, yb - 0.3, GEO.vd])]);
  }
  // roof: lift motor room and water tanks (form)
  const roof = [];
  const rb = (x0, x1, y0, y1, z0, z1) => {
    const b = box3(P, x0, x1, y0, y1, z0, z1);
    roof.push(S.path(S.pathD(b.front, true) + S.pathD(b.top, true) + S.pathD(b.right, true), { fill: 'none', stroke: T.slabLo, 'stroke-width': 1 }));
  };
  rb(-5, -1, 0.6, 3.6, ROOF, ROOF + 1.8);
  rb(4, 7.5, 1.2, 3.8, ROOF, ROOF + 1.2);
  rb(8, 11.5, 1.2, 3.8, ROOF, ROOF + 1.2);
  out.push(S.path(S.segmentsD(back), { stroke: T.bay, 'stroke-width': 1, fill: 'none' }));
  out.push(S.path(bays.map((b) => S.pathD(b)).join(''), { stroke: T.bay, 'stroke-width': 0.8, fill: 'none' }));
  out.push(S.path(S.segmentsD(cols), { stroke: T.slabLo, 'stroke-width': 1.4, fill: 'none' }));
  out.push(S.path(S.segmentsD(towers), { stroke: T.slabLo, 'stroke-width': 0.9, fill: 'none' }));
  out.push(S.path(S.segmentsD(slabs), { stroke: T.slab, 'stroke-width': 1.2, fill: 'none' }));
  out.push(S.path(S.segmentsD(fronts), { stroke: T.slabLo, 'stroke-width': 0.8, fill: 'none', 'stroke-dasharray': '1 3' }));
  out.push(...roof);
  // block number on the gable (form, not data)
  const g = P([xa - 0.1, GEO.front + 0.2, ROOF - 1.0]);
  out.push(S.text({ x: g[0] - 8, y: g[1], 'font-size': 11, fill: T.slab, 'text-anchor': 'end', 'font-family': MONO, 'letter-spacing': 1 }, 'BLK CCL'));
  return S.g({}, out);
}

function drawShaft(P, prep, fs) {
  const { L } = prep;
  const x0 = GEO.shaft - 0.8, x1 = GEO.shaft + 0.8;
  const zt = L.CC29.z + GEO.hs, zb = L.CC30.z - 0.4;
  const col = T.gap;
  const op = fs.phase === 'gap' ? 0.45 : 0.35 + 0.65 * (fs.phase === 'close' ? 1 : 0.5);
  const segs = [];
  for (const x of [x0, x1]) segs.push([P([x, GEO.front, zb]), P([x, GEO.front, zt])]);
  segs.push([P([x0, GEO.front, zt]), P([x1, GEO.front, zt])]);
  for (let z = zt; z > zb; z -= GEO.hs) segs.push([P([x0, GEO.front, z]), P([x1, GEO.front, z])]);
  // the bridge from the top corridor
  segs.push([P([GEO.tower + 0.9, GEO.front, L.CC29.z]), P([x0, GEO.front, L.CC29.z])]);
  return S.path(S.segmentsD(segs), {
    stroke: col, 'stroke-width': 1, fill: 'none', opacity: op,
    'stroke-dasharray': fs.phase === 'gap' ? '3 4' : undefined,
  });
}

// ------------------------------------------------------------------ rooms
function drawRoom(P, a, s, { lit, s6On, phase }) {
  const r = a.room;
  const y0 = a.level === 'deep' ? -0.2 : 0.1;
  const x0 = a.x - r.w / 2, x1 = a.x + r.w / 2, y1 = y0 + r.d, z0 = a.z, z1 = a.z + r.h;
  const b = box3(P, x0, x1, y0, y1, z0, z1);
  const out = [];
  const s6 = a.s6;
  const gap = s6 && phase === 'gap';
  const edge = s6 ? (gap ? T.gap : S.mix(C.violet, C.paper, 0.25)) : lit ? C.cyan : T.roomEdge;
  const sOp = gap ? 0.55 : s6 && phase === 'close' ? 0.4 + 0.6 * s6On : 1;
  if (!gap) {
    out.push(S.path(S.pathD(b.floor, true), { fill: T.roomFloor }));
    out.push(S.path(S.pathD(b.back, true), { fill: lit ? T.roomWallLit : T.roomWall }));
    const side = P([1, 0, 0])[0] < P([0, 0, 0])[0] ? b.right : b.left; // the far side wall
    out.push(S.path(S.pathD(side, true), { fill: lit ? T.roomWallLit : T.roomWall, opacity: 0.8 }));
    // passengers: one dot per 1,000 a day, on the floor
    if (r.dots) {
      const rnd = G.rng(4000 + G.hash01(a.x * 1000) * 1e6);
      const pts = [];
      for (let i = 0; i < r.dots; i++) {
        const u = 0.12 + 0.76 * rnd(), v = 0.15 + 0.7 * rnd();
        pts.push(P([x0 + u * r.w, y0 + v * r.d, z0 + 0.02]));
      }
      out.push(S.path(pts.map((p) => `M${S.f(p[0] - 1.1)} ${S.f(p[1])}h2.2`).join(''), { stroke: lit ? C.paper : C.cyan, 'stroke-width': 1.6, 'stroke-linecap': 'round', opacity: lit ? 1 : 0.85 }));
    }
  }
  // outline: floor, back wall and the open front frame
  const outline = S.pathD(b.floor, true) + S.pathD(b.back, true) + S.pathD([b.floor[0], b.top[0]]) + S.pathD([b.floor[1], b.top[1]]) + S.pathD([b.top[0], b.top[1], b.top[2], b.top[3]], true);
  out.push(S.path(outline, { fill: 'none', stroke: edge, 'stroke-width': lit ? 1.3 : 0.9, opacity: sOp, 'stroke-dasharray': gap ? '3 3' : undefined }));
  return S.g({}, out);
}

// ------------------------------------------------------------------ trains
function drawTrains(P, prep, active, t, shutter) {
  const out = [];
  const heads = [];
  const groups = { acw: [], cw: [], spur: [], hero: [] };
  for (const r of active) {
    const col = r.hero ? 'hero' : r.kind === 'spur' ? 'spur' : r.dir;
    const n = 28;
    const pts = [];
    for (let i = 0; i <= n; i++) {
      const tt = t - shutter * (1 - i / n);
      const pos = positionAt(r, tt);
      if (!pos) continue;
      pts.push(worldAt(prep, pos, r));
    }
    if (!pts.length) continue;
    const sp = pts.map(P);
    groups[col].push(sp);
    if (positionAt(r, t)) heads.push([sp[sp.length - 1], col]);
  }
  const colour = { acw: T.acw, cw: T.cw, spur: T.spur, hero: C.magenta };
  for (const k of ['spur', 'cw', 'acw', 'hero']) {
    const segs = [];
    for (const sp of groups[k]) for (let i = 1; i < sp.length; i++) segs.push([sp[i - 1], sp[i]]);
    // tail: wide and faint, then a thinner bright core
    out.push(S.path(S.segmentsD(segs), { stroke: colour[k], 'stroke-width': k === 'hero' ? 4.2 : 3.4, opacity: 0.28, 'stroke-linecap': 'round', fill: 'none' }));
    const core = [];
    for (const sp of groups[k]) for (let i = Math.max(1, sp.length - 9); i < sp.length; i++) core.push([sp[i - 1], sp[i]]);
    out.push(S.path(S.segmentsD(core), { stroke: colour[k], 'stroke-width': k === 'hero' ? 3.4 : 2.4, 'stroke-linecap': 'round', fill: 'none' }));
  }
  for (const [p, k] of heads) out.push(S.el('circle', { cx: S.f(p[0]), cy: S.f(p[1]), r: k === 'hero' ? 3.6 : 2.4, fill: k === 'hero' ? C.magenta : C.paper }));
  return S.g({}, out);
}
function worldAt(prep, pos, r) {
  const { L, paths } = prep;
  if (pos.code) {
    const a = L[pos.code];
    // standing: on the lane the run uses
    const lane = r.kind === 'spur' ? (r.dir === 'out' ? GEO.laneAcw : GEO.laneCw) : r.dir === 'acw' ? GEO.laneAcw : GEO.laneCw;
    return [a.x, lane, a.z];
  }
  const p = paths[`${pos.a}>${pos.b}`];
  if (!p) return [L[pos.a].x, GEO.laneAcw, L[pos.a].z];
  return pointAlong(p, easeRun(pos.f));
}

// ------------------------------------------------------------------ labels
function drawLabels(P, prep, fs) {
  const { L, st } = prep;
  const out = [];
  const CH = 6.0, ZW = 10; // advance of one mono character at 10 px, one Chinese character
  const placed = [];
  const items = Object.values(L).sort((a, b) => a.z - b.z || a.x - b.x);
  for (const a of items) {
    const s = st[a.code];
    const deep = a.level === 'deep';
    const s6 = a.s6;
    const gap = s6 && fs.phase === 'gap';
    const r = a.room;
    const yb = (deep ? -0.2 : 0.1) + r.d;
    const code = s.code + (s.legacy ? `/${s.legacy}` : '');
    const name = s.name.toUpperCase();
    const fig = s.riders ? s.riders.toLocaleString('en-US') : s6 ? `${s.depthM} M DEEP · ${gap ? 'NOT YET OPEN' : 'NEW, NO FIGURE YET'}` : 'NO FIGURE';
    const codeT = S.el('tspan', { fill: s6 ? C.violet : T.faint, 'font-size': 8.5 }, S.esc(code + ' '));
    const nameT = S.el('tspan', { fill: gap ? T.gap : C.paper }, S.esc(name + ' '));
    const zhT = s.zh ? S.el('tspan', { 'font-family': ZH, fill: T.dim, 'font-size': 9.5 }, S.esc(s.zh + ' ')) : '';
    const figT = S.el('tspan', { fill: s.riders ? C.cyan : gap ? T.gap : S.mix(C.violet, C.paper, 0.3), 'font-size': s.riders ? 10 : 8.5 }, S.esc(fig));
    if (deep) {
      // below the box, two lines
      const p = P([a.x - r.w / 2, -0.2, a.z]);
      out.push(S.el('text', { x: S.f(p[0]), y: S.f(p[1] + 14), 'font-size': 10, 'font-family': MONO, 'letter-spacing': 0.3, ...halo }, codeT, nameT));
      out.push(S.el('text', { x: S.f(p[0]), y: S.f(p[1] + 27), 'font-size': 10, 'font-family': MONO, ...halo }, zhT, figT));
      continue;
    }
    // one line on the room's back wall, like a unit number plate, starting at its left edge
    const p = P([a.x - r.w / 2 + 0.15, 0.1, a.z + r.h]);
    const x = p[0];
    let y = p[1] - 2;
    const width = (withZh) => (code.length + 1) * CH * 0.85 + (name.length + 1) * CH + (withZh && s.zh ? (s.zh.length + 1) * ZW : 0) + fig.length * CH;
    const hit = (yy, w) => placed.some((q) => Math.abs(q.y - yy) < 11 && q.x < x + w && q.x1 > x - 4);
    let withZh = true;
    if (hit(y, width(true))) withZh = false;
    while (hit(y, width(withZh))) y += 12;
    placed.push({ x, x1: x + width(withZh), y });
    out.push(S.el('text', { x: S.f(x), y: S.f(y), 'font-size': 10, 'font-family': MONO, 'letter-spacing': 0.2, ...halo }, codeT, nameT, withZh ? zhT : '', figT));
  }
  return S.g({}, out);
}

// ------------------------------------------------------------------ overlay
function drawOverlay(prep, fs, active, t, mode, Wd, Hd) {
  const out = [];
  const { ds } = prep;
  const ltxt = (x, y, size, fill, str, extra = {}) =>
    S.text({ x, y, 'font-size': size, fill, 'font-family': MONO, 'letter-spacing': S.f(size * TRACK), ...extra }, str);
  // title
  out.push(ltxt(54, 84, 34, C.paper, 'KINETIC CITY: SINGAPORE'));
  out.push(S.el('text', { x: 54, y: 122, 'font-size': 22, fill: C.paper, 'font-family': MONO, 'letter-spacing': 1.2 },
    S.el('tspan', { 'font-family': ZH }, '环线'), S.esc(' / CIRCLE LINE')));
  out.push(ltxt(54, 150, 11.5, T.dim, 'BUILT AS A C. STAGE 6 CLOSES THE LOOP, 12 JUL 2026.'));
  out.push(ltxt(54, 167, 11.5, T.dim, `33 STATIONS · ONE WEEKDAY · TRAINS MODELLED FROM PUBLISHED HEADWAYS`));

  // clock (or the date during the intro)
  let big, sub1, sub2;
  if (fs.phase === 'gap') { big = '2012'; sub1 = 'THE C IS COMPLETE'; sub2 = 'STAGE 6 IS A GAP'; }
  else if (fs.phase === 'close') { big = '2026'; sub1 = 'STAGE 6 OPENS 12 JUL'; sub2 = 'THE LOOP CLOSES'; }
  else {
    big = fmt(t);
    const onLine = active.filter((r) => positionAt(r, t)).length;
    sub1 = fs.phase === 'still' ? 'LAST TRAIN IN · LOOP STILL' : `${onLine} TRAINS ON THE LINE`;
    sub2 = 'WEEKDAY · SGT · MODELLED';
  }
  out.push(ltxt(1026, 104, 66, C.violet, big, { 'text-anchor': 'end', 'font-weight': 300 }));
  out.push(ltxt(1026, 130, 12, C.paper, sub1, { 'text-anchor': 'end' }));
  out.push(ltxt(1026, 148, 11, T.dim, sub2, { 'text-anchor': 'end' }));

  // day strip: trains on the line every 5 minutes
  const sx0 = 54, sx1 = 1026, sy = 262, sh = 50;
  const tx = (m) => sx0 + ((m - TL.t0) / (TL.t1 - TL.t0)) * (sx1 - sx0);
  const bw = ((sx1 - sx0) / ((TL.t1 - TL.t0) / 5)) * 0.62;
  const now = fs.phase === 'gap' || fs.phase === 'close' ? -1 : t;
  const before = [], after = [];
  for (const [m, n] of prep.prof) {
    const h = (n / prep.profMax) * sh;
    (m <= now ? before : after).push(`M${S.f(tx(m))} ${sy}v${S.f(-h)}`);
  }
  out.push(S.path(after.join(''), { stroke: C.cyan_lo, 'stroke-width': bw, opacity: 0.8 }));
  out.push(S.path(before.join(''), { stroke: C.cyan, 'stroke-width': bw }));
  out.push(S.line([sx0, sy + 0.5], [sx1, sy + 0.5], { stroke: T.faint, 'stroke-width': 1 }));
  for (let h = 6; h <= 24; h += 3) {
    const x = tx(h * 60);
    out.push(S.line([x, sy], [x, sy + 4], { stroke: T.faint }));
    out.push(ltxt(x, sy + 17, 10, T.faint, String(h % 24).padStart(2, '0'), { 'text-anchor': 'middle' }));
  }
  const [pm, pn] = prep.peak;
  out.push(S.line([tx(pm), sy - sh - 6], [tx(pm), sy - (pn / prep.profMax) * sh], { stroke: C.violet, 'stroke-width': 1 }));
  out.push(ltxt(tx(pm) + (tx(pm) > 640 ? -4 : 4), sy - sh - 8, 9.5, C.violet, `PEAK ${pn} TRAINS · ${fmt(pm)}`, { 'text-anchor': tx(pm) > 640 ? 'end' : 'start' }));
  out.push(ltxt(tx(pm) > 640 ? sx0 : sx1, sy - sh - 8, 9.5, T.dim, 'TRAINS ON THE LINE, EVERY 5 MIN (MODELLED)', { 'text-anchor': tx(pm) > 640 ? 'start' : 'end' }));
  if (now >= 0) out.push(S.line([tx(Math.min(now, TL.t1)), sy - sh - 2], [tx(Math.min(now, TL.t1)), sy + 6], { stroke: C.violet, 'stroke-width': 1.6 }));

  // Stage 6 call-out next to the shaft
  {
    const x = 1016, y = prep.callY;
    const gap = fs.phase === 'gap';
    out.push(ltxt(x, y, 12, C.violet, gap ? 'STAGE 6: THE GAP' : 'STAGE 6: THE LOOP CLOSED', { 'text-anchor': 'end' }));
    out.push(ltxt(x, y + 16, 10, T.dim, gap ? 'HARBOURFRONT TO MARINA BAY,' : 'OPENED 12 JUL 2026', { 'text-anchor': 'end' }));
    out.push(ltxt(x, y + 30, 10, T.dim, gap ? 'OPEN ENDS, 2012 TO 2026' : 'KEPPEL · CANTONMENT · PRINCE', { 'text-anchor': 'end' }));
    if (!gap) out.push(ltxt(x, y + 44, 10, T.dim, 'EDWARD ROAD, AT REAL DEPTH', { 'text-anchor': 'end' }));
  }

  // key plan: the real map of the line, trains as dots
  out.push(drawKeyPlan(prep, fs, active, t));

  // legend (bottom right) and credit (bottom left)
  const lx = 812, ly = 1786;
  const legend = [
    [C.cyan, 'ANTICLOCKWISE'], [T.cw, 'CLOCKWISE'], [T.spur, 'DHOBY GHAUT SPUR'], [C.magenta, 'ONE TRAIN, ALL DAY'], [C.violet, 'STAGE 6'],
  ];
  legend.forEach(([c, l], i) => {
    out.push(S.line([lx, ly + i * 15 - 3.5], [lx + 22, ly + i * 15 - 3.5], { stroke: c, 'stroke-width': 3, 'stroke-linecap': 'round' }));
    out.push(ltxt(lx + 30, ly + i * 15, 10, T.dim, l));
  });
  out.push(ltxt(lx, ly - 34, 10, T.dim, '1 DOT = 1,000 PASSENGERS A DAY'));
  out.push(ltxt(lx, ly - 19, 10, T.dim, 'ROOM = DAILY PASSENGERS'));
  const cr = { opacity: 0.7 };
  const cy0 = 1836;
  out.push(ltxt(54, cy0, 11, C.paper, `TIMES: SGTRAINS FIRST/LAST TRAIN (LTA, SMRT), AS AT ${(ds.service.timetableAsAt || '').toUpperCase().split(',')[0]} · HEADWAYS: LTA, JUN 2026`, cr));
  out.push(ltxt(54, cy0 + 16, 11, C.paper, 'TRAINS MODELLED FROM HEADWAYS · RIDERSHIP: WIKIPEDIA (CC BY-SA), LTA DATAMALL JUN 2024', cr));
  out.push(ltxt(54, cy0 + 32, 11, C.paper, 'STATIONS: WIKIDATA (CC0), DATA.GOV.SG (SINGAPORE OPEN DATA LICENCE)', cr));
  out.push(ltxt(54, cy0 + 48, 11, C.paper, 'CH. 11 / SINGAPORE CCL · DRAWN IN CODE FROM REAL DATA', cr));
  return S.g({}, out);
}

function drawKeyPlan(prep, fs, active, t) {
  const { km, ds } = prep;
  const bx = 54, by = 1648, bw = 200, bh = 140;
  const xs = Object.values(km).map((p) => p[0]), ys = Object.values(km).map((p) => p[1]);
  const k = Math.min(bw / (Math.max(...xs) - Math.min(...xs)), bh / (Math.max(...ys) - Math.min(...ys)));
  const ox = bx + (bw - k * (Math.max(...xs) - Math.min(...xs))) / 2 - k * Math.min(...xs);
  const oy = by + bh - (bh - k * (Math.max(...ys) - Math.min(...ys))) / 2 + k * Math.min(...ys);
  const M = (c) => [ox + km[c][0] * k, oy - km[c][1] * k];
  const out = [];
  const loop = [...ds.loop, ds.loop[0]];
  const s6 = new Set(['CC29>CC30', 'CC30>CC31', 'CC31>CC32', 'CC32>CC33']);
  const base = [], gapSegs = [];
  for (let i = 0; i < loop.length - 1; i++) (s6.has(`${loop[i]}>${loop[i + 1]}`) ? gapSegs : base).push([M(loop[i]), M(loop[i + 1])]);
  for (let i = 0; i < 3; i++) base.push([M(ds.spur[i]), M(ds.spur[i + 1])]);
  out.push(S.path(S.segmentsD(base), { stroke: T.lane, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' }));
  out.push(S.path(S.segmentsD(gapSegs), {
    stroke: C.violet, 'stroke-width': fs.phase === 'gap' ? 1.4 : 2, fill: 'none',
    'stroke-dasharray': fs.phase === 'gap' ? '3 3' : undefined, opacity: fs.phase === 'close' ? 0.4 + 0.6 * fs.closeK : 1,
  }));
  for (const c of Object.keys(km)) {
    const p = M(c);
    out.push(S.el('circle', { cx: S.f(p[0]), cy: S.f(p[1]), r: 1.6, fill: prep.st[c].stage === 'S6' ? C.violet : T.dim }));
  }
  if (fs.phase === 'day') {
    const dots = { acw: [], cw: [], spur: [], hero: [] };
    for (const r of active) {
      const pos = positionAt(r, t);
      if (!pos) continue;
      const p = pos.code ? M(pos.code) : G.vlerp([...M(pos.a), 0], [...M(pos.b), 0], pos.f);
      dots[r.hero ? 'hero' : r.kind === 'spur' ? 'spur' : r.dir].push(p);
    }
    const col = { acw: C.cyan, cw: T.cw, spur: T.spur, hero: C.magenta };
    for (const kk of ['spur', 'cw', 'acw', 'hero'])
      for (const p of dots[kk]) out.push(S.el('circle', { cx: S.f(p[0]), cy: S.f(p[1]), r: kk === 'hero' ? 3 : 2, fill: col[kk] }));
  }
  out.push(S.text({ x: bx, y: by - 10, 'font-size': 9.5, fill: T.dim, 'font-family': MONO, 'letter-spacing': 0.8 }, 'KEY PLAN · THE REAL LINE'));
  return S.g({}, out);
}
