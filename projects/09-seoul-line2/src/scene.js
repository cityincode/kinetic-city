// scene.js - (dataset, frame) -> one SVG drawing. Pure function of its inputs: no clocks, no
// Math.random, so every frame renders byte-identically every time.
//
// Seoul's tower: a stacked apartment slab (the 아파트 block, the city's most repeated building)
// split in two by the Han. Line 2 crosses the river twice, so the loop is drawn as two banks:
//   the lower block is GANGBUK (강북), the 20 north-bank stations, Hapjeong 238 at the foot,
//     climbing through City Hall to Gangbyeon 214;
//   the Jamsil crossing (잠실철교, Gangbyeon -> Jamsillaru) is a truss span over the river void,
//     where the tower stands on bare pilotis in the water;
//   the upper block is GANGNAM (강남), the 23 south-bank stations, Jamsillaru 215 to Dangsan 237;
//   the Dangsan crossing (당산철교, Dangsan -> Hapjeong) closes the loop as a glass tube that
//     drops from the crown to the foot, through the river again.
// The ramp is a rounded-rectangle (superellipse) helix around the slab, not a circle. Stations
// are cut-away rooms sized by real weekday boardings; trains run from Seoul Metro's own timetable.

import * as G from './geometry.js';
import * as S from './svg.js';
import { positionAt, makeIndex, stationActivity, ease } from './schedule.js';
import { FPS, FRAMES, dayWindow, minuteAt, minutesPerFrame } from './timeline.js';
import HOUSE from '../../../shared/house-style.json' with { type: 'json' };

export { FPS, FRAMES };
export const W = 1080;
export const H = 1920;
export const FONT_FAMILY = HOUSE.type.latin; // JetBrains Mono, loaded by render.mjs
export const KR_FAMILY = 'Noto Sans KR';     // fonts/NotoSansKR-VF.ttf (SIL OFL)
export const LINE2_GREEN = '#00A84D';        // Seoul Metro Line 2 colour: one small badge only
const C = { ...HOUSE.palette, ...HOUSE.tints };
export const PALETTE = C;

// derived tones, all mixed from house colours
const T = {
  deck: S.mix(C.night, C.storm, 0.2),
  deckRim: S.mix(C.night, C.storm, 0.42),
  deckRimIn: S.mix(C.night, C.storm, 0.3),
  lane: S.mix(C.night, C.storm_hi, 0.55),
  edge: S.mix(C.night, C.paper, 0.55),
  facade: S.mix(C.night, C.storm, 0.13),
  facadeSide: S.mix(C.night_lo, C.storm, 0.1),
  facadeLine: S.mix(C.night, C.storm, 0.62),
  facadeFine: S.mix(C.night, C.storm, 0.36),
  roof: S.mix(C.night, C.storm, 0.24),
  window: S.mix(C.night, C.paper, 0.34),
  windowCy: S.mix(C.night, C.cyan, 0.42),
  pilotis: S.mix(C.night, C.storm, 0.7),
  roomFloor: S.mix(C.night, C.storm, 0.16),
  roomWall: S.mix(C.night_lo, C.storm, 0.12),
  roomWallLit: S.mix(C.night, C.cyan, 0.2),
  roomEdge: S.mix(C.night, C.paper, 0.62),
  water: S.mix(C.night, C.cyan, 0.17),
  waterLine: S.mix(C.night, C.cyan, 0.62),
  bank: S.mix(C.night, C.storm, 0.8),
  plinth: C.night_hi,
  plinthSide: S.mix(C.night_lo, C.storm, 0.18),
  hall: S.mix(C.night, C.night_hi, 0.9),
  grid: S.mix(C.night_hi, C.storm, 0.35),
  dim: S.mix(C.night, C.paper, 0.7),
  faint: S.mix(C.night, C.paper, 0.42),
  outer: S.mix(C.paper, C.cyan, 0.18), // 외선 (outer) trains: paper leaning cyan
  inner: C.cyan,                       // 내선 (inner) trains
  truss: S.mix(C.night, C.paper, 0.5),
};
const TRACK = 0.08;
const MONO = `'${FONT_FAMILY}', monospace`;
const KR = `'${KR_FAMILY}', '${FONT_FAMILY}', sans-serif`;
const HANGUL = /[ᄀ-ᇿ㄰-㆏가-힯　-〿]/;

// ------------------------------------------------------------------ world constants
export const GEO = {
  A: 9.4, B: 6.8, pw: 4, // ramp centre-line: superellipse |x/A|^4 + |y/B|^4 = 1 (a rounded slab)
  half: 1.45,            // ramp half width
  lane: 0.7,             // lanes at -/+ lane from the centre-line: inner 내선, outer 외선
  thick: 0.45,
  turns: 5,
  bridgeTurns: 0.42,     // how much of a turn the Jamsil crossing span takes
  zFoot: 5, zL: 33, zU: 41, zTop: 73, // Hapjeong / Gangbyeon / Jamsillaru / Dangsan deck heights
  water: 31.4,           // the Han
  coreX: 4.6, coreY: 2.55, storey: 1.3, bay: 1.15,
  lowTop: 29.9, upBot: 43.2,
  tubeIn: 2.75,          // the Dangsan tube: this far inside the ramp centre-line
  tubeSep: 0.5,
  phi0: 0.56,            // plan position (fraction of the loop) of the foot and the crown
  plinth: 23,
  mapR: 21.5,
};
GEO.coreTop = GEO.zTop + 4.6;

// ------------------------------------------------------------------ the superellipse, by arc length
const SE = (() => {
  const N = 4096, pts = [], cum = [0];
  const sp = (c) => Math.sign(c) * Math.pow(Math.abs(c), 2 / GEO.pw);
  for (let i = 0; i <= N; i++) {
    const th = (i / N) * G.TAU;
    pts.push([GEO.A * sp(Math.cos(th)), GEO.B * sp(Math.sin(th))]);
    if (i) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  }
  const L = cum[N], M = 2048, uni = [];
  let j = 0;
  for (let k = 0; k <= M; k++) {
    const target = (k / M) * L;
    while (j < N - 1 && cum[j + 1] < target) j++;
    const f = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    uni.push([G.lerp(pts[j][0], pts[j + 1][0], f), G.lerp(pts[j][1], pts[j + 1][1], f)]);
  }
  return { uni, M, L };
})();
export const PERIMETER = SE.L;

// point, unit tangent and outward normal at loop fraction phi (any real; 1 = one lap)
export function ring(phi) {
  const x = (((phi % 1) + 1) % 1) * SE.M;
  const k = Math.min(SE.M - 1, Math.floor(x)), f = x - k;
  const a = SE.uni[k], b = SE.uni[k + 1];
  const km = (k - 2 + SE.M) % SE.M, kp = (k + 3) % SE.M;
  const tx = SE.uni[kp][0] - SE.uni[km][0], ty = SE.uni[kp][1] - SE.uni[km][1];
  const tl = Math.hypot(tx, ty) || 1;
  return { p: [G.lerp(a[0], b[0], f), G.lerp(a[1], b[1], f)], t: [tx / tl, ty / tl], n: [ty / tl, -tx / tl] };
}
const at = (phi, off, z) => {
  const r = ring(phi);
  return [r.p[0] + r.n[0] * off, r.p[1] + r.n[1] * off, z];
};

// ------------------------------------------------------------------ preparation
export function prepare(ds) {
  const st = ds.stations, n = st.length;
  const [cross1, cross2] = ds.crossings; // [Gangbyeon, Jamsillaru], [Dangsan, Hapjeong]
  const foot = cross2[1];
  const ord = Array.from({ length: n }, (_, p) => (foot + p) % n); // spiral order: Hapjeong first
  const pos = new Array(n);
  ord.forEach((i, p) => (pos[i] = p));
  const bridgeP = pos[cross1[0]];
  // link weights: scheduled run time plus a half-minute stop, the bridge span stretched
  const w = ord.slice(0, n - 1).map((i) => ds.link[i] + 0.5);
  const rest = w.reduce((a, b) => a + b, 0) - w[bridgeP];
  const q = GEO.bridgeTurns / GEO.turns;
  w[bridgeP] = (rest * q) / (1 - q);
  const s = [0];
  for (let p = 0; p < n - 1; p++) s.push(s[p] + w[p]);
  const Stot = s[n - 1];
  const sB0 = s[bridgeP], sB1 = s[bridgeP + 1];
  const zOf = (x) => (x <= sB0 ? G.lerp(GEO.zFoot, GEO.zL, x / sB0)
    : x <= sB1 ? G.lerp(GEO.zL, GEO.zU, (x - sB0) / (sB1 - sB0))
      : G.lerp(GEO.zU, GEO.zTop, (x - sB1) / (Stot - sB1)));
  const phiOf = (x) => GEO.phi0 + (GEO.turns * x) / Stot;
  const maxR = Math.max(...st.map((x) => x.riders));
  const rooms = st.map((x, i) => {
    const k = Math.sqrt(x.riders / maxR);
    const rnd = G.rng(4202 + i * 37);
    const dots = Math.max(2, Math.round(x.riders / 1000)); // one dot = 1,000 weekday boardings
    return { i, k, w: 0.9 + 3.6 * k, d: 1.35 + 2.8 * k, h: 1.5 + 2.0 * k, dots, pts: Array.from({ length: dots }, () => [rnd(), rnd()]) };
  });
  // real map, fitted into the plinth: equirectangular around the loop centroid (km)
  const lat0 = st.reduce((a, x) => a + x.lat, 0) / n, lon0 = st.reduce((a, x) => a + x.lon, 0) / n;
  const toKm = (x) => [(x.lon - lon0) * 111.32 * Math.cos(lat0 * G.DEG), (x.lat - lat0) * 110.57];
  const km = st.map(toKm);
  const bkm = ds.branches.map((b) => b.stations.map(toKm));
  const rkm = Math.max(...km.concat(bkm.flat()).map(([x, y]) => Math.hypot(x, y)));
  const mapK = GEO.mapR / rkm;
  const MO = [-3.2, -3.2]; // the map sits a little toward the viewer, so less of it is under the tower
  const map = km.map(([x, y]) => [x * mapK + MO[0], y * mapK + MO[1]]);
  const bmap = bkm.map((l) => l.map(([x, y]) => [x * mapK + MO[0], y * mapK + MO[1]]));
  // the Han, schematic: the line through the middles of the two crossing links, flowing west
  const mid = (a, b) => [(map[a][0] + map[b][0]) / 2, (map[a][1] + map[b][1]) / 2];
  const hanE = mid(...cross1), hanW = mid(...cross2);
  const hanDir = G.norm([hanW[0] - hanE[0], hanW[1] - hanE[1], 0]);
  const heroRuns = ds.runs.map((r) => r.set === 0);
  const win = dayWindow(ds.summary);
  const hourMax = Math.max(...ds.hourly.map((h) => h[1]));
  return {
    mapC: MO, ds, n, ord, pos, s, Stot, sB0, sB1, bridgeP, zOf, phiOf, rooms, maxR, map, bmap, mapK, hanE, hanW, hanDir,
    isHero: heroRuns, heroCount: heroRuns.filter(Boolean).length,
    idx: makeIndex(ds.runs), bidx: makeIndex(ds.branchRuns), win, hourMax,
    profileMax: Math.max(...ds.profile.map((p) => p[1])),
  };
}

// station p on the spiral (0 = Hapjeong) -> world point on the centre-line offset `off`
const spiralPt = (prep, x, off) => at(prep.phiOf(x), off, prep.zOf(x));
const laneOff = (dir) => (dir === 'in' ? -GEO.lane : GEO.lane);
const PHI_C = GEO.phi0; // the crown and the foot share this plan position (whole turns)
const tubeXY = (dir) => {
  const r = ring(PHI_C);
  const o = (dir === 'in' ? -1 : 1) * GEO.tubeSep;
  return [r.p[0] - r.n[0] * GEO.tubeIn + r.t[0] * o, r.p[1] - r.n[1] * GEO.tubeIn + r.t[1] * o];
};

// World point of a run at minute t (null if not running). The Dangsan -> Hapjeong link is the
// tube: in from the lane at the crown, down (or up) the tube, out to the lane at the foot.
function worldAt(prep, run, t) {
  const p = positionAt(run, t);
  if (!p) return null;
  const off = laneOff(run.dir), n = prep.n;
  const qa = prep.pos[p.a], qb = prep.pos[p.b];
  if (p.a === p.b) return spiralPt(prep, prep.s[qa], off);
  const tube = (qa === n - 1 && qb === 0) || (qa === 0 && qb === n - 1);
  if (!tube) return spiralPt(prep, G.lerp(prep.s[qa], prep.s[qb], ease(p.f)), off);
  const [tx, ty] = tubeXY(run.dir);
  const zTop = GEO.zTop, zFoot = GEO.zFoot;
  const from = qa === n - 1 ? zTop : zFoot, to = qa === n - 1 ? zFoot : zTop;
  const ends = [at(PHI_C, off, from), [tx, ty, from], [tx, ty, to], at(PHI_C, off, to)];
  const L = [G.len(G.sub(ends[0], ends[1])), Math.abs(to - from), G.len(G.sub(ends[2], ends[3]))];
  let d = ease(p.f) * (L[0] + L[1] + L[2]);
  for (let k = 0; k < 3; k++) {
    if (d <= L[k] || k === 2) return G.vlerp(ends[k], ends[k + 1], G.clamp(d / L[k]));
    d -= L[k];
  }
}

// branch stubs: from the junction station, outward and a little down
function stubFrame(prep, b) {
  const p = prep.pos[prep.ds.branches[b].junction];
  const x = prep.s[p], phi = prep.phiOf(x), r = ring(phi), z = prep.zOf(x);
  const V0 = G.viewMatrix('iso30', 45 * G.DEG);
  const depthOf = (v) => V0[6] * v[0] + V0[7] * v[1];
  const side = depthOf([r.t[0], r.t[1]]) < 0 ? 1 : -1;
  const dirv = G.norm([r.n[0] * 0.55 + r.t[0] * 0.83 * side, r.n[1] * 0.55 + r.t[1] * 0.83 * side, 0]);
  const start = [r.p[0] + r.n[0] * (GEO.half + 0.1), r.p[1] + r.n[1] * (GEO.half + 0.1), z - GEO.thick - 0.2];
  const len = 6.2, drop = 1.3;
  const ptAt = (u) => [start[0] + dirv[0] * len * u, start[1] + dirv[1] * len * u, start[2] - drop * u];
  return { start, dirv, len, ptAt, z };
}
// branch stop k (0 = junction, 1..4 = branch stations) -> stub fraction
const stubU = (k) => (k === 0 ? 0 : 0.22 + 0.26 * (k - 1));

// Text laid flat on a plane: a is the screen image of the text's x direction, b of its y
// (down) direction. Keep it readable: left to right, and never mirrored.
function flatMatrix(a, b, o, s) {
  if (a[0] < 0) { a = [-a[0], -a[1]]; b = [-b[0], -b[1]]; }
  if (a[0] * b[1] - a[1] * b[0] < 0) b = [-b[0], -b[1]];
  return `matrix(${S.f(a[0] / s, 4)} ${S.f(a[1] / s, 4)} ${S.f(b[0] / s, 4)} ${S.f(b[1] / s, 4)} ${S.f(o[0])} ${S.f(o[1])})`;
}

// ------------------------------------------------------------------ 2D helpers for label placement
// convex hull (Andrew's monotone chain) of screen points
export function hull(pts) {
  const p = pts.map((q) => [q[0], q[1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}
const polyBox = (poly) => [Math.min(...poly.map((q) => q[0])), Math.min(...poly.map((q) => q[1])), Math.max(...poly.map((q) => q[0])), Math.max(...poly.map((q) => q[1]))];
// separating-axis test: axis-aligned rect [x0, y0, x1, y1] against a convex polygon
export function rectHitsPoly(r, poly, bb = polyBox(poly)) {
  if (r[2] <= bb[0] || r[0] >= bb[2] || r[3] <= bb[1] || r[1] >= bb[3]) return false;
  const rc = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const nx = b[1] - a[1], ny = a[0] - b[0];
    let pmin = Infinity, pmax = -Infinity, rmin = Infinity, rmax = -Infinity;
    for (const q of poly) { const v = q[0] * nx + q[1] * ny; pmin = Math.min(pmin, v); pmax = Math.max(pmax, v); }
    for (const q of rc) { const v = q[0] * nx + q[1] * ny; rmin = Math.min(rmin, v); rmax = Math.max(rmax, v); }
    if (rmax <= pmin || rmin >= pmax) return false;
  }
  return true;
}

// ------------------------------------------------------------------ camera
export function camera(prep, frame, mode, w, h) {
  const pAz = 45 * G.DEG;
  if (mode !== 'video') {
    const P0 = G.makeProjector({ preset: 'iso30', azimuth: pAz, s: 1 });
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * G.TAU;
      pts.push(at(k / 24, GEO.half + 4.6, GEO.coreTop + 6));
      pts.push(at(k / 24, GEO.half + 4.6, GEO.zFoot));
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { const q = P0(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    { const q = P0([-GEO.plinth, -GEO.plinth, -1.6]); y1 = Math.max(y1, q[1] - 0); y0 = Math.min(y0, q[1]); }
    const top = h * 0.15, bot = h * 0.085;
    const s = Math.min((w * 0.9) / (x1 - x0), (h - top - bot) / (y1 - y0));
    return G.makeProjector({ preset: 'iso30', azimuth: pAz, s, cx: w / 2 - (s * (x0 + x1)) / 2, cy: top + (h - top - bot) / 2 - (s * (y0 + y1)) / 2 });
  }
  const tt = G.clamp(frame / (FRAMES - 1));
  const az = pAz + (G.easeInOutCubic(tt) - 0.5) * 26 * G.DEG;
  const s = (w / 1080) * 29;
  const P0 = G.makeProjector({ preset: 'iso30', azimuth: az, s });
  const e = G.easeInOutCubic(G.clamp((frame - 6) / (FRAMES - 30)));
  const zc = G.lerp(15, GEO.coreTop - 22, e);
  const q = P0([0, 0, zc]);
  return G.makeProjector({ preset: 'iso30', azimuth: az, s, cx: w / 2, cy: h * 0.565 - q[1] });
}

// ------------------------------------------------------------------ the frame
const STYLE = `<style>
.dk{fill:${T.deck};stroke:${T.deck};stroke-width:.6;stroke-linejoin:round}
.dr{fill:${T.deckRim};stroke:${T.deckRim};stroke-width:.6;stroke-linejoin:round}
.di{fill:${T.deckRimIn};stroke:${T.deckRimIn};stroke-width:.6;stroke-linejoin:round}
.pf{fill:${S.mix(C.night, C.storm, 0.45)};stroke:none}
.ln{fill:none;stroke:${T.lane};stroke-width:.7}
.ed{fill:none;stroke:${T.edge};stroke-width:.9}
.tr{fill:none;stroke:${T.truss};stroke-width:.8;stroke-linejoin:round}
.fa{fill:${T.facade};stroke:none}
.fs{fill:${T.facadeSide};stroke:none}
.fl{fill:none;stroke:${T.facadeLine};stroke-width:.7}
.ff{fill:none;stroke:${T.facadeFine};stroke-width:.5}
.rfo{fill:${T.roof};stroke:${T.facadeLine};stroke-width:.7}
.pi{fill:none;stroke:${T.pilotis};stroke-width:1.1}
.rf{fill:${T.roomFloor};stroke:none}
.rw{fill:${T.roomWall};stroke:${T.roomEdge};stroke-width:.7;stroke-linejoin:round}
.re{fill:none;stroke:${T.roomEdge};stroke-width:.8;stroke-linejoin:round}
.rc{fill:none;stroke:${T.faint};stroke-width:.6;stroke-dasharray:2 2.5}
.sp{fill:none;stroke:${C.cyan_lo};stroke-width:.9}
.pl{fill:${T.plinth};stroke:${C.storm};stroke-width:.8}
.ps{fill:${T.plinthSide};stroke:${C.storm};stroke-width:.8}
.gr{fill:none;stroke:${T.grid};stroke-width:.6}
.mp{fill:none;stroke:${T.dim};stroke-width:1.1;stroke-linejoin:round}
.mono{font-family:${MONO}}
.kr{font-family:${KR}}
</style>`;

export function buildFrame(prep, frame, opt = {}) {
  const mode = opt.mode || 'video';
  const w = opt.W || W, h = opt.H || H;
  const k = w / 1080;
  const P = camera(prep, frame, mode, w, h);
  const minute = opt.minute ?? minuteAt(prep.win, frame);
  const ds = prep.ds, n = prep.n;
  const view = [P.M[6], P.M[7], P.M[8]];
  const facing = (nrm) => G.dot(nrm, view) < 0;
  // items: [depth, svg, layer]; layer 0 = background, 1 = below the water, 3 = above
  const items = [];
  const put = (d, svg, z) => items.push([d, svg, z === undefined ? 3 : z < GEO.water ? 1 : 3]);
  const putBg = (d, svg) => items.push([d, svg, 0]);
  const dOf = (p) => P(p)[2];
  const pth = (pts, cls, close = true, extra = '') => `<path class="${cls}" d="${S.pathD(pts.map(P), close)}"${extra}/>`;
  const seg = (a, b) => S.pathD([P(a), P(b)]);

  // ---------- activity
  const shutter = mode === 'video' ? minutesPerFrame(prep.win) : 2.4;
  const active = prep.idx.active(minute - shutter, minute);
  const live = active.filter((i) => positionAt(ds.runs[i], minute));
  const act = stationActivity(ds.runs, live, minute, n);
  const hb = minute < 360 ? 0 : minute >= 1440 ? ds.hourly.length - 1 : Math.floor(minute / 60) - 5;
  const awake = ds.hourly[G.clamp(hb, 0, ds.hourly.length - 1)][1] / prep.hourMax; // real, line-wide boardings this hour

  // ---------- plinth with the real map
  const pz = 0, pd = 1.6, ph = GEO.plinth;
  const corners = [[-ph, -ph], [ph, -ph], [ph, ph], [-ph, ph]];
  const BIG = 1e6;
  put(BIG, pth(corners.map(([x, y]) => [x, y, pz]), 'pl'), pz);
  for (let e = 0; e < 4; e++) {
    const a = corners[e], b = corners[(e + 1) % 4];
    const nrm = [Math.sign(b[1] - a[1]), Math.sign(a[0] - b[0]), 0];
    if (facing(nrm)) put(BIG, pth([[a[0], a[1], pz], [b[0], b[1], pz], [b[0], b[1], pz - pd], [a[0], a[1], pz - pd]], 'ps'), pz);
  }
  {
    const step = prep.mapK; // one km
    let d = '';
    for (let x = -Math.floor(ph / step) * step; x <= ph; x += step) d += seg([x, -ph, pz], [x, ph, pz]);
    for (let y = -Math.floor(ph / step) * step; y <= ph; y += step) d += seg([-ph, y, pz], [ph, y, pz]);
    // the Han, schematic, clipped to the plinth
    const hd = prep.hanDir, hm = [(prep.hanE[0] + prep.hanW[0]) / 2, (prep.hanE[1] + prep.hanW[1]) / 2];
    // clip the line hm + hd * t to the plinth square
    let tmin = -Infinity, tmax = Infinity;
    for (const ax of [0, 1]) {
      if (Math.abs(hd[ax]) < 1e-9) continue;
      const t1 = (-ph - hm[ax]) / hd[ax], t2 = (ph - hm[ax]) / hd[ax];
      tmin = Math.max(tmin, Math.min(t1, t2)); tmax = Math.min(tmax, Math.max(t1, t2));
    }
    const ha = [hm[0] + hd[0] * (tmin + 0.3), hm[1] + hd[1] * (tmin + 0.3), pz], hb2 = [hm[0] + hd[0] * (tmax - 0.3), hm[1] + hd[1] * (tmax - 0.3), pz];
    const han = `<path d="${seg(ha, hb2)}" stroke="${C.cyan_lo}" stroke-width="${S.f(9 * k)}" opacity=".35" stroke-linecap="butt"/>`;
    const m = S.pathD(prep.map.map(([x, y]) => P([x, y, pz])), true);
    let br = '';
    prep.bmap.forEach((l, b) => { br += S.pathD([prep.map[ds.branches[b].junction], ...l].map(([x, y]) => P([x, y, pz]))); });
    let dots = '';
    prep.map.forEach(([x, y], i) => {
      const q = P([x, y, pz]);
      const r = (1.1 + 3 * prep.rooms[i].k) * k;
      dots += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(r)}" fill="${C.night}" stroke="${act[i] ? C.cyan : T.dim}" stroke-width="${S.f(0.9 * k)}"/>`;
    });
    prep.bmap.flat().forEach(([x, y]) => {
      const q = P([x, y, pz]);
      dots += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(1.3 * k)}" fill="${C.night}" stroke="${C.storm}" stroke-width="${S.f(0.8 * k)}"/>`;
    });
    // a few station numbers around the map
    let nums = '';
    for (const i of [0, 5, 10, 15, 21, 25, 30, 33, 36, 38]) {
      const [x, y] = prep.map[i];
      const o = G.norm([x - prep.mapC[0], y - prep.mapC[1], 0]);
      const lq = P([x + o[0] * 1.4, y + o[1] * 1.4, pz]);
      nums += `<text class="mono" x="${S.f(lq[0])}" y="${S.f(lq[1] + 3 * k)}" font-size="${S.f(8.5 * k)}" text-anchor="middle" fill="${C.storm_hi}">${ds.stations[i].code}</text>`;
    }
    const hl = P([hm[0] + hd[0] * (tmax - 4), hm[1] + hd[1] * (tmax - 4), pz]);
    nums += `<text x="${S.f(hl[0])}" y="${S.f(hl[1] - 7 * k)}" font-size="${S.f(9 * k)}" fill="${C.cyan}" opacity=".8" text-anchor="middle">${creditSpans('한강 HAN, SCHEMATIC')}</text>`;
    const na = P([ph - 2.2, ph - 4.5, pz]), nb = P([ph - 2.2, ph - 1.6, pz]);
    put(BIG - 1, `<path class="gr" d="${d}"/>${han}<path class="mp" d="${m}"/><path d="${br}" stroke="${C.storm}" stroke-width="${S.f(1 * k)}" stroke-dasharray="${S.f(3 * k)} ${S.f(2 * k)}" fill="none"/>${dots}${nums}` +
      `<path d="${S.pathD([na, nb])}" stroke="${T.dim}" stroke-width="${S.f(1 * k)}"/>` +
      `<text class="mono" x="${S.f(nb[0])}" y="${S.f(nb[1] - 4 * k)}" font-size="${S.f(10 * k)}" fill="${T.dim}" text-anchor="middle">N</text>`, pz);
    let md = '';
    for (const i of live) {
      const run = ds.runs[i], p = positionAt(run, minute);
      if (!p) continue;
      const a = prep.map[p.a], b = prep.map[p.b];
      const q = P([G.lerp(a[0], b[0], p.f), G.lerp(a[1], b[1], p.f), pz]);
      const col = prep.isHero[i] ? C.magenta : run.dir === 'in' ? T.inner : T.outer;
      md += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f((prep.isHero[i] ? 2.6 : 1.9) * k)}" fill="${col}"/>`;
    }
    put(BIG - 2, md, pz);
  }

  // ---------- the hall: two far walls of a larger city, faint, for depth
  {
    const X = 36, Z0 = -2, Z1 = GEO.coreTop + 18, step = 3.4;
    let d = '', win = '';
    const rnd = G.rng(82);
    for (const ax of [0, 1]) {
      const pt = (a, z) => (ax === 0 ? [X, a, z] : [a, X, z]);
      for (let a = -X; a <= X + 1e-6; a += step) d += seg(pt(a, Z0), pt(a, Z1));
      for (let z = Z0; z <= Z1 + 1e-6; z += step) d += seg(pt(-X, z), pt(X, z));
      for (let a = -X; a < X - 1e-6; a += step)
        for (let z = Z0; z < Z1 - 1e-6; z += step) {
          if (rnd() > 0.03) continue;
          win += S.pathD([pt(a + 0.5, z + 1.3), pt(a + step - 0.5, z + 1.3), pt(a + step - 0.5, z + 1.9), pt(a + 0.5, z + 1.9)].map(P), true);
        }
    }
    putBg(BIG + 10, `<path d="${d}" stroke="${T.hall}" stroke-width="${S.f(0.7 * k)}" fill="none"/><path d="${win}" fill="${S.mix(C.night, C.storm, 0.12)}"/>`);
  }

  // ---------- the apartment slab: two blocks (Gangbuk below the river, Gangnam above) on pilotis
  {
    const cx = GEO.coreX, cy = GEO.coreY;
    // faces: [corner a, corner b, outward normal, painted name side?]
    const faces = [
      [[-cx, -cy], [cx, -cy], [0, -1, 0]], [[cx, -cy], [cx, cy], [1, 0, 0]],
      [[cx, cy], [-cx, cy], [0, 1, 0]], [[-cx, cy], [-cx, -cy], [-1, 0, 0]],
    ];
    const blocks = [{ z0: 0.6, z1: GEO.lowTop, name: '강북', en: 'GANGBUK · NORTH BANK' }, { z0: GEO.upBot, z1: GEO.coreTop, name: '강남', en: 'GANGNAM · SOUTH BANK' }];
    for (const [bi, bl] of blocks.entries()) {
      const nFloors = Math.floor((bl.z1 - bl.z0) / GEO.storey);
      for (const [fa, fb, nrm] of faces) {
        if (!facing(nrm)) continue;
        const L = Math.hypot(fb[0] - fa[0], fb[1] - fa[1]);
        const nb = Math.max(2, Math.round(L / GEO.bay));
        const e = [(fb[0] - fa[0]) / L, (fb[1] - fa[1]) / L, 0];
        const P3 = (u, z) => [fa[0] + e[0] * u, fa[1] + e[1] * u, z];
        const side = Math.abs(nrm[0]) > 0.5; // narrow end faces are shaded darker
        const painted = !side; // the long faces carry the painted name, as Seoul blocks carry their 동 number
        const f0T = Math.floor((nFloors * 0.5) / 3) * 3; // the storey row that carries it
        const rowD = [];
        for (let c = 0; c < nb; c++) {
          const u0 = (c / nb) * L, u1 = ((c + 1) / nb) * L;
          for (let f0 = 0; f0 < nFloors; f0 += 3) {
            const f1 = Math.min(nFloors, f0 + 3);
            const za = bl.z0 + f0 * GEO.storey, zb = bl.z0 + f1 * GEO.storey;
            let svg = pth([P3(u0, za), P3(u1, za), P3(u1, zb), P3(u0, zb)], side ? 'fs' : 'fa');
            let lines = seg(P3(u0, za), P3(u0, zb));
            let fine = '', lit = '', litC = '';
            for (let f = f0; f < f1; f++) {
              const z = bl.z0 + f * GEO.storey;
              lines += seg(P3(u0, z + GEO.storey), P3(u1, z + GEO.storey));
              // window: inset rectangle per bay and storey; lit by a hashed threshold against the hour
              const wq = [P3(u0 + 0.22, z + 0.35), P3(u1 - 0.22, z + 0.35), P3(u1 - 0.22, z + 1.0), P3(u0 + 0.22, z + 1.0)];
              const hsh = G.hash01(bi * 100003 + nrm[0] * 9973 + nrm[1] * 7919 + 20000 + c * 131 + f * 7);
              if (hsh < 0.05 + 0.3 * awake) (hsh < 0.012 ? (litC += S.pathD(wq.map(P), true)) : (lit += S.pathD(wq.map(P), true)));
              else fine += S.pathD(wq.map(P), true);
            }
            svg += `<path class="ff" d="${fine}"/>`;
            if (lit) svg += `<path d="${lit}" fill="${T.window}"/>`;
            if (litC) svg += `<path d="${litC}" fill="${T.windowCy}"/>`;
            svg += `<path class="fl" d="${lines}"/>`;
            const mid = P3((u0 + u1) / 2, (za + zb) / 2);
            if (painted && f0 === f0T) rowD.push(dOf(mid) + 0.6);
            put(dOf(mid) + 0.6, svg, (za + zb) / 2);
          }
        }
        // painted block name on the narrow end face (as Seoul apartments carry their 동 number)
        if (painted) {
          const mx = [fa[0] + e[0] * L * 0.5, fa[1] + e[1] * L * 0.5];
          // drawn just after its own row of cells and before the row above, so it sits on the face
          const zt = bl.z0 + f0T * GEO.storey + 0.45;
          const o = P([mx[0], mx[1], zt]);
          const a = P.dir(e), b = P.dir([0, 0, -1]);
          const fsz = 2.9 * P.s;
          put(Math.min(...rowD) - 0.005,
            `<g transform="${flatMatrix(a, b, o, P.s)}">` +
            `<text class="kr" x="0" y="0" font-size="${S.f(fsz)}" font-weight="700" text-anchor="middle" fill="${C.paper}" opacity=".24">${bl.name}</text>` +
            `<text class="mono" x="0" y="${S.f(-fsz * 1.08)}" font-size="${S.f(fsz * 0.17)}" text-anchor="middle" letter-spacing="${S.f(fsz * 0.02)}" fill="${C.paper}" opacity=".3">${bl.en}</text></g>`, zt);
        }
      }
      // roof (lower block's roof sits under the water)
      const rz = bl.z1;
      put(dOf([0, 0, rz]) + 4, pth([[-cx, -cy, rz], [cx, -cy, rz], [cx, cy, rz], [-cx, cy, rz]], 'rfo'), rz);
    }
    // pilotis through the river void
    const cols = [];
    for (const [fa, fb] of faces) {
      for (let j = 0; j < 4; j++) cols.push([G.lerp(fa[0], fb[0], j / 4), G.lerp(fa[1], fb[1], j / 4)]);
    }
    for (const [x, y] of cols) {
      for (const [z0, z1] of [[GEO.lowTop, GEO.water], [GEO.water, GEO.upBot]]) {
        put(dOf([x, y, (z0 + z1) / 2]), `<path class="pi" d="${seg([x, y, z0], [x, y, z1])}"/>`, (z0 + z1) / 2);
      }
    }
    // crown: rooftop frame, mast and the violet "now" beacon
    {
      const zt = GEO.coreTop, hx = cx * 0.45, hy = cy * 0.6;
      const box = [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]];
      let d = '';
      for (let e2 = 0; e2 < 4; e2++) {
        const a = box[e2], b = box[(e2 + 1) % 4];
        d += seg([a[0], a[1], zt], [a[0], a[1], zt + 2.4]) + seg([a[0], a[1], zt + 2.4], [b[0], b[1], zt + 2.4]) + seg([a[0], a[1], zt], [b[0], b[1], zt + 2.4]);
      }
      put(dOf([0, 0, zt + 1]) - 0.5, `<path class="fl" d="${d}"/>`, zt + 1);
      const m0 = P([0, 0, zt + 2.4]), m1 = P([0, 0, zt + 8]);
      const blink = mode === 'video' ? 0.35 + 0.65 * (0.5 + 0.5 * Math.cos((frame / FPS) * G.TAU * 0.5)) : 1;
      put(dOf([0, 0, zt + 5]) - 0.8, `<path d="${S.pathD([m0, m1])}" stroke="${C.storm_hi}" stroke-width="${S.f(1.2 * k)}"/>` +
        `<circle cx="${S.f(m1[0])}" cy="${S.f(m1[1])}" r="${S.f(3.2 * k)}" fill="${C.violet}" opacity="${S.f(blink, 2)}"/>`, zt + 5);
    }
  }

  // ---------- the Dangsan tube (Dangsan -> Hapjeong) and its two short bridges
  {
    const step = 2.4;
    for (const dir of ['in', 'out']) {
      const [tx, ty] = tubeXY(dir);
      const zs = [];
      for (let z = GEO.zFoot; z < GEO.zTop - 1e-6; z += step) zs.push(z);
      zs.push(GEO.zTop);
      if (!zs.includes(GEO.water)) zs.push(GEO.water);
      zs.sort((a, b) => a - b);
      const r = ring(PHI_C);
      for (let j = 0; j < zs.length - 1; j++) {
        const z = zs[j], z2 = zs[j + 1];
        const o = [r.t[0] * 0.22, r.t[1] * 0.22];
        put(dOf([tx, ty, (z + z2) / 2]) - 0.05, `<path class="sp" d="${seg([tx - o[0], ty - o[1], z], [tx - o[0], ty - o[1], z2]) + seg([tx + o[0], ty + o[1], z], [tx + o[0], ty + o[1], z2])}"/>`, (z + z2) / 2);
      }
      for (const z of [GEO.zTop, GEO.zFoot]) {
        const a = at(PHI_C, laneOff(dir), z), b = [tx, ty, z];
        put(dOf(G.vlerp(a, b, 0.5)) - 0.05, `<path class="sp" d="${seg(a, b)}"/>`, z);
      }
    }
  }

  // ---------- the spiral ramp (with the Jamsil truss span over the river)
  {
    const pieces = GEO.turns * 72;
    const ri = -GEO.half, ro = GEO.half, th = GEO.thick;
    for (let q = 0; q < pieces; q++) {
      const xa = (q / pieces) * prep.Stot, xb = ((q + 1) / pieces) * prep.Stot;
      const pa = prep.phiOf(xa), pb = prep.phiOf(xb), za = prep.zOf(xa), zb = prep.zOf(xb);
      const mid = at((pa + pb) / 2, 0, (za + zb) / 2);
      const top = [at(pa, ri, za), at(pa, ro, za), at(pb, ro, zb), at(pb, ri, zb)];
      let svg = pth(top, 'dk');
      const rn = ring((pa + pb) / 2).n;
      const radial = [rn[0], rn[1], 0];
      if (facing(radial)) svg += pth([at(pa, ro, za), at(pb, ro, zb), at(pb, ro, zb - th), at(pa, ro, za - th)], 'dr');
      else svg += pth([at(pa, ri, za), at(pb, ri, zb), at(pb, ri, zb - th), at(pa, ri, za - th)], 'di');
      svg += `<path class="ln" d="${seg(at(pa, -GEO.lane, za), at(pb, -GEO.lane, zb)) + seg(at(pa, GEO.lane, za), at(pb, GEO.lane, zb))}"/>`;
      {
        const pm = (pa + pb) / 2, zm = (za + zb) / 2;
        let d = '';
        for (const r of [-GEO.lane, GEO.lane]) d += seg(at(pm, r - 0.3, zm), at(pm, r + 0.3, zm));
        svg += `<path class="ln" d="${d}"/>`;
      }
      svg += `<path class="ed" d="${seg(at(pa, ro, za), at(pb, ro, zb))}"/>`;
      const bridge = xa >= prep.sB0 - 1e-6 && xb <= prep.sB1 + 1e-6;
      if (bridge) {
        // Warren truss along both edges: top chord 1.5 above the deck, one diagonal per piece
        const hT = 1.5;
        let d = '';
        for (const r of [ri - 0.05, ro + 0.05]) {
          d += seg(at(pa, r, za + hT), at(pb, r, zb + hT));
          d += q % 2 ? seg(at(pa, r, za), at(pb, r, zb + hT)) : seg(at(pa, r, za + hT), at(pb, r, zb));
          if (q % 2 === 0) d += seg(at(pa, r, za), at(pa, r, za + hT));
        }
        svg += `<path class="tr" d="${d}"/>`;
        put(dOf(mid), svg, (za + zb) / 2);
      } else {
        put(dOf(mid), svg, (za + zb) / 2);
        // hangers to the slab every few pieces (not over the river)
        if (q % 5 === 0) {
          const a = at(pa, ri, za - th);
          const r = ring(pa);
          const dirx = -r.n[0], diry = -r.n[1];
          // walk inward until the slab face
          const tx = dirx !== 0 ? (Math.sign(-dirx) * GEO.coreX - a[0]) / -dirx : Infinity;
          const ty = diry !== 0 ? (Math.sign(-diry) * GEO.coreY - a[1]) / -diry : Infinity;
          const tt = Math.max(0, Math.min(Math.abs(tx), Math.abs(ty)));
          const b = [a[0] + dirx * tt, a[1] + diry * tt, za - th - 1.1];
          if (za - th - 1.1 < GEO.lowTop || za - th - 1.1 > GEO.upBot) put(dOf(G.vlerp(a, b, 0.5)) + 0.2, `<path class="ff" d="${seg(a, b)}"/>`, (za + b[2]) / 2);
        }
      }
    }
  }

  // ---------- platforms: a lighter strip across the ramp at every station
  for (let p = 0; p < n; p++) {
    const x = prep.s[p], dx = 0.35;
    const pa = prep.phiOf(x - dx), pb = prep.phiOf(x + dx), za = prep.zOf(x - dx), zb = prep.zOf(x + dx);
    const quad = [at(pa, -GEO.half, za), at(pa, GEO.half, za), at(pb, GEO.half, zb), at(pb, -GEO.half, zb)];
    put(dOf(spiralPt(prep, x, 0)) - 0.02, pth(quad, 'pf') + `<path class="ed" d="${seg(quad[0], quad[1]) + seg(quad[3], quad[2])}"/>`, prep.zOf(x));
  }

  // ---------- station rooms (cut-away), sized by real weekday boardings
  const labels = [];
  for (let i = 0; i < n; i++) {
    const rm = prep.rooms[i], p = prep.pos[i], x = prep.s[p];
    const r = ring(prep.phiOf(x)), z = prep.zOf(x);
    const er = [r.n[0], r.n[1], 0], et = [r.t[0], r.t[1], 0];
    const r0 = GEO.half + 0.15, r1 = r0 + rm.d;
    const zb = z - GEO.thick, zt = zb + rm.h;
    const pt = (rr, t, zz) => [r.p[0] + er[0] * rr + et[0] * t, r.p[1] + er[1] * rr + et[1] * t, zz];
    const hw = rm.w / 2;
    const B = [pt(r0, -hw, zb), pt(r1, -hw, zb), pt(r1, hw, zb), pt(r0, hw, zb)];
    const Tp = B.map((q) => [q[0], q[1], zt]);
    const lit = act[i] > 0;
    let svg = pth(B, 'rf');
    const walls = [[1, 2, er], [3, 0, G.scale(er, -1)], [0, 1, G.scale(et, -1)], [2, 3, et]];
    const back = [], front = [];
    for (const [a, b, nrm] of walls) (facing(nrm) ? front : back).push([a, b]);
    for (const [a, b] of back) {
      svg += pth([B[a], B[b], Tp[b], Tp[a]], 'rw', true, lit ? ` fill="${T.roomWallLit}"` : '');
      const nm = Math.max(1, Math.round(G.len(G.sub(B[b], B[a])) / 0.9));
      let d = '';
      for (let mm = 1; mm < nm; mm++) d += seg(G.vlerp(B[a], B[b], mm / nm), G.vlerp(Tp[a], Tp[b], mm / nm));
      const zh = (zb + zt) / 2;
      d += seg([B[a][0], B[a][1], zh], [B[b][0], B[b][1], zh]);
      svg += `<path class="rc" d="${d}"/>`;
    }
    {
      let d = '';
      const pr = 0.75 * k;
      for (const [a, b] of rm.pts) {
        const q = P(pt(r0 + 0.2 + a * (rm.d - 0.4), (b - 0.5) * (rm.w - 0.3), zb + 0.02));
        d += `M${S.f(q[0] - pr)} ${S.f(q[1])}h${S.f(2 * pr)}`;
      }
      svg += `<path d="${d}" stroke="${lit ? C.cyan : T.dim}" stroke-width="${S.f(1.4 * k)}" stroke-linecap="round" fill="none"/>`;
    }
    for (const [a, b] of front) svg += pth([B[a], B[b], Tp[b], Tp[a]], 're', false);
    svg += pth(Tp, 're', true);
    put(dOf(pt((r0 + r1) / 2, 0, (zb + zt) / 2)), svg, (zb + zt) / 2);
    const la = P(pt(r1, 0, zt + 0.25));
    const o1 = P(pt(r1 + 1, 0, zt)), o0 = P(pt(r0, 0, zt));
    labels.push({ i, x: la[0], y: la[1], depth: dOf(pt(r1, 0, zt)), lit, out: [o1[0] - o0[0], o1[1] - o0[1]], hull: hull([...B, ...Tp].map(P)) });
  }

  // ---------- branch stubs (Seongsu and Sinjeong branches): noted, drawn small, real trains
  const stubLabels = [];
  {
    const bActive = prep.bidx.active(minute, minute);
    ds.branches.forEach((br, b) => {
      const F = stubFrame(prep, b);
      const a = F.ptAt(0), e = F.ptAt(1);
      const side = [-F.dirv[1] * 0.28, F.dirv[0] * 0.28, 0];
      let svg = `<path d="${seg(G.add(a, side), G.add(e, side)) + seg(G.sub(a, side), G.sub(e, side))}" stroke="${C.storm_hi}" stroke-width="${S.f(0.8 * k)}" fill="none"/>`;
      br.stations.forEach((st, j) => {
        const q = P(F.ptAt(stubU(j + 1)));
        const rr = (1.3 + 1.6 * Math.sqrt((st.riders || 0) / prep.maxR)) * k;
        svg += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(rr)}" fill="${C.night}" stroke="${T.dim}" stroke-width="${S.f(0.8 * k)}"/>`;
      });
      for (const ri of bActive) {
        const run = ds.branchRuns[ri];
        if (run.branch !== b) continue;
        const p = positionAt(run, minute);
        if (!p) continue;
        const u = G.lerp(stubU(p.a), stubU(p.b), ease(p.f));
        const q = P(F.ptAt(u));
        svg += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(2.2 * k)}" fill="${T.outer}"/>`;
      }
      put(dOf(F.ptAt(0.5)) - 0.1, svg, F.ptAt(0.5)[2]);
      const lq = P(F.ptAt(1));
      stubLabels.push({ x: lq[0], y: lq[1], b, right: P(F.ptAt(1))[0] >= P(F.ptAt(0))[0] });
    });
  }

  // ---------- trains: motion-blurred capsules on the lanes and in the tube
  const heroHead = [];
  const zk = P.s / 24;
  for (const i of active) {
    const run = ds.runs[i];
    const tEnd = run.stops[run.stops.length - 1][2];
    const t1 = Math.min(minute, tEnd);
    const t0 = Math.max(minute - shutter, run.stops[0][1]);
    if (t1 <= t0) continue;
    const hero = prep.isHero[i];
    const col = hero ? C.magenta : run.dir === 'in' ? T.inner : T.outer;
    const nS = run.stops.length;
    const tubeLink = run.stops.some(([s], j) => j > 0 && Math.abs(prep.pos[s] - prep.pos[run.stops[j - 1][0]]) === n - 1 && run.stops[j][1] >= t0 && run.stops[j - 1][2] <= t1);
    const K = tubeLink ? 64 : 10;
    const pts = [];
    for (let s = 0; s <= K; s++) { const q = worldAt(prep, run, t0 + ((t1 - t0) * s) / K); if (q) pts.push(q); }
    if (pts.length < 2) continue;
    const ending = minute > tEnd;
    for (let s = 0; s < pts.length - 1; s++) {
      const f = (s + 1) / (pts.length - 1);
      const a = P(pts[s]), b = P(pts[s + 1]);
      const wdt = (hero ? 5 : 4) * zk * (0.4 + 0.6 * f);
      const op = (0.18 + 0.82 * f * f) * (ending ? 0.5 : 1);
      put(Math.min(a[2], b[2]) - 0.3, `<path d="M${S.f(a[0])} ${S.f(a[1])}L${S.f(b[0])} ${S.f(b[1])}" stroke="${col}" stroke-width="${S.f(wdt)}" stroke-linecap="round" opacity="${S.f(op, 2)}"/>`, (pts[s][2] + pts[s + 1][2]) / 2);
    }
    if (!ending) {
      const last = pts[pts.length - 1], hd = P(last);
      put(hd[2] - 0.35, `<circle cx="${S.f(hd[0])}" cy="${S.f(hd[1])}" r="${S.f((hero ? 3.4 : 2.5) * zk)}" fill="${hero ? C.magenta : C.paper}"/>`, last[2]);
      if (hero) heroHead.push({ hd, run });
    }
    void nS;
  }

  // ---------- the Han through the tower: a translucent strip at water level, flowing west
  let riverText = null; // screen outline of the river's name, an obstacle for labels
  const water = (() => {
    const hd = prep.hanDir, nrm = [-hd[1], hd[0], 0];
    const Lh = 34, Wh = 7.5, z = GEO.water;
    const q = (u, v) => [hd[0] * u + nrm[0] * v, hd[1] * u + nrm[1] * v, z];
    const quad = [q(-Lh, -Wh), q(Lh, -Wh), q(Lh, Wh), q(-Lh, Wh)].map(P);
    const e0 = P(q(-Lh, 0)), e1 = P(q(Lh, 0));
    let svg = `<defs><linearGradient id="han" gradientUnits="userSpaceOnUse" x1="${S.f(e0[0])}" y1="${S.f(e0[1])}" x2="${S.f(e1[0])}" y2="${S.f(e1[1])}">` +
      `<stop offset="0" stop-color="${T.water}" stop-opacity="0"/><stop offset=".3" stop-color="${T.water}" stop-opacity=".82"/>` +
      `<stop offset=".7" stop-color="${T.water}" stop-opacity=".82"/><stop offset="1" stop-color="${T.water}" stop-opacity="0"/></linearGradient>` +
      `<linearGradient id="hanL" gradientUnits="userSpaceOnUse" x1="${S.f(e0[0])}" y1="${S.f(e0[1])}" x2="${S.f(e1[0])}" y2="${S.f(e1[1])}">` +
      `<stop offset="0" stop-color="${T.waterLine}" stop-opacity="0"/><stop offset=".3" stop-color="${T.waterLine}" stop-opacity="1"/>` +
      `<stop offset=".7" stop-color="${T.waterLine}" stop-opacity="1"/><stop offset="1" stop-color="${T.waterLine}" stop-opacity="0"/></linearGradient></defs>`;
    svg += `<path d="${S.pathD(quad, true)}" fill="url(#han)"/>`;
    // flow: short dashes drifting west with the frame
    let d = '';
    const drift = mode === 'video' ? frame * 0.06 : 0;
    for (let j = 0; j < 130; j++) {
      const v = (G.hash01(j * 7 + 1) * 2 - 1) * (Wh - 0.6);
      const len = 1.2 + 2.2 * G.hash01(j * 13 + 5);
      let u = ((G.hash01(j * 31 + 2) * 2 * Lh + drift * (0.7 + 0.6 * G.hash01(j))) % (2 * Lh)) - Lh;
      d += seg(q(u, v), q(Math.min(Lh, u + len), v));
    }
    svg += `<path d="${d}" stroke="url(#hanL)" stroke-width="${S.f(1 * k)}" stroke-linecap="round" opacity=".7"/>`;
    svg += `<path d="${seg(q(-Lh, -Wh), q(Lh, -Wh)) + seg(q(-Lh, Wh), q(Lh, Wh))}" stroke="url(#hanL)" stroke-width="${S.f(0.8 * k)}" opacity=".55"/>`;
    // the river's name laid flat on the water
    const o = P(q(-Lh * 0.52, -Wh * 0.45));
    const a = P.dir(hd), b = P.dir(G.scale(nrm, -1));
    const fsz = 1.6 * P.s;
    {
      let A = a, Bv = b;
      if (A[0] < 0) { A = [-A[0], -A[1]]; Bv = [-Bv[0], -Bv[1]]; }
      if (A[0] * Bv[1] - A[1] * Bv[0] < 0) Bv = [-Bv[0], -Bv[1]];
      const pt2 = (x, y) => [o[0] + (A[0] * x + Bv[0] * y) / P.s, o[1] + (A[1] * x + Bv[1] * y) / P.s];
      riverText = hull([pt2(0, -fsz), pt2(8.2 * fsz, -fsz), pt2(8.2 * fsz, 0.25 * fsz), pt2(0, 0.25 * fsz)]);
    }
    svg += `<g transform="${flatMatrix(a, b, o, P.s)}">` +
      `<text class="kr" x="0" y="0" font-size="${S.f(fsz)}" font-weight="500" fill="${C.cyan}" opacity=".55">한강</text>` +
      `<text class="mono" x="${S.f(fsz * 2.3)}" y="0" font-size="${S.f(fsz * 0.42)}" letter-spacing="${S.f(fsz * 0.04)}" fill="${C.cyan}" opacity=".55">HAN RIVER, FLOWING WEST</text></g>`;
    return svg;
  })();

  // ---------- painter's sort, in three layers: background, below the water, the water, above it
  items.sort((a, b) => b[0] - a[0]);
  const layer = (L) => items.filter((it) => it[2] === L).map((it) => it[1]).join('');
  let body = layer(0) + layer(1) + water + layer(3);

  // ---------- labels (screen-aligned): station names, the two crossings, the branch stubs
  let lab = '';
  const boxes = [];
  const free = (b) => !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  const uiTop = (mode === 'video' ? 300 : 290) * k, uiBot = h - (mode === 'video' ? 150 : 140) * k;
  const bx0 = 18 * k, bx1 = w - 18 * k;
  const dMid = P([0, 0, 0])[2];
  const obstacles = labels.map((L) => L.hull);
  {
    const cx = GEO.coreX, cy = GEO.coreY, pts = [];
    for (const z of [0.6, GEO.coreTop + 2.4]) for (const [x, y] of [[-cx, -cy], [cx, -cy], [cx, cy], [-cx, cy]]) pts.push(P([x, y, z]));
    obstacles.push(hull(pts));
  }
  if (riverText) obstacles.push(riverText);
  const obsBB = obstacles.map(polyBox);
  const clear = (b) => free(b) && !obstacles.some((poly, j) => rectHitsPoly(b, poly, obsBB[j]));
  // the two crossings first: they are the idea of the piece. Jamsil (the span) is labelled
  // at its nearest point, to the right; Dangsan (the tube) where it meets the water, to the left.
  {
    let best = null;
    for (let j = 0; j <= 24; j++) {
      const x = G.lerp(prep.sB0, prep.sB1, j / 24);
      const q = P(spiralPt(prep, x, GEO.half + 0.2));
      if (q[1] > uiTop && q[1] < uiBot && (!best || q[2] < best[2])) best = q;
    }
    const tq = tubeXY('out');
    const dq = P([tq[0], tq[1], GEO.water + 1.2]);
    const cands = [];
    if (best) cands.push([best, '잠실철교', 'JAMSIL BRIDGE, CROSSING 1', true]);
    if (dq[1] > uiTop && dq[1] < uiBot) cands.push([dq, '당산철교', 'DANGSAN BRIDGE, CROSSING 2', false]);
    for (const [q, ko, en, right] of cands) {
      const tw = Math.max(textW(ko, 13 * k), textW(en, 9.5 * k));
      const x0 = right ? bx1 - tw : bx0;
      let y = null, box = null;
      for (const dy of [-26, 26, -52, 52, -78, 78, -104, 104, -130, 130, -160, 160]) {
        const yy = q[1] + (right ? dy : -dy) * k;
        const bb = [x0 - 2 * k, yy - 13 * k, x0 + tw + 2 * k, yy + 14 * k];
        if (bb[1] < uiTop || bb[3] > uiBot) continue;
        if (clear(bb)) { y = yy; box = bb; break; }
      }
      if (!box) continue;
      boxes.push(box);
      lab += `<path d="M${S.f(q[0])} ${S.f(q[1])}L${S.f(right ? x0 - 6 * k : x0 + tw + 6 * k)} ${S.f(y - 4 * k)}" stroke="${C.cyan}" stroke-width="${S.f(0.8 * k)}" opacity=".75" fill="none"/>` +
        `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(2.2 * k)}" fill="none" stroke="${C.cyan}" stroke-width="${S.f(0.9 * k)}"/>` +
        `<text class="kr" x="${S.f(x0)}" y="${S.f(y)}" font-size="${S.f(13 * k)}" fill="${C.cyan}">${ko}</text>` +
        `<text class="mono" x="${S.f(x0)}" y="${S.f(y + 12 * k)}" font-size="${S.f(9.5 * k)}" letter-spacing="${S.f(0.5 * k)}" fill="${C.cyan}" opacity=".85">${en}</text>`;
    }
  }
  for (const L of stubLabels) {
    const br = ds.branches[L.b];
    if (L.y < uiTop || L.y > uiBot) continue;
    const t1 = `${br.ko} → ${br.stations[br.stations.length - 1].ko}`, t2 = `${br.en}, ${br.stations.length} STNS (STUB)`;
    const tw = Math.max(textW(t1, 11 * k), textW(t2, 8.5 * k));
    let x0 = L.right ? L.x + 6 * k : L.x - 6 * k - tw;
    x0 = G.clamp(x0, bx0, bx1 - tw);
    const box = [x0 - 2 * k, L.y - 11 * k, x0 + tw + 2 * k, L.y + 12 * k];
    if (!clear(box)) continue;
    boxes.push(box);
    lab += `<text x="${S.f(x0)}" y="${S.f(L.y)}" font-size="${S.f(11 * k)}" fill="${C.storm_hi}">${creditSpans(t1)}</text>` +
      `<text class="mono" x="${S.f(x0)}" y="${S.f(L.y + 11 * k)}" font-size="${S.f(8.5 * k)}" fill="${C.storm_hi}">${t2}</text>`;
  }
  // Station labels. Obstacles: every room box (its screen outline), the slab with its roof
  // frame, the labels already placed. Busiest stations first; each label tries spots beside its
  // room on the outer side of the spiral, nearest first, and is dropped for this frame only if
  // none is free (rooms hidden behind the slab usually are). Korean name and romanised name stay
  // together as one block, with a thin leader to the room.
  const order = [...labels].sort((A, B) => ds.stations[B.i].riders - ds.stations[A.i].riders);
  const fs = 14 * k, fs2 = 10 * k, pad = 3 * k;
  const cands = [];
  for (let d = 4; d <= 260; d += 10) for (const dy of [0, -12, 12, -24, 24, -38, 38, -54, 54]) cands.push([d * k, dy * k, d + Math.abs(dy) * 1.6]);
  cands.sort((p, q) => p[2] - q[2]);
  for (const L of order) {
    const s = ds.stations[L.i];
    if (L.y < uiTop - 40 * k || L.y > uiBot + 40 * k) continue;
    const behind = L.depth > dMid;
    const en = shortEn(s.en);
    const l2 = `${en.toUpperCase()} ${s.riders.toLocaleString('en-US')}`;
    const tw = Math.max(textW(s.code + ' ', 9.5 * k) + textW(s.ko, fs), textW(l2, fs2 * 1.04));
    let ux = L.out[0], uy = L.out[1];
    const ul = Math.hypot(ux, uy);
    if (ul < 1e-3) { ux = L.x < w / 2 ? -1 : 1; uy = 0; } else { ux /= ul; uy /= ul; }
    // start from the room outline's outer extreme in that direction
    let ext = -Infinity;
    for (const q of L.hull) ext = Math.max(ext, (q[0] - L.x) * ux + (q[1] - L.y) * uy);
    const ax = L.x + ux * Math.max(0, ext), ay = L.y + uy * Math.max(0, ext);
    const toRight = ux >= 0;
    let placed = null;
    for (const [d, dy] of cands) {
      const cxp = ax + ux * d, cyp = ay + uy * d + dy;
      const x0 = toRight ? cxp : cxp - tw;
      const y = cyp + 4 * k; // baseline of the first line; the block spans y - fs .. y + 15k
      const box = [x0 - pad, y - fs - pad * 0.5, x0 + tw + pad, y + 15 * k + pad * 0.5];
      if (box[0] < bx0 || box[2] > bx1 || box[1] < uiTop || box[3] > uiBot) continue;
      if (clear(box)) { placed = { x0, y, box }; break; }
    }
    if (!placed) continue;
    boxes.push(placed.box);
    const { x0, y, box } = placed;
    // leader: from the room's label anchor to the nearest point of the label block
    const lx = G.clamp(L.x, box[0], box[2]), ly = G.clamp(L.y, box[1], box[3]);
    lab += `<g opacity="${behind ? 0.6 : 1}">` +
      `<path d="M${S.f(L.x)} ${S.f(L.y)}L${S.f(lx)} ${S.f(ly)}" stroke="${T.faint}" stroke-width="${S.f(0.7 * k)}" fill="none"/>` +
      `<circle cx="${S.f(L.x)}" cy="${S.f(L.y)}" r="${S.f(1.4 * k)}" fill="${T.faint}"/>` +
      `<text x="${S.f(x0)}" y="${S.f(y)}"><tspan class="mono" font-size="${S.f(9.5 * k)}" fill="${L.lit ? C.cyan : C.storm_hi}">${s.code} </tspan><tspan class="kr" font-size="${S.f(fs)}" fill="${C.paper}">${S.esc(s.ko)}</tspan></text>` +
      `<text class="mono" x="${S.f(x0)}" y="${S.f(y + 12.5 * k)}" font-size="${S.f(fs2)}" letter-spacing="${S.f(0.04 * fs2)}" fill="${T.dim}">${S.esc(en.toUpperCase())} <tspan fill="${C.cyan}">${s.riders.toLocaleString('en-US')}</tspan></text>` +
      `</g>`;
  }
  for (const { hd, run } of heroHead) {
    lab += `<text class="mono" x="${S.f(hd[0] + 8 * k)}" y="${S.f(hd[1] - 6 * k)}" font-size="${S.f(10 * k)}" fill="${C.magenta}" letter-spacing="${S.f(0.8 * k)}">${S.esc(run.no)}</text>`;
  }

  const ui = overlay(prep, frame, minute, live.length, { mode, w, h, k });
  const svg = S.doc(w, h, STYLE + defs() + body + lab + ui, { background: C.night });
  return { svg, minute, live: live.length };
}

function defs() {
  return `<defs><linearGradient id="fadeTop" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".8" stop-color="${C.night}" stop-opacity=".97"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="fadeBot" x1="0" y1="1" x2="0" y2="0">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".6" stop-color="${C.night}" stop-opacity=".9"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient></defs>`;
}

// ------------------------------------------------------------------ title, clock, day strip, legend, credit
function overlay(prep, frame, minute, nLive, { mode, w, h, k }) {
  const ds = prep.ds, win = prep.win;
  const m = 54 * k;
  let s = '';
  const topH = 300 * k, botH = 160 * k;
  s += `<rect x="0" y="0" width="${w}" height="${S.f(topH)}" fill="url(#fadeTop)"/>`;
  s += `<rect x="0" y="${S.f(h - botH)}" width="${w}" height="${S.f(botH)}" fill="url(#fadeBot)"/>`;
  const tr = (fs) => S.f(TRACK * fs);
  const f1 = 30 * k, f2 = 24 * k, f3 = 11.5 * k;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1)}" font-size="${S.f(f1)}" font-weight="700" letter-spacing="${tr(f1)}" fill="${C.paper}">KINETIC CITY: SEOUL</text>`;
  // Line 2's own green, once, as a small line badge
  const by = m + f1 + 14 * k + f2 * 0.62, bxc = m + 11 * k;
  s += `<circle cx="${S.f(bxc)}" cy="${S.f(by)}" r="${S.f(11 * k)}" fill="none" stroke="${LINE2_GREEN}" stroke-width="${S.f(2.2 * k)}"/>`;
  s += `<text class="mono" x="${S.f(bxc)}" y="${S.f(by + 4.6 * k)}" font-size="${S.f(13 * k)}" font-weight="700" text-anchor="middle" fill="${C.paper}">2</text>`;
  s += `<text x="${S.f(m + 30 * k)}" y="${S.f(m + f1 + 14 * k + f2)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${C.paper}"><tspan class="kr" font-weight="500">2호선 순환</tspan><tspan class="mono" fill="${T.dim}"> / </tspan><tspan class="mono">LINE 2 LOOP</tspan></text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 14 * k + f2 + 24 * k)}" font-size="${S.f(f3)}" letter-spacing="${tr(f3)}" fill="${T.dim}">43 STATIONS · 2 HAN CROSSINGS · ONE WEEKDAY · ${ds.summary.runs} SCHEDULED RUNS</text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 14 * k + f2 + 41 * k)}" font-size="${S.f(f3 * 0.9)}" letter-spacing="${tr(f3)}" fill="${T.faint}">LOOP LINES OF THE WORLD 02</text>`;
  // clock (right), small
  const end = minute > ds.summary.lastMin + 1, before = minute < ds.summary.firstMin - 0.5;
  const fc = 40 * k;
  const clock = end ? ds.summary.last : fmtMin(minute);
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82)}" font-size="${S.f(fc)}" font-weight="300" text-anchor="end" fill="${C.violet}">${clock}</text>`;
  const status = end ? 'LAST TRAIN IN · LINE STILL' : before ? 'BEFORE FIRST TRAIN' : `${String(nLive).padStart(2, ' ')} TRAINS ON THE LOOP`;
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82 + 22 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${end ? C.violet : C.paper}">${status}</text>`;
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82 + 40 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${T.dim}">WEEKDAY · KST</text>`;

  // day strip: trains on the loop every 5 min, real timetable
  const cx0 = m, cx1 = w - m, cy1 = m + 215 * k, ch = 44 * k;
  const xOf = (t) => cx0 + ((t - win.t0) / (win.t1 - win.t0)) * (cx1 - cx0);
  let past = '', fut = '';
  const bw = Math.max(1, ((cx1 - cx0) * 5) / (win.t1 - win.t0) - 1 * k);
  for (const [t, v] of ds.profile) {
    if (!v) continue;
    const x = xOf(t), hh = (v / prep.profileMax) * ch;
    const r = `M${S.f(x)} ${S.f(cy1)}h${S.f(bw)}v${S.f(-hh)}h${S.f(-bw)}Z`;
    if (t <= minute) past += r; else fut += r;
  }
  s += `<path d="${fut}" fill="${C.cyan_lo}" opacity=".55"/><path d="${past}" fill="${C.cyan}"/>`;
  s += `<path d="M${S.f(cx0)} ${S.f(cy1 + 0.5)}H${S.f(cx1)}" stroke="${C.storm}" stroke-width="${S.f(0.8 * k)}"/>`;
  for (let hr = Math.ceil(win.t0 / 60); hr * 60 <= win.t1; hr++) {
    const x = xOf(hr * 60);
    s += `<path d="M${S.f(x)} ${S.f(cy1 + 1)}v${S.f(4 * k)}" stroke="${C.storm}" stroke-width="${S.f(0.8 * k)}"/>`;
    if (hr % 3 === 0) s += `<text class="mono" x="${S.f(x)}" y="${S.f(cy1 + 17 * k)}" font-size="${S.f(9.5 * k)}" text-anchor="middle" fill="${T.dim}">${String(hr % 24).padStart(2, '0')}</text>`;
  }
  const pk = ds.summary.peak;
  s += `<path d="M${S.f(xOf(pk.min) + bw / 2)} ${S.f(cy1 - ch - 1 * k)}l${S.f(6 * k)} ${S.f(-6 * k)}h${S.f(4 * k)}" stroke="${C.violet}" stroke-width="${S.f(0.8 * k)}" fill="none"/>`;
  s += `<text class="mono" x="${S.f(xOf(pk.min) + bw / 2 + 12 * k)}" y="${S.f(cy1 - ch - 4 * k)}" font-size="${S.f(9.5 * k)}" fill="${C.violet}">PEAK ${pk.trains} TRAINS · ${pk.time}</text>`;
  const nx = xOf(G.clamp(minute, win.t0, win.t1));
  s += `<path d="M${S.f(nx)} ${S.f(cy1 - ch - 2 * k)}V${S.f(cy1 + 6 * k)}" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}"/>`;
  s += `<text class="mono" x="${S.f(cx1)}" text-anchor="end" y="${S.f(cy1 - ch - 7 * k)}" font-size="${S.f(9.5 * k)}" fill="${T.dim}" letter-spacing="${tr(9.5 * k)}">TRAINS ON THE LOOP, EVERY 5 MIN</text>`;

  // legend (bottom right)
  const ly = h - 78 * k, lx = w - m;
  const f4 = 10 * k;
  const sw = (col, label) =>
    `<path d="M${S.f(lx - 168 * k)} ${S.f(ly)}h${S.f(20 * k)}" stroke="${col}" stroke-width="${S.f(3.4 * k)}" stroke-linecap="round"/>` +
    `<text x="${S.f(lx - 142 * k)}" y="${S.f(ly + 3.5 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">${creditSpans(label)}</text>`;
  s += `<text class="mono" x="${S.f(lx - 168 * k)}" y="${S.f(ly - 34 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">1 DOT = 1,000 BOARDINGS</text>`;
  s += `<text class="mono" x="${S.f(lx - 168 * k)}" y="${S.f(ly - 18 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">ROOM = WEEKDAY BOARDINGS</text>`;
  s += sw(T.inner, '내선 INNER, DOWN');
  s += `<g transform="translate(0 ${S.f(16 * k)})">${sw(T.outer, '외선 OUTER, UP')}</g>`;
  s += `<g transform="translate(0 ${S.f(32 * k)})">${sw(C.magenta, `ONE TRAIN SET, ${prep.heroCount} RUNS`)}</g>`;

  // credit (bottom left): uppercase, small, paper at 70 %
  const fcr = 11 * k;
  const src = ds.sources;
  const ed = (/_(\d{4})(\d{2})\d{2}$/.exec(src.timetable.name || '') || []).slice(1).join('-');
  const lines = [
    `TIMETABLE: SEOUL METRO 열차운행시각표, WEEKDAY, ${ed} EDITION, DATA.GO.KR`,
    `RIDERSHIP: SEOUL METRO 승하차인원 ${src.ridership.year}, WEEKDAY MEAN · STATIONS: WIKIDATA (CC0)`,
    'KINETIC CITY 09 · DRAWN IN CODE FROM REAL DATA · TRAIN SET CHAINING INFERRED',
  ];
  lines.forEach((t, j) => {
    s += `<text x="${S.f(m)}" y="${S.f(h - 78 * k + j * 17 * k)}" font-size="${S.f(fcr)}" letter-spacing="${tr(fcr)}" fill="${C.paper}" opacity=".7">${creditSpans(t)}</text>`;
  });
  // chapter label (bottom right)
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(h - 78 * k + 34 * k + 22 * k)}" font-size="${S.f(fcr)}" text-anchor="end" letter-spacing="${tr(fcr)}" fill="${C.paper}" opacity=".7">CH. 09 / SEOUL LINE 2</text>`;
  void frame; void mode;
  return s;
}

// Hangul runs take the Korean font, the rest the house mono
export function creditSpans(t) {
  return t.split(/([ᄀ-ᇿ㄰-㆏가-힯]+(?:\s+[ᄀ-ᇿ㄰-㆏가-힯]+)*)/).filter(Boolean)
    .map((p) => `<tspan class="${HANGUL.test(p) ? 'kr' : 'mono'}">${S.esc(p)}</tspan>`).join('');
}

// approximate advance width: JetBrains Mono is 0.6 em, Hangul about 0.92 em
export const textW = (str, size) => [...str].reduce((a, ch) => a + (HANGUL.test(ch) ? 0.92 : 0.6), 0) * size;

// shorter English names for labels only (the dataset keeps Wikidata's)
export const shortEn = (s) => s.replace('Seoul National University of Education', "Seoul Nat'l Univ. of Educ.")
  .replace('Seoul National University', "Seoul Nat'l Univ.").replace(' University', ' Univ.')
  .replace('History & Culture Park', 'History & Culture Pk').replace('Ewha Womans', 'Ewha Womans');

const fmtMin = (min) => {
  const mm = Math.floor(min);
  return `${String(Math.floor(mm / 60) % 24).padStart(2, '0')}:${String(mm % 60).padStart(2, '0')}`;
};
