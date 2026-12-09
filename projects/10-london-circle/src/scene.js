// scene.js - (prepared dataset, moment) -> one SVG drawing. Pure: no clocks, no Math.random,
// no DOM. The video renderer (Node + resvg) and the live page (browser) both call buildFrame.
//
// The drawing: the Circle line's tea cup as a stacked brick viaduct, seen from the north.
// Hammersmith at the foot (right, the low tail), Edgware Road, then once round the real
// shape of the loop, climbing by scheduled run time, back to Edgware Road at the top, with
// nothing between the top and the foot. Stations are cut-away rooms hung off the deck, sized
// by TfL's annual entries and exits. Trains are capsules on the deck, left-hand running.

import * as G from './geometry.js';
import * as S from './svg.js';
import { PALETTE, TINTS, FONT_FAMILY } from './palette.js';
import { makeWorld, trackPoint, laneOf, GEO, LOOP_START } from './structure.js';
import { positionAt, makeIndex, signatureSet } from './schedule.js';
import { fmt } from './data.js';

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const FRAMES = 450; // 15.0 s
export { FONT_FAMILY };
const C = { ...PALETTE, ...TINTS };
export const COLORS = C;

const T = {
  wall: S.mix(C.night, C.storm, 0.2),
  wallLit: S.mix(C.night, C.storm, 0.27),
  wallEdge: S.mix(C.night, C.storm_hi, 0.36),
  course: S.mix(C.night, C.storm, 0.52),
  pier: S.mix(C.night, C.storm, 0.46),
  pierSide: S.mix(C.night, C.storm, 0.36),
  deck: S.mix(C.night, C.storm_hi, 0.5),
  deckSide: S.mix(C.night, C.storm, 0.5),
  rail: S.mix(C.night, C.storm_hi, 0.3),
  roomFloor: S.mix(C.night, C.storm, 0.2),
  roomWall: S.mix(C.night_lo, C.storm, 0.16),
  roomWallLit: S.mix(C.night, C.cyan, 0.24),
  roomEdge: S.mix(C.night, C.paper, 0.6),
  plinth: C.night_hi,
  plinthSide: S.mix(C.night_lo, C.storm, 0.2),
  grid: S.mix(C.night_hi, C.storm, 0.32),
  foot: S.mix(C.night_hi, C.storm, 0.7),
  dim: S.mix(C.night, C.paper, 0.7),
  faint: S.mix(C.night, C.paper, 0.42),
  inb: S.mix(C.paper, C.cyan, 0.18), // inbound trains: paper leaning cyan
  outb: C.cyan,                      // outbound trains
};
const TRACK = 0.08;
const MONO = `'${FONT_FAMILY}', monospace`;

// ------------------------------------------------------------------ preparation
export function prepare(ds) {
  const world = makeWorld(ds);
  const sig = signatureSet(ds.runs, world.N);
  const sigSet = new Set(sig);
  const sigStart = sig.length ? ds.runs[sig[0]].stops[0][2] : null;
  const t0 = Math.floor((ds.summary.firstMin - 20) / 5) * 5;
  const t1 = ds.summary.lastMin + 10;
  const prep = {
    ds, world, N: world.N, idx: makeIndex(ds.runs), sig, sigSet, sigStart,
    sigTag: sigStart != null ? `THE ${fmt(sigStart)} SET` : '',
    t0, t1, profileMax: Math.max(...ds.profile.map((p) => p[1])),
    walls: buildWalls(world),
  };
  prep.fit = fitCamera(prep);
  return prep;
}

// frame -> minute of the service day: still for 0.4 s, the day, still for ~1 s at the end
export const DAY_F0 = 12, DAY_F1 = 420;
export function minuteAt(prep, frame) {
  const f = G.clamp((frame - DAY_F0) / (DAY_F1 - DAY_F0));
  return prep.t0 + f * (prep.t1 - prep.t0);
}
// inverse, as a time in seconds of the video (used by the audio layer)
export function secondsAt(prep, minute) {
  const f = (minute - prep.t0) / (prep.t1 - prep.t0);
  return (DAY_F0 + f * (DAY_F1 - DAY_F0)) / FPS;
}

// ------------------------------------------------------------------ camera
// Orthographic, seen from the north-north-east (so east is on the left), raised 26 degrees, with a slow
// 24 degree orbit across the clip. The scale is fixed for the whole orbit, so nothing breathes.
const ELEV = 26 * G.DEG;
const AZ0 = 150 * G.DEG;
const SWEEP = 24 * G.DEG;
export function azimuthAt(frame) {
  const tt = G.clamp(frame / (FRAMES - 1));
  return AZ0 + (G.easeInOutCubic(tt) - 0.5) * SWEEP;
}
function viewM(az) {
  const se = Math.sin(ELEV), ce = Math.cos(ELEV);
  return G.mul3([1, 0, 0, 0, se, ce, 0, ce, -se], G.rotZ(az));
}
function keyPoints(prep) {
  const Wd = prep.world, pts = [];
  const [x0, y0, x1, y1] = Wd.plinth;
  for (const x of [x0, x1]) for (const y of [y0, y1]) pts.push([x, y, -GEO.plinthH]);
  Wd.plan.forEach((p, k) => {
    const r = Wd.rooms[k];
    pts.push([p[0], p[1], Wd.z[k] + r.h + 0.2]);
    const o = GEO.deckHalf + r.d + 0.1;
    pts.push([p[0] + Wd.left[k][0] * o, p[1] + Wd.left[k][1] * o, Wd.z[k] + r.h]);
  });
  return pts;
}
function fitCamera(prep) {
  const pts = keyPoints(prep);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i <= 12; i++) {
    const M = viewM(AZ0 + (i / 12 - 0.5) * SWEEP);
    for (const p of pts) {
      const q = G.apply3(M, p);
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]);
      y0 = Math.min(y0, -q[1]); y1 = Math.max(y1, -q[1]);
    }
  }
  return { x0, x1, y0, y1 };
}
export function camera(prep, az, w, h, box) {
  const { x0, x1, y0, y1 } = prep.fit;
  const bx = box || { left: 0.07 * w, right: 0.93 * w, top: 0.165 * h, bottom: 0.9 * h };
  const s = Math.min((bx.right - bx.left) / (x1 - x0), (bx.bottom - bx.top) / (y1 - y0));
  const cx = (bx.left + bx.right) / 2 - (s * (x0 + x1)) / 2;
  const cy = (bx.top + bx.bottom) / 2 - (s * (y0 + y1)) / 2;
  const M = viewM(az);
  const P = (p) => {
    const q = G.apply3(M, p);
    return [cx + s * q[0], cy - s * q[1], q[2]];
  };
  P.M = M; P.s = s;
  P.toCam = [-M[6], -M[7], -M[8]]; // world direction toward the viewer
  return P;
}

// ------------------------------------------------------------------ the viaduct (world space)
// Each link between two nodes is cut into bays; each bay is a wall panel from the ground to
// the underside of the deck, with arches stacked in tiers wherever a whole arch fits.
function buildWalls(Wd) {
  const bays = [];
  for (let k = 0; k < Wd.N - 1; k++) {
    const A = Wd.plan[k], B = Wd.plan[k + 1];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const nb = Math.max(1, Math.round(L / GEO.bay));
    for (let j = 0; j < nb; j++) {
      const s0 = j / nb, s1 = (j + 1) / nb;
      const at = (s) => [A[0] + (B[0] - A[0]) * s, A[1] + (B[1] - A[1]) * s];
      const zt = (s) => Wd.z[k] + (Wd.z[k + 1] - Wd.z[k]) * s - GEO.deckThick;
      bays.push({ k, s0, s1, p0: at(s0), p1: at(s1), z0: zt(s0), z1: zt(s1), len: L / nb, n: [-(B[1] - A[1]) / L, (B[0] - A[0]) / L] });
    }
  }
  return bays;
}

// polygon(s) of one bay in world space: outline + arch openings
function bayShapes(b) {
  const outer = [[...b.p0, 0], [...b.p1, 0], [...b.p1, b.z1], [...b.p0, b.z0]];
  const holes = [];
  const courses = [];
  const lim = Math.min(b.z0, b.z1) - 0.07;
  const half = (b.len * 0.68) / 2;
  const mid = (b.s0 + b.s1) / 2;
  const at = (u, z) => {
    // u in world length from bay centre
    const t = u / b.len;
    return [b.p0[0] + (b.p1[0] - b.p0[0]) * (0.5 + t), b.p0[1] + (b.p1[1] - b.p0[1]) * (0.5 + t), z];
  };
  for (let t = 0; ; t++) {
    const base = t * GEO.tier;
    if (base > lim) break;
    if (t > 0) courses.push([at(-b.len / 2, base), at(b.len / 2, base)]);
    let top = base + GEO.tier * 0.8;
    let bot = t === 0 ? 0 : base + 0.11;
    if (t === 0) top = Math.min(top, lim);
    if (top > lim) break;
    let r = Math.min(half, (top - bot) * 0.55);
    if (top - bot < 0.14) break;
    const hw = Math.min(half, r);
    const spring = top - r;
    const pts = [at(-hw, bot), at(hw, bot), at(hw, spring)];
    for (let i = 1; i < 8; i++) {
      const a = (i / 8) * Math.PI;
      pts.push(at(hw * Math.cos(a), spring + r * Math.sin(a)));
    }
    pts.push(at(-hw, spring));
    holes.push(pts);
  }
  void mid;
  return { outer, holes, courses };
}

// ------------------------------------------------------------------ trains
const SHUTTER = 3.0; // minutes of timetable smeared into one video frame

function trainPoint(prep, run, t) {
  const p = positionAt(run, t);
  if (!p) return null;
  const f = p.a === p.b ? 0 : G.smoothstep(0, 1, p.f) * 0.7 + p.f * 0.3;
  return { pt: trackPoint(prep.world, p.a, p.b, f, laneOf(run.dir)), pos: p };
}

// scheduled trains at minute t (video, poster, live fallback)
export function scheduledTrains(prep, t, shutter = SHUTTER) {
  const ids = prep.idx.active(t - shutter, t);
  const out = [];
  for (const i of ids) {
    const run = prep.ds.runs[i];
    const head = trainPoint(prep, run, t);
    const trail = [];
    for (let j = 10; j >= 0; j--) {
      const q = trainPoint(prep, run, t - (shutter * j) / 10);
      if (q) trail.push(q.pt);
    }
    if (!head && trail.length < 2) continue;
    out.push({
      id: i, dir: run.dir, sig: prep.sigSet.has(i), head: head ? head.pt : null, trail,
      at: head && head.pos.a === head.pos.b ? head.pos.a : -1,
    });
  }
  return out;
}

// ------------------------------------------------------------------ the frame
const STYLE = `<style>
.w{fill:${T.wall};stroke:${T.wallEdge};stroke-width:.55;stroke-linejoin:round;fill-rule:evenodd}
.wl{fill:${T.wallLit};stroke:${T.wallEdge};stroke-width:.55;stroke-linejoin:round;fill-rule:evenodd}
.co{fill:none;stroke:${T.course};stroke-width:.5}
.pr{fill:${T.pier};stroke:${T.wallEdge};stroke-width:.5;stroke-linejoin:round}
.ps{fill:${T.pierSide};stroke:${T.wallEdge};stroke-width:.5;stroke-linejoin:round}
.dk{fill:${T.deck};stroke:${T.deck};stroke-width:.5;stroke-linejoin:round}
.ds{fill:${T.deckSide};stroke:${T.deckSide};stroke-width:.5;stroke-linejoin:round}
.rl{fill:none;stroke:${T.rail};stroke-width:.6}
.rf{fill:${T.roomFloor};stroke:none}
.rw{fill:${T.roomWall};stroke:${T.roomEdge};stroke-width:.7;stroke-linejoin:round}
.rwl{fill:${T.roomWallLit};stroke:${C.cyan};stroke-width:.8;stroke-linejoin:round}
.re{fill:none;stroke:${T.roomEdge};stroke-width:.8;stroke-linejoin:round}
.rel{fill:none;stroke:${C.cyan};stroke-width:.9;stroke-linejoin:round}
.pl{fill:${T.plinth};stroke:${C.storm};stroke-width:.8}
.plS{fill:${T.plinthSide};stroke:${C.storm};stroke-width:.8}
.gr{fill:none;stroke:${T.grid};stroke-width:.6}
.ft{fill:none;stroke:${T.foot};stroke-width:1.2;stroke-linecap:round}
.mono{font-family:${MONO}}
</style>`;

const poly = (P, pts) => S.pathD(pts.map(P), true);

export function buildFrame(prep, opt = {}) {
  const w = opt.W || W, h = opt.H || H;
  const k = w / W;
  const mode = opt.mode || 'video';
  const frame = opt.frame ?? 0;
  const minute = opt.minute ?? minuteAt(prep, frame);
  const az = opt.azimuth ?? (mode === "video" ? azimuthAt(frame) : AZ0 - 10 * G.DEG);
  const P = camera(prep, az, w, h, opt.box);
  const Wd = prep.world, ds = prep.ds;
  const items = [];
  const push = (d, svg) => items.push([d, svg]);
  const toCam = P.toCam;

  // trains: scheduled (video/poster/fallback) or supplied (live)
  const trains = opt.trains || scheduledTrains(prep, minute, mode === 'video' ? SHUTTER : 0.9);
  const lit = new Set();
  for (const t of trains) if (t.at >= 0) lit.add(t.at);

  // ---- plinth: 1 km grid, the footprint of the line, north arrow
  const [px0, py0, px1, py1] = Wd.plinth;
  const zt = 0, zb = -GEO.plinthH;
  let pl = '';
  const corners = [[px0, py0], [px1, py0], [px1, py1], [px0, py1]];
  // side faces toward the camera
  for (let i = 0; i < 4; i++) {
    const a = corners[i], b = corners[(i + 1) % 4];
    const n = [b[1] - a[1], -(b[0] - a[0])];
    if (n[0] * toCam[0] + n[1] * toCam[1] <= 0) continue;
    pl += S.path(poly(P, [[...a, zt], [...b, zt], [...b, zb], [...a, zb]]), { class: 'plS' });
  }
  pl += S.path(poly(P, corners.map((c) => [...c, zt])), { class: 'pl' });
  let gd = '';
  for (let x = Math.ceil(px0); x <= px1; x++) gd += `M${S.f(P([x, py0, 0])[0])} ${S.f(P([x, py0, 0])[1])}L${S.f(P([x, py1, 0])[0])} ${S.f(P([x, py1, 0])[1])}`;
  for (let y = Math.ceil(py0); y <= py1; y++) gd += `M${S.f(P([px0, y, 0])[0])} ${S.f(P([px0, y, 0])[1])}L${S.f(P([px1, y, 0])[0])} ${S.f(P([px1, y, 0])[1])}`;
  pl += S.path(gd, { class: 'gr' });
  pl += S.path(S.pathD(Wd.plan.map((p) => P([p[0], p[1], 0]))), { class: 'ft' });
  // north arrow and 1 km scale in the plinth corner nearest the viewer's right
  const na = [px1 - 0.55, py0 + 0.45, 0];
  const nTip = P([na[0], na[1] + 0.5, 0]), nB1 = P([na[0] - 0.14, na[1] - 0.1, 0]), nB2 = P([na[0] + 0.14, na[1] - 0.1, 0]);
  pl += `<path d="M${S.f(nTip[0])} ${S.f(nTip[1])}L${S.f(nB1[0])} ${S.f(nB1[1])}L${S.f(nB2[0])} ${S.f(nB2[1])}Z" fill="none" stroke="${T.faint}" stroke-width="${S.f(0.9 * k)}"/>`;
  const nl = P([na[0], na[1] + 0.85, 0]);
  pl += `<text class="mono" x="${S.f(nl[0])}" y="${S.f(nl[1] + 4 * k)}" font-size="${S.f(10 * k)}" fill="${T.faint}" text-anchor="middle">N</text>`;
  const sb0 = P([px0 + 0.5, py0 + 0.35, 0]), sb1 = P([px0 + 1.5, py0 + 0.35, 0]);
  pl += `<path d="M${S.f(sb0[0])} ${S.f(sb0[1])}L${S.f(sb1[0])} ${S.f(sb1[1])}" stroke="${T.faint}" stroke-width="${S.f(1.2 * k)}"/>`;
  pl += `<text class="mono" x="${S.f((sb0[0] + sb1[0]) / 2)}" y="${S.f((sb0[1] + sb1[1]) / 2 + 14 * k)}" font-size="${S.f(10 * k)}" fill="${T.faint}" text-anchor="middle">1 KM</text>`;
  push(1e9, pl);

  // ---- viaduct wall bays
  for (const b of prep.walls) {
    const { outer, holes, courses } = bayShapes(b);
    const facing = b.n[0] * toCam[0] + b.n[1] * toCam[1];
    let d = poly(P, outer);
    for (const hp of holes) d += poly(P, hp);
    let svg = S.path(d, { class: Math.abs(facing) > 0.55 ? 'wl' : 'w' });
    if (courses.length) svg += S.path(S.segmentsD(courses.map(([a, c]) => [P(a), P(c)])), { class: 'co' });
    const c = [(b.p0[0] + b.p1[0]) / 2, (b.p0[1] + b.p1[1]) / 2, Math.min(b.z0, b.z1) * 0.5];
    push(P(c)[2], svg);
  }

  // ---- piers at station nodes
  for (let kk = 0; kk < Wd.N; kk++) {
    const p = Wd.plan[kk], t = Wd.tan[kk], l = Wd.left[kk];
    const hw = 0.09, ztop = Wd.z[kk] - GEO.deckThick;
    const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [p[0] + (t[0] * a + l[0] * c) * hw, p[1] + (t[1] * a + l[1] * c) * hw]);
    let svg = '';
    for (let i = 0; i < 4; i++) {
      const a = cs[i], c = cs[(i + 1) % 4];
      const n = [c[1] - a[1], -(c[0] - a[0])];
      const dd = n[0] * toCam[0] + n[1] * toCam[1];
      // corner order is counter-clockwise, so the outward normal is (dy, -dx)
      if (dd <= 0) continue;
      svg += S.path(poly(P, [[...a, 0], [...c, 0], [...c, ztop], [...a, ztop]]), { class: i % 2 ? 'ps' : 'pr' });
    }
    push(P([p[0], p[1], ztop * 0.5])[2] - 0.02, svg);
  }

  // ---- deck pieces
  for (let kk = 0; kk < Wd.N - 1; kk++) {
    const A = Wd.plan[kk], B = Wd.plan[kk + 1];
    const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    const n = Math.max(1, Math.ceil(L / 0.22));
    for (let j = 0; j < n; j++) {
      const f0 = j / n, f1 = (j + 1) / n;
      const e = (f, side) => trackPoint(Wd, kk, kk + 1, f, (side * GEO.deckHalf) / GEO.lane);
      const tl0 = e(f0, 1), tl1 = e(f1, 1), tr0 = e(f0, -1), tr1 = e(f1, -1);
      const down = (p) => [p[0], p[1], p[2] - GEO.deckThick];
      let svg = '';
      // the side face toward the viewer
      const nrm = Wd.left[kk];
      const side = nrm[0] * toCam[0] + nrm[1] * toCam[1] > 0 ? [tl0, tl1] : [tr0, tr1];
      svg += S.path(poly(P, [side[0], side[1], down(side[1]), down(side[0])]), { class: 'ds' });
      svg += S.path(poly(P, [tl0, tl1, tr1, tr0]), { class: 'dk' });
      const r1a = P(trackPoint(Wd, kk, kk + 1, f0, 1)), r1b = P(trackPoint(Wd, kk, kk + 1, f1, 1));
      const r2a = P(trackPoint(Wd, kk, kk + 1, f0, -1)), r2b = P(trackPoint(Wd, kk, kk + 1, f1, -1));
      svg += S.path(S.segmentsD([[r1a, r1b], [r2a, r2b]]), { class: 'rl' });
      push(P(trackPoint(Wd, kk, kk + 1, (f0 + f1) / 2, 0))[2] - 0.03, svg);
    }
  }
  // station marks across the deck: paper ticks (the line is drawn in the house palette)
  for (let kk = 0; kk < Wd.N; kk++) {
    const a = P(trackPoint(Wd, kk, kk, 0, 2.1)), b = P(trackPoint(Wd, kk, kk, 0, -2.1));
    push(P([...Wd.plan[kk], Wd.z[kk]])[2] - 0.035, `<path d="M${S.f(a[0])} ${S.f(a[1])}L${S.f(b[0])} ${S.f(b[1])}" stroke="${C.paper}" stroke-opacity=".85" stroke-width="${S.f(1.6 * k)}" stroke-linecap="round"/>`);
  }

  // ---- rooms
  const labels = [];
  for (const r of Wd.rooms) {
    const kk = r.k;
    const p = Wd.plan[kk], tn = Wd.tan[kk], ln = Wd.left[kk];
    const off = GEO.deckHalf + r.d / 2 + 0.04;
    const c = [p[0] + ln[0] * off, p[1] + ln[1] * off];
    const zf = Wd.z[kk] - 0.05, zc = zf + r.h;
    const cr = (a, b, z) => [c[0] + tn[0] * a * r.w / 2 + ln[0] * b * r.d / 2, c[1] + tn[1] * a * r.w / 2 + ln[1] * b * r.d / 2, z];
    const fl = [cr(-1, -1, zf), cr(1, -1, zf), cr(1, 1, zf), cr(-1, 1, zf)];
    const cl = fl.map((q) => [q[0], q[1], zc]);
    const isLit = lit.has(kk);
    let svg = '';
    // bracket to the wall
    const br0 = P(cr(0, 1, zf)), br1 = P([p[0] + ln[0] * GEO.deckHalf, p[1] + ln[1] * GEO.deckHalf, zf - Math.min(0.5, r.d)]);
    svg += `<path d="M${S.f(br0[0])} ${S.f(br0[1])}L${S.f(br1[0])} ${S.f(br1[1])}" stroke="${T.wallEdge}" stroke-width="${S.f(0.8 * k)}"/>`;
    svg += S.path(poly(P, fl), { class: 'rf' });
    // back walls (facing away from the viewer) are drawn solid, front walls only as edges
    const front = [];
    for (let i = 0; i < 4; i++) {
      const a = fl[i], b = fl[(i + 1) % 4];
      const n = [b[1] - a[1], -(b[0] - a[0])];
      const facing = n[0] * toCam[0] + n[1] * toCam[1];
      const quad = [a, b, cl[(i + 1) % 4], cl[i]];
      if (facing < 0) {
        svg += S.path(poly(P, quad), { class: isLit ? 'rwl' : 'rw', 'fill-opacity': 0.9 });
        // two mullions
        const m1 = G.vlerp(a, b, 1 / 3), m2 = G.vlerp(a, b, 2 / 3);
        svg += S.path(S.segmentsD([[P(m1), P([m1[0], m1[1], zc])], [P(m2), P([m2[0], m2[1], zc])]]), { class: isLit ? 'rel' : 're', 'stroke-opacity': 0.45 });
      } else front.push(quad);
    }
    // people: one dot per million annual entries + exits
    let dots = '';
    const dotR = 0.9 * k;
    for (const [u, v] of r.pts) {
      const q = P(cr(-0.86 + 1.72 * u, -0.86 + 1.72 * v, zf + 0.004));
      dots += `M${S.f(q[0] - dotR)} ${S.f(q[1])}h${S.f(dotR * 2)}`;
    }
    svg += S.path(dots, { stroke: isLit ? C.cyan : T.dim, 'stroke-width': S.f(1.6 * k), 'stroke-linecap': 'round', fill: 'none' });
    for (const q of front) svg += S.path(poly(P, q), { class: isLit ? 'rel' : 're', 'stroke-opacity': 0.75 });
    svg += S.path(poly(P, cl), { class: isLit ? 'rel' : 're' });
    const ctr = P([c[0], c[1], zf + r.h / 2]);
    push(ctr[2] - 0.06, svg);
    const top = P([c[0], c[1], zc]);
    const sp = [...fl, ...cl].map(P);
    const bb = [Math.min(...sp.map((q) => q[0])), Math.min(...sp.map((q) => q[1])), Math.max(...sp.map((q) => q[0])), Math.max(...sp.map((q) => q[1]))];
    labels.push({ k: kk, x: top[0], y: (top[1] + ctr[1]) / 2, depth: ctr[2], lit: isLit, r, bb });
  }

  // ---- trains
  const sigHeads = [];
  for (const t of trains) {
    const col = t.sig ? C.magenta : t.dir === 'out' ? T.outb : T.inb;
    let svg = '';
    const tr = t.trail.map(P);
    const n = tr.length;
    for (let i = 1; i < n; i++) {
      const a = i / (n - 1);
      svg += `<path d="M${S.f(tr[i - 1][0])} ${S.f(tr[i - 1][1])}L${S.f(tr[i][0])} ${S.f(tr[i][1])}" stroke="${col}" stroke-opacity="${S.f(0.16 + 0.7 * a * a, 3)}" stroke-width="${S.f((2 + 3.6 * a) * k)}" stroke-linecap="round"/>`;
    }
    let depth = n ? tr[n - 1][2] : 0;
    if (t.head) {
      const hd = P(t.head);
      // a capsule: the train's length along its track (about 0.12 km, an S7 set) drawn as a short bar
      const tail = n >= 2 ? tr[n - 2] : hd;
      let dx = hd[0] - tail[0], dy = hd[1] - tail[1];
      const L = Math.hypot(dx, dy);
      if (L < 0.5) { dx = 1; dy = 0; } else { dx /= L; dy /= L; }
      const cl = (t.cap ?? 8) * k;
      svg += `<circle cx="${S.f(hd[0])}" cy="${S.f(hd[1])}" r="${S.f(9 * k)}" fill="${col}" fill-opacity=".16"/>`;
      svg += `<path d="M${S.f(hd[0] - dx * cl)} ${S.f(hd[1] - dy * cl)}L${S.f(hd[0])} ${S.f(hd[1])}" stroke="${col}" stroke-width="${S.f(6.2 * k)}" stroke-linecap="round"/>`;
      svg += `<circle cx="${S.f(hd[0])}" cy="${S.f(hd[1])}" r="${S.f(1.5 * k)}" fill="${C.paper}"/>`;
      depth = hd[2];
      if (t.sig) sigHeads.push(hd);
    }
    push(depth - 0.08, svg);
  }

  // ---- the gap at Edgware Road: where the circle used to close
  const gTop = trackPoint(Wd, Wd.N - 1, Wd.N - 1, 0, 0), gBot = trackPoint(Wd, LOOP_START, LOOP_START, 0, 0);
  const gt = P(gTop), gb = P(gBot);
  const gap = `<path d="M${S.f(gt[0])} ${S.f(gt[1] + 3 * k)}L${S.f(gb[0])} ${S.f(gb[1] - 3 * k)}" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}" stroke-dasharray="${S.f(5 * k)} ${S.f(5 * k)}"/>` +
    `<circle cx="${S.f(gt[0])}" cy="${S.f(gt[1])}" r="${S.f(3.4 * k)}" fill="none" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}"/>` +
    `<circle cx="${S.f(gb[0])}" cy="${S.f(gb[1])}" r="${S.f(3.4 * k)}" fill="none" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}"/>`;

  // ---- painter's sort: far -> near
  items.sort((a, b) => b[0] - a[0]);
  const body = items.map((it) => it[1]).join('');

  // ---- labels
  const lab = stationLabels(prep, labels, { w, h, k, mode, P, gt, gb, sigHeads });

  const ui = overlay(prep, minute, trains, { mode, w, h, k, status: opt.status });
  const ins = opt.inset === false ? '' : inset(prep, { x: 54 * k, y: 0.165 * h + 6 * k, k });
  const svg = S.doc(w, h, STYLE + defs() + body + gap + lab + ins + ui, { background: C.night });
  return { svg, minute, trains: trains.length };
}

// ------------------------------------------------------------------ inset: the story in two diagrams
// Left: until 2009 the loop closed on itself. Right: since then the line is one path that
// starts at Hammersmith and ends at Edgware Road, drawn as a side view (height = run time).
function inset(prep, { x, y, k }) {
  const Wd = prep.world, N = Wd.N;
  const loop = Wd.plan.slice(LOOP_START);
  const xs = Wd.plan.map((p) => p[0]), ys = Wd.plan.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const bw = 120 * k, sc = bw / (maxX - minX);
  const pt = (p, ox, oy) => [ox + (p[0] - minX) * sc, oy + (maxY - p[1]) * sc];
  const f3 = 9.5 * k;
  let s = '';
  const t = (tx, ty, str, col) => `<text class="mono" x="${S.f(tx)}" y="${S.f(ty)}" font-size="${S.f(f3)}" letter-spacing="${S.f(TRACK * f3)}" fill="${col}">${str}</text>`;
  // until 2009: the loop only, closed
  s += t(x, y + 10 * k, 'UNTIL 2009', T.faint);
  const a = loop.map((p) => pt(p, x, y + 22 * k));
  s += S.path(S.pathD(a, true), { fill: 'none', stroke: T.dim, 'stroke-width': S.f(1.4 * k), 'stroke-linejoin': 'round' });
  // since 2009: Hammersmith, Edgware Road, loop, Edgware Road (plan) with the end left open
  const ox = x + bw + 34 * k;
  s += t(ox, y + 10 * k, 'SINCE DEC 2009', T.faint);
  const b = Wd.plan.map((p) => pt(p, ox, y + 22 * k));
  const e = b[N - 1], e0 = b[N - 2];
  const dx = e[0] - e0[0], dy = e[1] - e0[1], L = Math.hypot(dx, dy) || 1;
  const cut = [e[0] - (dx / L) * 5 * k, e[1] - (dy / L) * 5 * k];
  s += S.path(S.pathD([...b.slice(0, N - 1), cut]), { fill: 'none', stroke: T.dim, 'stroke-width': S.f(1.4 * k), 'stroke-linejoin': 'round' });
  s += `<circle cx="${S.f(b[0][0])}" cy="${S.f(b[0][1])}" r="${S.f(2.2 * k)}" fill="${T.dim}"/>`;
  s += `<circle cx="${S.f(e[0])}" cy="${S.f(e[1])}" r="${S.f(3 * k)}" fill="none" stroke="${C.violet}" stroke-width="${S.f(1.2 * k)}"/>`;
  const hb = (maxY - minY) * sc;
  s += t(ox, y + 22 * k + hb + 16 * k, 'HAMMERSMITH > EDGWARE ROAD', T.faint);
  s += t(ox, y + 22 * k + hb + 29 * k, '> THE LOOP > EDGWARE ROAD', T.faint);
  s += t(x, y + 22 * k + hb + 16 * k, 'A CLOSED LOOP', T.faint);
  return s;
}

// ------------------------------------------------------------------ labels
const NAME = (st, kk, N) => {
  let n = st.name.toUpperCase();
  if (kk === N - 1) n = 'EDGWARE ROAD, AGAIN';
  if (n.startsWith('PADDINGTON (H&C')) n = 'PADDINGTON H&C';
  return n.replace('KING\'S CROSS ST PANCRAS', 'KING\'S CROSS');
};
const millions = (v) => `${(v / 1e6).toFixed(1)}M`;
export const textW = (str, size) => [...str].length * (0.6 + TRACK) * size;

function stationLabels(prep, labels, { w, h, k, mode, P, gt, gb, sigHeads }) {
  const ds = prep.ds, Wd = prep.world, N = Wd.N;
  const boxes = [];
  const free = (b) => !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  // reserve the gap label first
  boxes.push([40 * k, 0.165 * h, 345 * k, 0.165 * h + 150 * k]); // the inset
  let s = '';
  const fsG = 11 * k;
  const gx = Math.max(gt[0], gb[0]) + 10 * k, gy = (gt[1] + gb[1]) / 2;
  const gl1 = 'THE LOOP DOES NOT CLOSE', gl2 = 'NO TRACK BETWEEN TOP AND FOOT';
  const gw = textW(gl1, fsG) + 6 * k;
  const gRight = gx + gw < w - 12 * k;
  const gx0 = gRight ? gx : Math.min(gt[0], gb[0]) - 10 * k - gw;
  boxes.push([gx0 - 4 * k, gy - 14 * k, gx0 + gw, gy + 18 * k]);
  s += `<text class="mono" x="${S.f(gx0)}" y="${S.f(gy - 2 * k)}" font-size="${S.f(fsG)}" letter-spacing="${S.f(TRACK * fsG)}" fill="${C.violet}">${gl1}</text>`;
  s += `<text class="mono" x="${S.f(gx0)}" y="${S.f(gy + 12 * k)}" font-size="${S.f(9.5 * k)}" letter-spacing="${S.f(TRACK * 9.5 * k)}" fill="${S.mix(C.night, C.violet, 0.75)}">${gl2}</text>`;
  // the signature set's tag: beside its train, in the first spot clear of rooms
  const roomBoxes = labels.map((L) => [L.bb[0] - 2 * k, L.bb[1] - 2 * k, L.bb[2] + 2 * k, L.bb[3] + 2 * k]);
  const hitsRoom = (b) => roomBoxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  const tagW = textW(prep.sigTag, 10 * k);
  const tags = [];
  for (const hd of sigHeads) {
    let pick = null;
    for (const [ox, oy] of [[8, -7], [8, 16], [-8 - tagW / k, -7], [-8 - tagW / k, 16], [8, -24], [-8 - tagW / k, -24], [8, 32], [-8 - tagW / k, 32], [24, -40], [24, 48]]) {
      const x = hd[0] + ox * k, y = hd[1] + oy * k;
      const b = [x - 2 * k, y - 10 * k, x + tagW + 2 * k, y + 3 * k];
      if (b[0] < 8 * k || b[2] > w - 8 * k) continue;
      if (!hitsRoom(b) && free(b)) { pick = { x, y, b }; break; }
      if (!pick) pick = { x, y, b, fallback: true };
    }
    if (pick && pick.fallback) pick = { x: hd[0] + 8 * k, y: hd[1] - 7 * k, b: [hd[0] + 6 * k, hd[1] - 17 * k, hd[0] + 10 * k + tagW, hd[1] - 4 * k] };
    if (!pick) continue;
    boxes.push(pick.b);
    tags.push({ hd, ...pick });
  }

  // Every room is an obstacle, so names and numbers never sit on a room box. Candidates sit
  // beside the room's screen box, left or right, pushed further out and up or down in steps;
  // the cheapest free one wins (small moves first, the side away from the frame centre first).
  // A leader line joins each label to its room. Busier stations are placed first.
  const clear = (b) => free(b) && !hitsRoom(b);
  const cx = w / 2;
  const order = [...labels].sort((A, B) => B.r.q - A.r.q);
  const fs = 11.5 * k, fs2 = 10 * k;
  const uiTop = (mode === 'live' ? 0.17 : 0.19) * h, uiBot = h - 0.1 * h;
  const cands = [];
  for (const dx of [0, 24, 48, 80, 120]) {
    for (let j = 0; j <= 10; j++) {
      for (const sgn of j ? [-1, 1] : [1]) {
        for (const side of [0, 1]) cands.push({ dx, dy: sgn * j * 13, side, cost: j * 13 + dx * 0.9 + side * 22 });
      }
    }
  }
  cands.sort((p, q) => p.cost - q.cost);
  for (const L of order) {
    const st = ds.stations[Wd.rooms[L.k].si];
    const name = NAME(st, L.k, N);
    const num = millions(st.entex);
    const tw = Math.max(textW(name, fs), textW(num, fs2));
    const pref = L.x >= cx; // right of centre: label to the right
    const yc = (L.bb[1] + L.bb[3]) / 2 + 4 * k;
    let placed = null;
    for (const c of cands) {
      const sideRight = c.side ? !pref : pref;
      const x0 = sideRight ? L.bb[2] + (8 + c.dx) * k : L.bb[0] - (8 + c.dx) * k - tw;
      if (x0 < 12 * k || x0 + tw > w - 12 * k) continue;
      const y = yc + c.dy * k;
      if (y - fs < uiTop || y > uiBot) continue;
      const box = [x0 - 3 * k, y - fs, x0 + tw + 3 * k, y + fs2 + 5 * k];
      if (clear(box)) { placed = { x0, y, box, sideRight }; break; }
    }
    if (!placed) continue;
    boxes.push(placed.box);
    const { x0, y, sideRight } = placed;
    const ax = sideRight ? x0 - 3 * k : x0 + tw + 3 * k;
    const rx = sideRight ? L.bb[2] : L.bb[0];
    s += `<path d="M${S.f(rx)} ${S.f(yc - 4 * k)}L${S.f(ax)} ${S.f(y - 4 * k)}" stroke="${T.faint}" stroke-width="${S.f(0.7 * k)}" fill="none"/>`;
    const anchor = sideRight ? '' : ` text-anchor="end"`;
    const tx = sideRight ? x0 : x0 + tw;
    s += `<text class="mono" x="${S.f(tx)}" y="${S.f(y)}"${anchor} font-size="${S.f(fs)}" letter-spacing="${S.f(0.04 * fs)}" fill="${C.paper}">${S.esc(name)}</text>`;
    s += `<text class="mono" x="${S.f(tx)}" y="${S.f(y + fs2 + 2 * k)}"${anchor} font-size="${S.f(fs2)}" letter-spacing="${S.f(0.04 * fs2)}" fill="${L.lit ? C.cyan : S.mix(C.night, C.cyan, 0.78)}">${num}</text>`;
  }
  for (const t of tags) {
    s += `<rect x="${S.f(t.b[0])}" y="${S.f(t.b[1])}" width="${S.f(t.b[2] - t.b[0])}" height="${S.f(t.b[3] - t.b[1])}" fill="${C.night}" fill-opacity=".72"/>`;
    s += `<text class="mono" x="${S.f(t.x)}" y="${S.f(t.y)}" font-size="${S.f(10 * k)}" letter-spacing="${S.f(0.8 * k)}" fill="${C.magenta}">${S.esc(prep.sigTag)}</text>`;
  }
  return s;
}

function defs() {
  return `<defs><linearGradient id="fadeTop" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".75" stop-color="${C.night}" stop-opacity=".9"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="fadeBot" x1="0" y1="1" x2="0" y2="0">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".6" stop-color="${C.night}" stop-opacity=".88"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient></defs>`;
}

// ------------------------------------------------------------------ title, clock, day strip, legend, credit
export const CREDIT = (ds, mode) => [
  'POWERED BY TFL OPEN DATA',
  mode === 'live' ? 'LIVE: TFL UNIFIED API, LINE/CIRCLE/ARRIVALS, POSITIONS ESTIMATED FROM TIMETOSTATION' : `TIMETABLE: TFL UNIFIED API, CIRCLE LINE, MONDAY TO FRIDAY, RETRIEVED ${ds.meta.retrieved}`,
  `RIDERSHIP: TFL ANNUAL STATION COUNTS ${ds.meta.countsYear}, ENTRIES + EXITS, ALL LU LINES AT THE STATION`,
  'KINETIC CITY: LONDON · LOOP LINES OF THE WORLD 03 · DRAWN IN CODE FROM REAL DATA',
];

function overlay(prep, minute, trains, { mode, w, h, k, status }) {
  const ds = prep.ds;
  const m = 54 * k;
  const tr = (fs) => S.f(TRACK * fs);
  let s = '';
  s += `<rect x="0" y="0" width="${w}" height="${S.f(300 * k)}" fill="url(#fadeTop)"/>`;
  s += `<rect x="0" y="${S.f(h - 150 * k)}" width="${w}" height="${S.f(150 * k)}" fill="url(#fadeBot)"/>`;

  // chapter label + title block (top left)
  const f0 = 10.5 * k, f1 = 30 * k, f2 = 17 * k, f3 = 11 * k;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m - 8 * k)}" font-size="${S.f(f0)}" letter-spacing="${tr(f0)}" fill="${T.faint}">CH. 10 / LONDON CIRCLE</text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 6 * k)}" font-size="${S.f(f1)}" font-weight="700" letter-spacing="${tr(f1)}" fill="${C.paper}">KINETIC CITY: LONDON</text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 36 * k)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${C.paper}">CIRCLE LINE <tspan fill="${T.dim}">/ THE TEA CUP</tspan></text>`;
  const sub1 = 'NOT A CIRCLE SINCE DECEMBER 2009: HAMMERSMITH, EDGWARE ROAD,';
  const sub2 = 'ONCE ROUND THE LOOP, AND BACK INTO EDGWARE ROAD.';
  const sub3 = `${ds.stations.length} STATIONS · ONE WEEKDAY · ${ds.summary.runs} SCHEDULED RUNS · ${ds.summary.departures.toLocaleString('en-US')} DEPARTURES`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 62 * k)}" font-size="${S.f(f3)}" letter-spacing="${tr(f3)}" fill="${T.dim}">${sub1}</text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 78 * k)}" font-size="${S.f(f3)}" letter-spacing="${tr(f3)}" fill="${T.dim}">${sub2}</text>`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 100 * k)}" font-size="${S.f(f3)}" letter-spacing="${tr(f3)}" fill="${T.faint}">${S.esc(sub3)}</text>`;

  // small clock (top right)
  const fc = 40 * k;
  const clock = fmt(minute);
  const live = trains.filter((t) => t.head).length;
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc - 4 * k)}" font-size="${S.f(fc)}" font-weight="500" text-anchor="end" letter-spacing="${S.f(0.02 * fc)}" fill="${C.violet}">${clock}</text>`;
  const st1 = status?.line1 ?? (minute > ds.summary.lastMin ? 'LAST TRAIN IN · LINE STILL' : minute < ds.summary.firstMin ? 'BEFORE THE FIRST TRAIN' : `${live} TRAIN${live === 1 ? '' : 'S'} ON THE LINE`);
  const st2 = status?.line2 ?? 'WEEKDAY TIMETABLE · LONDON';
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc + 16 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${C.paper}">${S.esc(st1)}</text>`;
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc + 32 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${status?.warn ? C.violet : T.faint}">${S.esc(st2)}</text>`;

  // day strip: trains on the line every 5 minutes, from the real timetable
  const sx0 = m, sx1 = w - m, sy = m + 190 * k, sh = 34 * k;
  const day0 = prep.t0, day1 = prep.t1;
  const X = (t) => sx0 + ((t - day0) / (day1 - day0)) * (sx1 - sx0);
  let past = '', fut = '';
  const bw = Math.max(1, ((sx1 - sx0) / ((day1 - day0) / 5)) * 0.62);
  for (const [t, n] of ds.profile) {
    const bh = (n / prep.profileMax) * sh;
    const seg = `M${S.f(X(t))} ${S.f(sy)}v${S.f(-bh)}`;
    if (t <= minute) past += seg; else fut += seg;
  }
  s += S.path(fut, { stroke: C.cyan_lo, 'stroke-width': S.f(bw), fill: 'none' });
  s += S.path(past, { stroke: C.cyan, 'stroke-width': S.f(bw), fill: 'none' });
  s += `<path d="M${S.f(sx0)} ${S.f(sy + 0.5)}H${S.f(sx1)}" stroke="${T.faint}" stroke-width="${S.f(0.7 * k)}"/>`;
  for (let hh = Math.ceil(day0 / 180) * 180; hh <= day1; hh += 180) {
    s += `<path d="M${S.f(X(hh))} ${S.f(sy)}v${S.f(4 * k)}" stroke="${T.faint}" stroke-width="${S.f(0.7 * k)}"/>`;
    s += `<text class="mono" x="${S.f(X(hh))}" y="${S.f(sy + 16 * k)}" font-size="${S.f(9.5 * k)}" text-anchor="middle" fill="${T.faint}">${String((hh / 60) % 24).padStart(2, '0')}</text>`;
  }
  s += `<text class="mono" x="${S.f(sx1)}" y="${S.f(sy - sh - 8 * k)}" font-size="${S.f(9.5 * k)}" text-anchor="end" letter-spacing="${tr(9.5 * k)}" fill="${T.faint}">TRAINS ON THE LINE, EVERY 5 MIN · FIRST ${ds.summary.first} · LAST IN ${ds.summary.last}</text>`;
  if (minute >= day0 && minute <= day1) {
    const xn = X(Math.min(minute, day1));
    s += `<path d="M${S.f(xn)} ${S.f(sy - sh - 4 * k)}V${S.f(sy + 4 * k)}" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}"/>`;
  }

  // legend (bottom right)
  const lx = w - m, ly = h - 104 * k, fl = 10 * k;
  const leg = [
    [T.outb, 'OUTBOUND: HAMMERSMITH > LOOP'],
    [T.inb, 'INBOUND: LOOP > HAMMERSMITH'],
    [C.magenta, `${prep.sigTag}, FOLLOWED ALL DAY`],
    [C.paper, 'STATION (TICK ACROSS THE DECK)'],
  ];
  s += `<text class="mono" x="${S.f(lx)}" y="${S.f(ly - 30 * k)}" font-size="${S.f(fl)}" text-anchor="end" letter-spacing="${tr(fl)}" fill="${T.dim}">ROOM = ANNUAL ENTRIES + EXITS</text>`;
  s += `<text class="mono" x="${S.f(lx)}" y="${S.f(ly - 16 * k)}" font-size="${S.f(fl)}" text-anchor="end" letter-spacing="${tr(fl)}" fill="${T.dim}">1 DOT = 1,000,000 · HEIGHT = RUN TIME</text>`;
  leg.forEach(([col, txt], i) => {
    const y = ly + i * 15 * k;
    s += `<path d="M${S.f(lx - textW(txt, fl) - 30 * k)} ${S.f(y - 3.5 * k)}h${S.f(18 * k)}" stroke="${col}" stroke-width="${S.f((i === 3 ? 2 : 3.4) * k)}" stroke-linecap="round"/>`;
    s += `<text class="mono" x="${S.f(lx)}" y="${S.f(y)}" font-size="${S.f(fl)}" text-anchor="end" letter-spacing="${tr(fl)}" fill="${T.dim}">${txt}</text>`;
  });

  // credit corner (bottom left): uppercase, 11 px, paper at 70 %
  const fcr = 11 * k;
  CREDIT(ds, mode).forEach((t, j) => {
    s += `<text class="mono" x="${S.f(m - 24 * k)}" y="${S.f(h - 86 * k + j * 16 * k)}" font-size="${S.f(fcr)}" letter-spacing="${S.f(0.02 * fcr)}" fill="${C.paper}" opacity=".7">${S.esc(t)}</text>`;
  });
  return s;
}
