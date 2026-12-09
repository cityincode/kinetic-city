// scene.js - (dataset, frame index) -> one SVG drawing. Pure function of its inputs:
// no clocks, no Math.random, so every frame renders byte-identically every time.
//
// The drawing: one lattice tower on a plinth engraved with the real map of the loop. The 30
// stations climb the tower as a spiral ramp, JY01 Tokyo at the foot to JY30 Yurakucho at the
// top, spaced by real scheduled run time. The inner loop (内回り, JY01 -> JY02 -> ...) climbs
// the ramp on its inner lane, the outer loop (外回り) comes down the outer lane, and the one
// link that closes the loop (Yurakucho <-> Tokyo) is the glass spine in the middle.
// Each station is a cut-away room sized by its real daily boardings.

import * as G from './geometry.js';
import * as S from './svg.js';
import { positionAt, makeIndex, stationActivity } from './schedule.js';
import HOUSE from '../../../shared/house-style.json' with { type: 'json' };

export const W = 1080;
export const H = 1920;
export const FPS = 30;
export const FRAMES = 450; // 15 s
export const FONT_FAMILY = HOUSE.type.latin; // JetBrains Mono, loaded by render.mjs
export const JP_FAMILY = 'Noto Sans JP';     // fonts/NotoSansJP-VF.ttf (SIL OFL)
const C = { ...HOUSE.palette, ...HOUSE.tints };
export const PALETTE = C;

// derived tones, all mixed from house colours
const T = {
  deck: S.mix(C.night, C.storm, 0.2),
  deckRim: S.mix(C.night, C.storm, 0.42),
  deckRimIn: S.mix(C.night, C.storm, 0.3),
  lane: S.mix(C.night, C.storm_hi, 0.55),
  edge: S.mix(C.night, C.paper, 0.55),
  lattice: S.mix(C.night, C.storm, 0.78),
  latticeLo: S.mix(C.night, C.storm, 0.5),
  roomFloor: S.mix(C.night, C.storm, 0.16),
  roomWall: S.mix(C.night_lo, C.storm, 0.12),
  roomWallLit: S.mix(C.night, C.cyan, 0.2),
  roomEdge: S.mix(C.night, C.paper, 0.62),
  plinth: C.night_hi,
  hall: S.mix(C.night, C.night_hi, 0.9),
  hallWin: S.mix(C.night, C.storm, 0.12),
  plinthSide: S.mix(C.night_lo, C.storm, 0.18),
  grid: S.mix(C.night_hi, C.storm, 0.35),
  dim: S.mix(C.night, C.paper, 0.7),
  faint: S.mix(C.night, C.paper, 0.42),
  outer: S.mix(C.paper, C.cyan, 0.18), // outer-loop trains: paper leaning cyan
  inner: C.cyan,                       // inner-loop trains
};
const TRACK = 0.08;
const MONO = `'${FONT_FAMILY}', monospace`;
const JP = `'${JP_FAMILY}', '${FONT_FAMILY}', sans-serif`;

// ------------------------------------------------------------------ world constants
export const GEO = {
  R: 8.6,           // ramp centre-line radius
  half: 1.5,        // ramp half width
  lane: 0.72,        // lanes at R -/+ lane: inner loop inside, outer loop outside
  thick: 0.45,      // ramp deck thickness
  turns: 5,
  z0: 6,            // ramp foot (JY01)
  hs: 62,           // ramp rise, foot to top (JY30)
  core: 4.6,        // core half width (square lattice)
  coreBays: 4,      // bays per core face
  ringStep: 3.1,    // core ring spacing
  shaftOff: 0.75,   // spine tubes at +-shaftOff from the axis
  plinth: 16.5,     // plinth half size
  mapR: 15.5,       // radius the real map is fitted into
};
GEO.top = GEO.z0 + GEO.hs + 7;

// ------------------------------------------------------------------ preparation
export function prepare(ds, opt = {}) {
  const st = ds.stations;
  const n = st.length;
  // station positions along the ramp: cumulative median inner-loop run time JY01 -> JY30
  const { u, link, total } = stationU(ds);
  const maxR = Math.max(...st.map((s) => s.riders));
  const rooms = st.map((s, i) => {
    const k = Math.sqrt(s.riders / maxR); // area-ish: sqrt keeps Takanawa Gateway visible next to Shinjuku
    const rnd = G.rng(9001 + i * 31);
    return {
      i, k,
      w: 0.9 + 4.6 * k,         // along the ramp
      d: 1.4 + 3.1 * k,         // outward
      h: 1.5 + 2.1 * k,         // storey height
      dots: Math.max(2, Math.round(s.riders / 5000)), // one dot = 5,000 daily boardings
      seed: rnd,
      pts: Array.from({ length: Math.max(2, Math.round(s.riders / 5000)) }, () => [rnd(), rnd()]),
    };
  });
  // real map, fitted into the plinth: equirectangular around the loop centroid (km)
  const lat0 = st.reduce((a, s) => a + s.lat, 0) / n, lon0 = st.reduce((a, s) => a + s.lon, 0) / n;
  const km = st.map((s) => [(s.lon - lon0) * 111.32 * Math.cos(lat0 * G.DEG), (s.lat - lat0) * 110.57]);
  const rkm = Math.max(...km.map(([x, y]) => Math.hypot(x, y)));
  const mapK = GEO.mapR / rkm;
  const map = km.map(([x, y]) => [x * mapK, y * mapK]);
  // the hero: the train set (operation number = last two digits of the train number) with
  // the most runs in the day is drawn magenta all day
  const sets = new Map();
  ds.runs.forEach((r) => {
    const m = /(\d{2})([A-Z])$/.exec(r.no);
    const key = m ? m[1] + m[2] : r.no;
    sets.set(key, (sets.get(key) || 0) + 1);
  });
  let hero = null, best = 0;
  for (const [k, v] of [...sets.entries()].sort()) if (v > best) { best = v; hero = k; }
  const isHero = ds.runs.map((r) => (r.no.endsWith(hero) && /\d{2}[A-Z]$/.test(r.no)));
  // day clock: from just before the first train to just after the last one in
  const t0 = Math.floor((ds.summary.firstMin - 5) / 5) * 5;
  const t1 = ds.summary.lastMin + 5;
  return {
    ds, n, u, link, total, rooms, map, mapK, km, hero, heroRuns: isHero.filter(Boolean).length, isHero,
    idx: makeIndex(ds.runs), t0, t1, maxR,
    profileMax: Math.max(...ds.profile.map((p) => p[1])),
    model: !!ds.model,
  };
}

// frame -> minute of the service day. 0.5 s still at the start (just before the first train),
// 1 s still after the last train is in. Linear in between, so the soundtrack (src/audio.js)
// can place every departure on the same clock.
export const DAY_F0 = 15, DAY_F1 = 420;
export function minuteAt(prep, frame) {
  const f = G.clamp((frame - DAY_F0) / (DAY_F1 - DAY_F0));
  return prep.t0 + f * (prep.t1 - prep.t0);
}
// inverse: minute of the service day -> time in the clip, seconds (may fall outside the clip)
export function secondsAt(prep, minute) {
  return (DAY_F0 + ((minute - prep.t0) / (prep.t1 - prep.t0)) * (DAY_F1 - DAY_F0)) / FPS;
}
// minutes of timetable one video frame covers (also the motion-blur shutter)
export const minutesPerFrame = (prep) => (prep.t1 - prep.t0) / (DAY_F1 - DAY_F0);

// Station heights on the spiral, 0 (JY01, the foot) to 1 (JY30, the crown), from the median
// inner-loop link times. Shared by the scene, the soundtrack and the After Effects export.
export function stationU(ds) {
  const n = ds.stations.length;
  const link = ds.link.inner.map((v, i) => v ?? ds.link.outer[(i + 1) % n] ?? 2);
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + link[i - 1]);
  return { u: cum.map((c) => c / cum[n - 1]), link, total: cum[n - 1] };
}

// ------------------------------------------------------------------ world positions
export const zAt = (u) => GEO.z0 + GEO.hs * u;
export const thAt = (u) => Math.PI * 0.75 + G.TAU * GEO.turns * u; // JY01 at 135 deg
export const polar = (r, th, z) => [r * Math.cos(th), r * Math.sin(th), z];
export const laneR = (dir) => GEO.R + (dir === 'inner' ? -GEO.lane : GEO.lane);

// A station room's box in world space: floor corners B[0..3], ceiling Tp[0..3], radial and
// tangential unit vectors, and its four walls [corner a, corner b, outward normal].
export function roomBox(prep, i) {
  const rm = prep.rooms[i], u = prep.u[i];
  const th = thAt(u), z = zAt(u);
  const er = [Math.cos(th), Math.sin(th), 0], et = [-Math.sin(th), Math.cos(th), 0];
  const r0 = GEO.R + GEO.half + 0.15, r1 = r0 + rm.d;
  const zb = z - GEO.thick, zt = zb + rm.h;
  const pt = (r, t, zz) => [er[0] * r + et[0] * t, er[1] * r + et[1] * t, zz];
  const hw = rm.w / 2;
  const B = [pt(r0, -hw, zb), pt(r1, -hw, zb), pt(r1, hw, zb), pt(r0, hw, zb)];
  const Tp = B.map((p) => [p[0], p[1], zt]);
  const walls = [[1, 2, er], [3, 0, G.scale(er, -1)], [0, 1, G.scale(et, -1)], [2, 3, et]];
  return { B, Tp, er, et, r0, r1, zb, zt, pt, walls };
}

// spine tube position: the two tubes sit side by side across the bridge direction
const TH_FOOT = thAt(0);
const spineXY = (dir) => {
  const o = dir === 'inner' ? -GEO.shaftOff : GEO.shaftOff;
  return [-Math.sin(TH_FOOT) * o, Math.cos(TH_FOOT) * o];
};

// World point of a run at minute t (null if not running). The Yurakucho <-> Tokyo link is the
// spine: out along the top bridge to the axis, down (or up) the glass tube, out along the foot bridge.
function worldAt(prep, run, t) {
  const p = positionAt(run, t);
  return p ? worldAtPos(prep, run.dir, p) : null;
}
// World point for a position { a, b, f } on lane `dir` (also used by the live page, whose
// positions come from ODPT or the headway model rather than from a timetable run).
export function worldAtPos(prep, dir, p) {
  const n = prep.n, r = laneR(dir);
  if (p.a === p.b) return polar(r, thAt(prep.u[p.a]), zAt(prep.u[p.a]));
  const spine = (p.a === n - 1 && p.b === 0) || (p.a === 0 && p.b === n - 1);
  if (!spine) {
    const f = G.smoothstep(0, 1, p.f) * 0.7 + p.f * 0.3; // a little acceleration
    const ua = prep.u[p.a], ub = prep.u[p.b];
    const uu = G.lerp(ua, ub, f);
    return polar(r, thAt(uu), zAt(uu));
  }
  const [sx, sy] = spineXY(dir);
  const zTop = zAt(1), zFoot = zAt(0);
  const from = p.a === n - 1 ? zTop : zFoot, to = p.a === n - 1 ? zFoot : zTop;
  const thE = thAt(1); // == TH_FOOT (whole turns)
  const ends = [polar(r, thE, from), [sx, sy, from], [sx, sy, to], polar(r, thE, to)];
  const L = [r, Math.abs(to - from), r];
  const tot = L[0] + L[1] + L[2];
  let d = p.f * tot;
  for (let k = 0; k < 3; k++) {
    if (d <= L[k] || k === 2) return G.vlerp(ends[k], ends[k + 1], G.clamp(d / L[k]));
    d -= L[k];
  }
}

// geographic point of a run (on the plinth map), straight lines between stations
function mapAt(prep, run, t) {
  const p = positionAt(run, t);
  return p ? mapAtPos(prep, p) : null;
}
function mapAtPos(prep, p) {
  const a = prep.map[p.a], b = prep.map[p.b];
  return [G.lerp(a[0], b[0], p.f), G.lerp(a[1], b[1], p.f), 0.02];
}

// ------------------------------------------------------------------ camera
// video: a slow rise from the plinth (first trains) to the crown (last train), with a gentle
// orbit; poster / print: the whole tower.
export function camera(prep, frame, mode, w, h) {
  const pAz = 45 * G.DEG;
  if (mode !== 'video') { // poster, print and the live page: the whole tower
    const P0 = G.makeProjector({ preset: 'iso30', azimuth: pAz, s: 1 });
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * G.TAU;
      pts.push([GEO.plinth * Math.sign(Math.cos(a)), GEO.plinth * Math.sign(Math.sin(a)), -1.6]);
      pts.push(polar(GEO.R + GEO.half + 5, a, GEO.top - 2));
      pts.push(polar(GEO.R + GEO.half + 5, a, GEO.z0));
    }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const p of pts) { const q = P0(p); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
    const top = h * 0.135, bot = h * 0.075;
    const s = Math.min((w * (mode === 'print' ? 0.52 : 0.9)) / (x1 - x0), (h - top - bot) / (y1 - y0));
    return G.makeProjector({ preset: 'iso30', azimuth: pAz, s, cx: w / 2 - (s * (x0 + x1)) / 2, cy: top + (h - top - bot) / 2 - (s * (y0 + y1)) / 2 });
  }
  const tt = G.clamp(frame / (FRAMES - 1));
  const az = pAz + (G.easeInOutCubic(tt) - 0.5) * 28 * G.DEG;
  const s = (w / 1080) * 31;
  const P0 = G.makeProjector({ preset: 'iso30', azimuth: az, s });
  // look-at height rises with the day: plinth at the start, crown at the end
  const e = G.easeInOutCubic(G.clamp((frame - 6) / (FRAMES - 30)));
  const zc = G.lerp(13, GEO.top - 27, e);
  const q = P0([0, 0, zc]);
  return G.makeProjector({ preset: 'iso30', azimuth: az, s, cx: w / 2, cy: h * 0.56 - q[1] });
}

// ------------------------------------------------------------------ the frame
const STYLE = `<style>
.lt{fill:none;stroke:${T.lattice};stroke-width:.8}
.ll{fill:none;stroke:${T.latticeLo};stroke-width:.6}
.dk{fill:${T.deck};stroke:${T.deck};stroke-width:.6;stroke-linejoin:round}
.dr{fill:${T.deckRim};stroke:${T.deckRim};stroke-width:.6;stroke-linejoin:round}
.di{fill:${T.deckRimIn};stroke:${T.deckRimIn};stroke-width:.6;stroke-linejoin:round}
.pf{fill:${S.mix(C.night, C.storm, 0.45)};stroke:none}
.ln{fill:none;stroke:${T.lane};stroke-width:.7}
.ed{fill:none;stroke:${T.edge};stroke-width:.9}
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
.jp{font-family:${JP}}
</style>`;

export function buildFrame(prep, frame, opt = {}) {
  const mode = opt.mode || 'video';
  const w = opt.W || W, h = opt.H || H;
  const k = w / 1080; // UI scale
  const P = camera(prep, frame, mode, w, h);
  const minute = opt.minute ?? minuteAt(prep, frame);
  const ds = prep.ds, n = prep.n;
  const view = [P.M[6], P.M[7], P.M[8]]; // depth axis in world: dot > 0 means facing away
  const facing = (nrm) => G.dot(nrm, view) < 0;
  const items = []; // [depth, svg]
  const put = (d, svg) => items.push([d, svg]);
  const dOf = (p) => P(p)[2];
  const pth = (pts, cls, close = true, extra = '') => `<path class="${cls}" d="${S.pathD(pts.map(P), close)}"${extra}/>`;

  // ---------- activity
  const shutter = mode === 'video' ? minutesPerFrame(prep) : 2.4; // minutes of motion blur behind each train
  // opt.trains (live page): [{ dir, a, b, f, dwell, hero, tag }] positions given directly
  const ext = opt.trains || null;
  const active = ext ? [] : prep.idx.active(minute - shutter, minute);
  const live = active.filter((i) => positionAt(ds.runs[i], minute));
  const act = ext ? extActivity(ext, n) : stationActivity(ds.runs, live, minute, n);
  const nLive = ext ? ext.length : live.length;

  // ---------- plinth with the real map
  const pz = 0, pd = 1.6, ph = GEO.plinth;
  const corners = [[-ph, -ph], [ph, -ph], [ph, ph], [-ph, ph]];
  const BIG = 1e6; // plinth is always the farthest thing
  put(BIG, pth(corners.map(([x, y]) => [x, y, pz]), 'pl'));
  for (let e = 0; e < 4; e++) {
    const a = corners[e], b = corners[(e + 1) % 4];
    const nrm = [(a[1] - b[1]) === 0 ? 0 : Math.sign(b[1] - a[1]), (a[0] - b[0]) === 0 ? 0 : Math.sign(a[0] - b[0]), 0];
    if (facing(nrm)) put(BIG, pth([[a[0], a[1], pz], [b[0], b[1], pz], [b[0], b[1], pz - pd], [a[0], a[1], pz - pd]], 'ps'));
  }
  {
    // 1 km grid on the plinth
    const step = prep.mapK; // world units per km
    let d = '';
    for (let x = -Math.floor(ph / step) * step; x <= ph; x += step) d += S.pathD([P([x, -ph, pz]), P([x, ph, pz])]);
    for (let y = -Math.floor(ph / step) * step; y <= ph; y += step) d += S.pathD([P([-ph, y, pz]), P([ph, y, pz])]);
    let m = S.pathD(prep.map.map(([x, y]) => P([x, y, pz])), true);
    let dots = '';
    prep.map.forEach(([x, y], i) => {
      const q = P([x, y, pz]);
      const r = (1.2 + 3.2 * prep.rooms[i].k) * k;
      dots += `<circle cx="${S.f(q[0])}" cy="${S.f(q[1])}" r="${S.f(r)}" fill="${C.night}" stroke="${act[i] ? C.cyan : T.dim}" stroke-width="${S.f(0.9 * k)}"/>`;
      const out = G.norm([x, y, 0]);
      const lq = P([x + out[0] * 1.3, y + out[1] * 1.3, pz]);
      dots += `<text class="mono" x="${S.f(lq[0])}" y="${S.f(lq[1] + 3 * k)}" font-size="${S.f(8.5 * k)}" text-anchor="middle" fill="${C.storm_hi}">${ds.stations[i].code.slice(2)}</text>`;
    });
    // north arrow + scale note on the plinth edge
    const na = P([ph - 2.2, ph - 4.5, pz]), nb = P([ph - 2.2, ph - 1.6, pz]);
    put(BIG - 1, `<path class="gr" d="${d}"/><path class="mp" d="${m}"/>${dots}` +
      `<path d="${S.pathD([na, nb])}" stroke="${T.dim}" stroke-width="${S.f(1 * k)}"/>` +
      `<text class="mono" x="${S.f(nb[0])}" y="${S.f(nb[1] - 4 * k)}" font-size="${S.f(10 * k)}" fill="${T.dim}" text-anchor="middle">N</text>`);
    // trains on the map (geographic)
    let md = '';
    for (const i of live) {
      const q = mapAt(prep, ds.runs[i], minute);
      if (!q) continue;
      const s = P(q);
      const col = prep.isHero[i] ? C.magenta : ds.runs[i].dir === 'inner' ? T.inner : T.outer;
      md += `<circle cx="${S.f(s[0])}" cy="${S.f(s[1])}" r="${S.f(2 * k)}" fill="${col}"/>`;
    }
    for (const tr of ext || []) {
      const s = P(mapAtPos(prep, tr));
      const col = tr.hero ? C.magenta : tr.dir === 'inner' ? T.inner : T.outer;
      md += `<circle cx="${S.f(s[0])}" cy="${S.f(s[1])}" r="${S.f(2 * k)}" fill="${col}"/>`;
    }
    put(BIG - 2, md);
  }

  // ---------- the hall: two far walls of a much larger megastructure, faint, for depth
  {
    const X = 34, Z0 = -2, Z1 = GEO.top + 16, step = 3.4;
    let d = '', win = '';
    const rnd = G.rng(77);
    for (const [ax, sgn] of [[0, 1], [1, 1]]) {
      const pt = (a, z) => (ax === 0 ? [X * sgn, a, z] : [a, X * sgn, z]);
      for (let a = -X; a <= X + 1e-6; a += step) d += S.pathD([P(pt(a, Z0)), P(pt(a, Z1))]);
      for (let z = Z0; z <= Z1 + 1e-6; z += step) d += S.pathD([P(pt(-X, z)), P(pt(X, z))]);
      for (let a = -X; a < X - 1e-6; a += step)
        for (let z = Z0; z < Z1 - 1e-6; z += step) {
          if (rnd() > 0.035) continue;
          const q = [pt(a + 0.5, z + 1.3), pt(a + step - 0.5, z + 1.3), pt(a + step - 0.5, z + 1.9), pt(a + 0.5, z + 1.9)];
          win += S.pathD(q.map(P), true);
        }
    }
    put(BIG + 10, `<path d="${d}" stroke="${T.hall}" stroke-width="${S.f(0.7 * k)}" fill="none"/><path d="${win}" fill="${T.hallWin}"/>`);
  }

  // ---------- lattice core
  const c = GEO.core, nb = GEO.coreBays;
  const colXY = [];
  for (let f = 0; f < 4; f++)
    for (let j = 0; j < nb; j++) {
      const t = -c + (2 * c * j) / nb;
      colXY.push(f === 0 ? [t, -c] : f === 1 ? [c, t] : f === 2 ? [-t, c] : [-c, -t]);
    }
  const rings = [];
  for (let z = 0; z <= GEO.top + 1e-6; z += GEO.ringStep) rings.push(z);
  for (let r = 0; r < rings.length - 1; r++) {
    const za = rings[r], zb = rings[r + 1];
    for (let j = 0; j < colXY.length; j++) {
      const a = colXY[j], b = colXY[(j + 1) % colXY.length];
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (za + zb) / 2];
      let d = S.pathD([P([a[0], a[1], za]), P([a[0], a[1], zb])]) + S.pathD([P([a[0], a[1], zb]), P([b[0], b[1], zb])]);
      // X bracing on alternating bays
      const diag = (r + j) % 2 === 0
        ? S.pathD([P([a[0], a[1], za]), P([b[0], b[1], zb])])
        : S.pathD([P([b[0], b[1], za]), P([a[0], a[1], zb])]);
      put(dOf(mid), `<path class="lt" d="${d}"/><path class="ll" d="${diag}"/>`);
    }
  }
  // crown: an open lattice pyramid over the top ring, a mast and a violet beacon ("now")
  {
    const zt = rings[rings.length - 1], zp = zt + 7.5;
    const sq = (h, zz) => [[-h, -h], [h, -h], [h, h], [-h, h]].map(([x, y]) => [x, y, zz]);
    const top = sq(c, zt), mid = sq(c * 0.55, zt + 3.6), apex = [0, 0, zp];
    for (let e = 0; e < 4; e++) {
      const a = top[e], b = top[(e + 1) % 4], m = mid[e], m2 = mid[(e + 1) % 4];
      put(dOf(G.vlerp(a, m2, 0.5)) - 0.4, `<path class="lt" d="${S.pathD([P(a), P(m), P(apex)]) + S.pathD([P(m), P(m2)])}"/><path class="ll" d="${S.pathD([P(a), P(m2)]) + S.pathD([P(b), P(m)])}"/>`);
    }
    const m0 = P(apex), m1 = P([0, 0, zp + 6]);
    const blink = mode === 'video' ? 0.35 + 0.65 * (0.5 + 0.5 * Math.cos((frame / FPS) * G.TAU * 0.5)) : 1;
    put(dOf(apex) - 0.8, `<path d="${S.pathD([m0, m1])}" stroke="${C.storm_hi}" stroke-width="${S.f(1.2 * k)}"/>` +
      `<circle cx="${S.f(m1[0])}" cy="${S.f(m1[1])}" r="${S.f(3.2 * k)}" fill="${C.violet}" opacity="${S.f(blink, 2)}"/>`);
  }

  // ---------- the glass spine (Yurakucho <-> Tokyo) and its two bridges
  {
    const zTop = zAt(1), zFoot = zAt(0), seg = 2.4;
    for (const dir of ['inner', 'outer']) {
      const [sx, sy] = spineXY(dir);
      for (let z = zFoot; z < zTop - 1e-6; z += seg) {
        const z2 = Math.min(zTop, z + seg);
        put(dOf([sx, sy, (z + z2) / 2]) - 0.05, `<path class="sp" d="${S.pathD([P([sx - 0.3, sy, z]), P([sx - 0.3, sy, z2])]) + S.pathD([P([sx + 0.3, sy, z]), P([sx + 0.3, sy, z2])])}"/>`);
      }
      for (const z of [zTop, zFoot]) {
        const r = laneR(dir);
        const a = polar(r, TH_FOOT, z), b = [sx, sy, z];
        for (let q = 0; q < 4; q++) {
          const p0 = G.vlerp(a, b, q / 4), p1 = G.vlerp(a, b, (q + 1) / 4);
          const nx = -(b[1] - a[1]), ny = b[0] - a[0], nl = Math.hypot(nx, ny) || 1, o = 0.3;
          const off = (p, sg) => [p[0] + (sg * o * nx) / nl, p[1] + (sg * o * ny) / nl, p[2]];
          put(dOf(G.vlerp(p0, p1, 0.5)) - 0.05, `<path class="sp" d="${S.pathD([P(off(p0, 1)), P(off(p1, 1))]) + S.pathD([P(off(p0, -1)), P(off(p1, -1))])}"/>`);
        }
      }
    }
  }

  // ---------- the spiral ramp
  {
    const pieces = GEO.turns * 64;
    const ri = GEO.R - GEO.half, ro = GEO.R + GEO.half, th = GEO.thick;
    for (let q = 0; q < pieces; q++) {
      const ua = q / pieces, ub = (q + 1) / pieces;
      const ta = thAt(ua), tb = thAt(ub), za = zAt(ua), zb = zAt(ub);
      const mid = polar(GEO.R, (ta + tb) / 2, (za + zb) / 2);
      const top = [polar(ri, ta, za), polar(ro, ta, za), polar(ro, tb, zb), polar(ri, tb, zb)];
      let svg = pth(top, 'dk');
      const radial = [Math.cos((ta + tb) / 2), Math.sin((ta + tb) / 2), 0];
      if (facing(radial)) svg += pth([polar(ro, ta, za), polar(ro, tb, zb), polar(ro, tb, zb - th), polar(ro, ta, za - th)], 'dr');
      else svg += pth([polar(ri, ta, za), polar(ri, tb, zb), polar(ri, tb, zb - th), polar(ri, ta, za - th)], 'di');
      svg += `<path class="ln" d="${S.pathD([P(polar(GEO.R - GEO.lane, ta, za)), P(polar(GEO.R - GEO.lane, tb, zb))]) + S.pathD([P(polar(GEO.R + GEO.lane, ta, za)), P(polar(GEO.R + GEO.lane, tb, zb))])}"/>`;
      // sleepers: a short tie across each lane, one per deck piece
      {
        const tm = (ta + tb) / 2, zm = (za + zb) / 2;
        let d = "";
        for (const r of [GEO.R - GEO.lane, GEO.R + GEO.lane]) d += S.pathD([P(polar(r - 0.32, tm, zm)), P(polar(r + 0.32, tm, zm))]);
        svg += `<path class="ln" d="${d}"/>`;
      }
      svg += `<path class="ed" d="${S.pathD([P(polar(ro, ta, za)), P(polar(ro, tb, zb))])}"/>`;
      put(dOf(mid), svg);
      // spokes from the core every 1/16 turn
      if (q % 4 === 0) {
        const a = polar(ri, ta, za - th), cx = Math.cos(ta), cy = Math.sin(ta);
        const m = Math.max(Math.abs(cx), Math.abs(cy));
        const b = [(c * cx) / m, (c * cy) / m, za - th - 1.2];
        put(dOf(G.vlerp(a, b, 0.5)) + 0.2, `<path class="ll" d="${S.pathD([P(a), P(b)])}"/>`);
      }
    }
  }

  // ---------- platforms: a lighter strip across the ramp at every station
  for (let i = 0; i < n; i++) {
    const u = prep.u[i], du = 0.0045;
    const ta = thAt(u - du), tb = thAt(u + du), za = zAt(u - du), zb2 = zAt(u + du);
    const ri = GEO.R - GEO.half, ro = GEO.R + GEO.half;
    const quad = [polar(ri, ta, za), polar(ro, ta, za), polar(ro, tb, zb2), polar(ri, tb, zb2)];
    put(dOf(polar(GEO.R, thAt(u), zAt(u))) - 0.02, pth(quad, 'pf') + `<path class="ed" d="${S.pathD([P(quad[0]), P(quad[1])]) + S.pathD([P(quad[3]), P(quad[2])])}"/>`);
  }

  // ---------- station rooms (cut-away), sized by real boardings
  const labels = [];
  for (let i = 0; i < n; i++) {
    const rm = prep.rooms[i], u = prep.u[i];
    const th = thAt(u), z = zAt(u);
    const er = [Math.cos(th), Math.sin(th), 0], et = [-Math.sin(th), Math.cos(th), 0];
    const r0 = GEO.R + GEO.half + 0.15, r1 = r0 + rm.d;
    const zb = z - GEO.thick, zt = zb + rm.h;
    const pt = (r, t, zz) => [er[0] * r + et[0] * t, er[1] * r + et[1] * t, zz];
    const hw = rm.w / 2;
    const B = [pt(r0, -hw, zb), pt(r1, -hw, zb), pt(r1, hw, zb), pt(r0, hw, zb)];
    const Tp = B.map((p) => [p[0], p[1], zt]);
    const lit = act[i] > 0;
    let svg = pth(B, 'rf');
    // walls: [corner a, corner b, outward normal]
    const walls = [[1, 2, er], [3, 0, G.scale(er, -1)], [0, 1, G.scale(et, -1)], [2, 3, et]];
    const back = [], front = [];
    for (const [a, b, nrm] of walls) (facing(nrm) ? front : back).push([a, b]);
    for (const [a, b] of back) {
      const face = [B[a], B[b], Tp[b], Tp[a]];
      svg += pth(face, 'rw', true, lit ? ` fill="${T.roomWallLit}"` : '');
      // window mullions on back walls
      const nm = Math.max(1, Math.round(G.len(G.sub(B[b], B[a])) / 0.9));
      let d = '';
      for (let m = 1; m < nm; m++) {
        const f = m / nm;
        d += S.pathD([P(G.vlerp(B[a], B[b], f)), P(G.vlerp(Tp[a], Tp[b], f))]);
      }
      const zh = (zb + zt) / 2;
      d += S.pathD([P([B[a][0], B[a][1], zh]), P([B[b][0], B[b][1], zh])]);
      svg += `<path class="rc" d="${d}"/>`;
    }
    // crowd: one dot per 5,000 daily boardings, on the floor
    {
      let d = '';
      const pr = (0.9 + 0.25 * Math.min(1, act[i])) * k;
      for (const [a, b] of rm.pts) {
        const p = P(pt(r0 + 0.25 + a * (rm.d - 0.5), (b - 0.5) * (rm.w - 0.4), zb + 0.02));
        d += `M${S.f(p[0] - pr)} ${S.f(p[1])}h${S.f(2 * pr)}`;
      }
      svg += `<path d="${d}" stroke="${lit ? C.cyan : T.dim}" stroke-width="${S.f(1.5 * k)}" stroke-linecap="round" fill="none"/>`;
    }
    // cut edges: the removed front walls and ceiling leave only their outline
    for (const [a, b] of front) svg += pth([B[a], B[b], Tp[b], Tp[a]], 're', false);
    svg += pth(Tp, 're', true);
    put(dOf(pt((r0 + r1) / 2, 0, (zb + zt) / 2)), svg);
    // label anchor: above the outer top edge
    const la = P(pt(r1, 0, zt + 0.25));
    labels.push({ i, x: la[0], y: la[1], depth: dOf(pt(r1, 0, zt)), lit, side: P(pt(r1 + 1, 0, zt))[0] - P(pt(r0, 0, zt))[0] });
  }

  // ---------- trains: motion-blurred capsules on the ramp lanes and in the spine
  const heroHead = [];
  const zk = P.s / 24; // world-to-pixel scale relative to the poster
  for (const i of active) {
    const run = ds.runs[i];
    const t1 = Math.min(minute, run.stops[run.stops.length - 1][1]);
    const t0 = Math.max(minute - shutter, run.stops[0][2] - 0.33);
    if (t1 <= t0) continue;
    const hero = prep.isHero[i];
    const col = hero ? C.magenta : run.dir === 'inner' ? T.inner : T.outer;
    // dense sampling when the window touches the closing link (spine), so the streak turns its corners
    const spineLink = run.stops.some(([s], j) => j > 0 && ((s === 0 && run.stops[j - 1][0] === n - 1) || (s === n - 1 && run.stops[j - 1][0] === 0)) && run.stops[j][1] >= t0 && run.stops[j - 1][2] <= t1);
    const K = spineLink ? 64 : 10;
    const pts = [];
    for (let s = 0; s <= K; s++) { const q = worldAt(prep, run, t0 + ((t1 - t0) * s) / K); if (q) pts.push(q); }
    if (pts.length < 2) continue;
    const ending = minute > run.stops[run.stops.length - 1][1]; // already arrived: only the fading tail
    for (let s = 0; s < pts.length - 1; s++) {
      const f = (s + 1) / (pts.length - 1);
      const a = P(pts[s]), b = P(pts[s + 1]);
      const wdt = (hero ? 5.2 : 4.2) * zk * (0.4 + 0.6 * f);
      const op = (0.18 + 0.82 * f * f) * (ending ? 0.5 : 1);
      put(Math.min(a[2], b[2]) - 0.3, `<path d="M${S.f(a[0])} ${S.f(a[1])}L${S.f(b[0])} ${S.f(b[1])}" stroke="${col}" stroke-width="${S.f(wdt)}" stroke-linecap="round" opacity="${S.f(op, 2)}"/>`);
    }
    if (!ending) {
      const hd = P(pts[pts.length - 1]);
      put(hd[2] - 0.35, `<circle cx="${S.f(hd[0])}" cy="${S.f(hd[1])}" r="${S.f((hero ? 3.6 : 2.7) * zk)}" fill="${hero ? C.magenta : C.paper}"/>`);
      if (hero) heroHead.push({ hd, run });
    }
  }

  // ---------- external trains (live page): a head and a short tail back along its link
  for (const tr of ext || []) {
    const col = tr.hero ? C.magenta : tr.dir === 'inner' ? T.inner : T.outer;
    const pts = [];
    if (tr.dwell || tr.a === tr.b) pts.push(worldAtPos(prep, tr.dir, { a: tr.a, b: tr.a, f: 0 }));
    else for (let s = 0; s <= 8; s++) pts.push(worldAtPos(prep, tr.dir, { a: tr.a, b: tr.b, f: Math.max(0, tr.f - 0.45 * (1 - s / 8)) }));
    for (let s = 0; s < pts.length - 1; s++) {
      const f = (s + 1) / (pts.length - 1);
      const a = P(pts[s]), b = P(pts[s + 1]);
      put(Math.min(a[2], b[2]) - 0.3, `<path d="M${S.f(a[0])} ${S.f(a[1])}L${S.f(b[0])} ${S.f(b[1])}" stroke="${col}" stroke-width="${S.f((tr.hero ? 5.2 : 4.2) * zk * (0.4 + 0.6 * f))}" stroke-linecap="round" opacity="${S.f(0.18 + 0.82 * f * f, 2)}"/>`);
    }
    const hd = P(pts[pts.length - 1]);
    put(hd[2] - 0.35, `<circle cx="${S.f(hd[0])}" cy="${S.f(hd[1])}" r="${S.f((tr.hero ? 3.6 : 2.7) * zk)}" fill="${tr.hero ? C.magenta : C.paper}"/>`);
    if (tr.hero) heroHead.push({ hd, run: { no: tr.tag || '' } });
  }

  // ---------- painter's sort: far -> near
  items.sort((a, b) => b[0] - a[0]);
  let body = items.map((it) => it[1]).join('');

  // ---------- station labels (screen-aligned, over the drawing). Greedy placement: near-side
  // and busier stations first; a label that cannot find free space is reduced to its code.
  let lab = '';
  const dMid = P([0, 0, 0])[2];
  const boxes = [];
  const free = (b) => !boxes.some((o) => b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]);
  const uiTop = (mode === 'video' ? 300 : 0) * k, uiBot = h - (mode === 'video' ? 140 : 0) * k;
  const order = [...labels].sort((A, B) => (A.depth > dMid) - (B.depth > dMid) || ds.stations[B.i].riders - ds.stations[A.i].riders);
  const fs = 15 * k, fs2 = 10.5 * k;
  const bx0 = mode === 'print' ? w * 0.255 : 18 * k, bx1 = mode === 'print' ? w * 0.75 : w - 18 * k;
  for (const L of order) {
    const s = ds.stations[L.i];
    if (L.y < uiTop - 20 * k || L.y > uiBot + 20 * k) continue;
    const behind = L.depth > dMid;
    const op = behind ? 0.55 : 1;
    const right = L.side >= 0;
    const l2 = `${s.en} ${s.riders.toLocaleString('en-US')}`;
    const tw = Math.max(textW(s.code + ' ', 10 * k) + textW(s.ja, fs), textW(l2, fs2 * 1.04));
    let placed = null;
    for (const dy of [0, -16, 16, -32, 32, -48, 48, -64]) {
      for (const sideRight of [right, !right]) {
        let x = L.x + (sideRight ? 6 : -6) * k;
        let x0 = sideRight ? x : x - tw;
        if (x0 < bx0) x0 = bx0;
        if (x0 + tw > bx1) x0 = bx1 - tw;
        const y = L.y - 9 * k + dy * k;
        const box = [x0 - 2 * k, y - fs, x0 + tw + 2 * k, y + 16 * k];
        if (free(box)) { placed = { x0, y, box }; break; }
      }
      if (placed) break;
    }
    if (!placed) continue;
    boxes.push(placed.box);
    const { x0, y } = placed;
    const code = `<tspan class="mono" font-size="${S.f(10 * k)}" fill="${L.lit ? C.cyan : C.storm_hi}">${s.code} </tspan>`;
    const name = `<tspan class="jp" font-size="${S.f(fs)}" fill="${C.paper}">${S.esc(s.ja)}</tspan>`;
    const lx = G.clamp(L.x, x0, x0 + tw);
    lab += `<g opacity="${op}">` +
      `<path d="M${S.f(L.x)} ${S.f(L.y + 2 * k)}L${S.f(lx)} ${S.f(y + 5 * k)}" stroke="${T.faint}" stroke-width="${S.f(0.8 * k)}" fill="none"/>` +
      `<text x="${S.f(x0)}" y="${S.f(y)}">${code}${name}</text>` +
      `<text class="mono" x="${S.f(x0)}" y="${S.f(y + 13 * k)}" font-size="${S.f(fs2)}" letter-spacing="${S.f(0.04 * fs2)}" fill="${T.dim}">${S.esc(s.en)} <tspan fill="${C.cyan}">${s.riders.toLocaleString('en-US')}</tspan></text>` +
      `</g>`;
  }
  // hero tag
  for (const { hd, run } of heroHead) {
    lab += `<text class="mono" x="${S.f(hd[0] + 8 * k)}" y="${S.f(hd[1] - 6 * k)}" font-size="${S.f(10 * k)}" fill="${C.magenta}" letter-spacing="${S.f(0.8 * k)}">${S.esc(run.no)}</text>`;
  }

  const ui = overlay(prep, frame, minute, nLive, { mode, w, h, k, labels: opt.labels || {} });
  const svg = S.doc(w, h, STYLE + defs(w, h) + body + lab + ui, { background: C.night });
  return { svg, minute, live: nLive };
}

// trains standing at, or just leaving / reaching, each station (external positions)
function extActivity(trains, n) {
  const act = new Array(n).fill(0);
  for (const t of trains) {
    if (t.dwell || t.a === t.b || t.f < 0.15) act[t.a]++;
    else if (t.f > 0.85) act[t.b]++;
  }
  return act;
}

function defs(w, h) {
  return `<defs><linearGradient id="fadeTop" x1="0" y1="0" x2="0" y2="1">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".72" stop-color="${C.night}" stop-opacity=".92"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="fadeBot" x1="0" y1="1" x2="0" y2="0">` +
    `<stop offset="0" stop-color="${C.night}" stop-opacity="1"/><stop offset=".6" stop-color="${C.night}" stop-opacity=".9"/><stop offset="1" stop-color="${C.night}" stop-opacity="0"/></linearGradient></defs>`;
}

// ------------------------------------------------------------------ title, clock, day profile, legend, credit
function overlay(prep, frame, minute, nLive, { mode, w, h, k, labels: LB = {} }) {
  const ds = prep.ds;
  const m = 54 * k;
  let s = '';
  const topH = 300 * k, botH = 150 * k;
  s += `<rect x="0" y="0" width="${w}" height="${S.f(topH)}" fill="url(#fadeTop)"/>`;
  s += `<rect x="0" y="${S.f(h - botH)}" width="${w}" height="${S.f(botH)}" fill="url(#fadeBot)"/>`;
  const tr = (fs) => S.f(TRACK * fs);
  // title block (left)
  const f1 = 30 * k, f2 = 25 * k, f3 = 11.5 * k;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1)}" font-size="${S.f(f1)}" font-weight="700" letter-spacing="${tr(f1)}" fill="${C.paper}">KINETIC CITY · TOKYO</text>`;
  s += `<text x="${S.f(m)}" y="${S.f(m + f1 + 14 * k + f2)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${C.paper}"><tspan class="jp" font-weight="500">山手線</tspan><tspan class="mono" fill="${T.dim}"> / </tspan><tspan class="mono">YAMANOTE LINE</tspan></text>`;
  const sub = LB.sub ?? `30 STATIONS · ONE LOOP · ONE WEEKDAY · ${ds.summary.runs} SCHEDULED RUNS${prep.model ? ' (MODEL)' : ''}`;
  s += `<text class="mono" x="${S.f(m)}" y="${S.f(m + f1 + 14 * k + f2 + 24 * k)}" font-size="${S.f(f3)}" letter-spacing="${tr(f3)}" fill="${T.dim}">${S.esc(sub)}</text>`;
  // clock (right)
  const end = !LB.status && minute > ds.summary.lastMin + 1, before = !LB.status && minute < ds.summary.firstMin - 0.5;
  const fc = 58 * k;
  const clock = LB.clock ?? (end ? ds.summary.last : fmtMin(minute));
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82)}" font-size="${S.f(fc)}" font-weight="300" text-anchor="end" fill="${C.violet}">${clock}</text>`;
  const status = LB.status ?? (end ? 'LAST TRAIN IN · LINE STILL' : before ? 'BEFORE FIRST TRAIN' : `${String(nLive).padStart(2, ' ')} TRAINS ON THE LOOP`);
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82 + 22 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${end ? C.violet : C.paper}">${S.esc(status)}</text>`;
  s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + fc * 0.82 + 40 * k)}" font-size="${S.f(f3)}" text-anchor="end" letter-spacing="${tr(f3)}" fill="${LB.modeColor === 'violet' ? C.violet : T.dim}">${S.esc(LB.mode ?? 'WEEKDAY · JST')}</text>`;

  // day profile: trains on the loop every 5 min, real timetable
  const cx0 = m, cx1 = w - m, cy1 = m + 205 * k, ch = 46 * k;
  const xOf = (t) => cx0 + ((t - prep.t0) / (prep.t1 - prep.t0)) * (cx1 - cx0);
  let past = '', fut = '';
  const bw = Math.max(1, ((cx1 - cx0) * 5) / (prep.t1 - prep.t0) - 1 * k);
  for (const [t, v] of ds.profile) {
    if (!v) continue;
    const x = xOf(t), hh = (v / prep.profileMax) * ch;
    const r = `M${S.f(x)} ${S.f(cy1)}h${S.f(bw)}v${S.f(-hh)}h${S.f(-bw)}Z`;
    if (t <= minute) past += r; else fut += r;
  }
  s += `<path d="${fut}" fill="${C.cyan_lo}" opacity=".55"/><path d="${past}" fill="${C.cyan}"/>`;
  s += `<path d="M${S.f(cx0)} ${S.f(cy1 + 0.5)}H${S.f(cx1)}" stroke="${C.storm}" stroke-width="${S.f(0.8 * k)}"/>`;
  for (let hr = Math.ceil(prep.t0 / 60); hr * 60 <= prep.t1; hr++) {
    const x = xOf(hr * 60);
    s += `<path d="M${S.f(x)} ${S.f(cy1 + 1)}v${S.f(4 * k)}" stroke="${C.storm}" stroke-width="${S.f(0.8 * k)}"/>`;
    if (hr % 3 === 0) s += `<text class="mono" x="${S.f(x)}" y="${S.f(cy1 + 17 * k)}" font-size="${S.f(9.5 * k)}" text-anchor="middle" fill="${T.dim}">${String(hr % 24).padStart(2, '0')}</text>`;
  }
  const pk = ds.summary.peak;
  const pkT = ds.profile.find((p) => p[1] === pk.trains)[0];
  s += `<path d="M${S.f(xOf(pkT) + bw / 2)} ${S.f(cy1 - ch - 1 * k)}l${S.f(6 * k)} ${S.f(-6 * k)}h${S.f(4 * k)}" stroke="${C.violet}" stroke-width="${S.f(0.8 * k)}" fill="none"/>`;
  s += `<text class="mono" x="${S.f(xOf(pkT) + bw / 2 + 12 * k)}" y="${S.f(cy1 - ch - 4 * k)}" font-size="${S.f(9.5 * k)}" fill="${C.violet}">PEAK ${pk.trains} TRAINS · ${pk.time}</text>`;
  const nx = xOf(G.clamp(minute, prep.t0, prep.t1));
  s += `<path d="M${S.f(nx)} ${S.f(cy1 - ch - 2 * k)}V${S.f(cy1 + 6 * k)}" stroke="${C.violet}" stroke-width="${S.f(1.4 * k)}"/>`;
  // small clock readout riding the cursor, under the axis (kept clear of the hour labels)
  {
    const fs = 10.5 * k, tw = 5 * 0.6 * fs + 8 * k;
    const tx = G.clamp(nx, cx0 + tw / 2, cx1 - tw / 2);
    s += `<rect x="${S.f(tx - tw / 2)}" y="${S.f(cy1 + 7 * k)}" width="${S.f(tw)}" height="${S.f(15 * k)}" fill="${C.night}"/>`;
    s += `<text class="mono" x="${S.f(tx)}" y="${S.f(cy1 + 18.5 * k)}" font-size="${S.f(fs)}" text-anchor="middle" fill="${C.violet}">${fmtMin(G.clamp(minute, prep.t0, prep.t1))}</text>`;
  }
  s += `<text class="mono" x="${S.f(cx1)}" text-anchor="end" y="${S.f(cy1 - ch - 7 * k)}" font-size="${S.f(9.5 * k)}" fill="${T.dim}" letter-spacing="${tr(9.5 * k)}">${S.esc(LB.profile ?? 'TRAINS ON THE LOOP, EVERY 5 MIN')}</text>`;

  // legend (bottom right)
  const ly = h - 64 * k, lx = w - m;
  const f4 = 10.5 * k;
  const sw = (x, col, label, anchor = 'end') =>
    `<path d="M${S.f(x - 150 * k)} ${S.f(ly)}h${S.f(22 * k)}" stroke="${col}" stroke-width="${S.f(3.4 * k)}" stroke-linecap="round"/>` +
    `<text x="${S.f(x - 122 * k)}" y="${S.f(ly + 3.6 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">${creditSpans(label)}</text>`;
  s += sw(lx, T.inner, 'INNER LOOP UP 内回り');
  s += `<g transform="translate(0 ${S.f(18 * k)})">${sw(lx, T.outer, 'OUTER LOOP DOWN 外回り')}</g>`;
  s += `<g transform="translate(0 ${S.f(36 * k)})">${sw(lx, C.magenta, LB.hero ?? `TRAIN SET ${prep.hero ?? ''}`)}</g>`;
  s += `<text class="mono" x="${S.f(lx - 150 * k)}" y="${S.f(ly - 20 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">ROOM = DAILY BOARDINGS</text>`;
  s += `<text class="mono" x="${S.f(lx - 150 * k)}" y="${S.f(ly - 36 * k)}" font-size="${S.f(f4)}" fill="${T.dim}" letter-spacing="${tr(f4)}">1 DOT = 5,000</text>`;

  if (mode === 'print') s += printPanels(prep, minute, { w, h, k, m });

  // credit (bottom left): house style, uppercase, small, paper at 70 %
  const fcr = 11 * k;
  const src = ds.sources;
  const ed = src.timetable.edition ? `20${src.timetable.edition.slice(0, 2)}-${src.timetable.edition.slice(2)}` : '';
  const lines = LB.credit ?? [
    prep.model
      ? 'TIMETABLE: MODELLED FROM PUBLISHED-STYLE HEADWAYS, NOT REAL TRAIN TIMES'
      : /^ODPT/.test(src.timetable.name)
        ? `TIMETABLE: ODPT TRAINTIMETABLE, JR EAST, WEEKDAY, RETRIEVED ${src.timetable.retrieved}`
        : `TIMETABLE: JR EAST STATION TIMETABLES, WEEKDAY, ${ed} EDITION`,
    `RIDERSHIP: JR EAST 各駅の乗車人員 FY${src.ridership.fiscalYear} · STATIONS: WIKIDATA (CC0)`,
    `KINETIC CITY 07 · DRAWN IN CODE FROM ${prep.model ? 'REAL AND MODELLED' : 'REAL'} DATA`,
  ];
  if (prep.model && !LB.credit) s += `<text class="mono" x="${S.f(w - m)}" y="${S.f(m + 58 * k * 0.82 + 58 * k)}" font-size="${S.f(11.5 * k)}" text-anchor="end" letter-spacing="${tr(11.5 * k)}" fill="${C.violet}">SCHEDULE IS A MODEL</text>`;
  lines.forEach((t, j) => {
    s += `<text x="${S.f(m)}" y="${S.f(h - 64 * k + j * 17 * k)}" font-size="${S.f(fcr)}" letter-spacing="${tr(fcr)}" fill="${C.paper}" opacity=".7">${creditSpans(t)}</text>`;
  });
  return s;
}

// ------------------------------------------------------------------ print sheet side panels
// left: the 30 stations by daily boardings (the room sizes, as bars); right: the whole day as a
// time-distance ("string") diagram, every scheduled run one line, read top to bottom.
function printPanels(prep, minute, { w, h, k, m }) {
  const ds = prep.ds, n = prep.n;
  let s = '';
  const y0 = h * 0.222, y1 = h * 0.885;
  const tr = (fs) => S.f(TRACK * fs);
  // ---- left: boardings
  {
    const x0 = m, x1 = w * 0.245;
    const rowH = (y1 - y0) / n;
    const f1 = 10 * k, f2 = 8 * k;
    s += `<text class="mono" x="${S.f(x0)}" y="${S.f(y0 - 22 * k)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${T.dim}">DAILY BOARDINGS PER STATION, FY${ds.sources.ridership.fiscalYear}</text>`;
    s += `<text x="${S.f(x0)}" y="${S.f(y0 - 9 * k)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${T.faint}">${creditSpans('JR EAST 各駅の乗車人員 · ALL JR EAST LINES AT THE STATION')}</text>`;
    const bx = x0 + 102 * k, bw = x1 - bx - 34 * k;
    ds.stations.forEach((st, i) => {
      const y = y0 + rowH * (i + 0.62);
      const v = st.riders / prep.maxR;
      s += `<text class="mono" x="${S.f(x0)}" y="${S.f(y)}" font-size="${S.f(f2)}" fill="${C.storm_hi}">${st.code}</text>`;
      s += `<text class="jp" x="${S.f(x0 + 30 * k)}" y="${S.f(y)}" font-size="${S.f(st.ja.length > 5 ? f1 * 0.78 : f1)}" fill="${C.paper}">${S.esc(st.ja)}</text>`;
      s += `<path d="M${S.f(bx)} ${S.f(y - 3.2 * k)}h${S.f(Math.max(1, bw * v))}" stroke="${st.riders === prep.maxR ? C.violet : C.cyan}" stroke-width="${S.f(5 * k)}"/>`;
      s += `<text class="mono" x="${S.f(bx + bw * v + 4 * k)}" y="${S.f(y)}" font-size="${S.f(f2)}" fill="${T.dim}">${st.riders.toLocaleString('en-US')}</text>`;
    });
  }
  // ---- right: string diagram
  {
    const x0 = w * 0.765, x1 = w - m;
    const f2 = 8 * k;
    const tOf = (t) => y0 + ((t - prep.t0) / (prep.t1 - prep.t0)) * (y1 - y0);
    const xOf = (i) => x0 + (i / (n - 1)) * (x1 - x0);
    s += `<text class="mono" x="${S.f(x0)}" y="${S.f(y0 - 22 * k)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${T.dim}">EVERY SCHEDULED RUN, ONE WEEKDAY</text>`;
    s += `<text class="mono" x="${S.f(x0)}" y="${S.f(y0 - 9 * k)}" font-size="${S.f(f2)}" letter-spacing="${tr(f2)}" fill="${T.faint}">STATION ACROSS · TIME DOWN · ${ds.runs.length} RUNS</text>`;
    let grid = '';
    for (let i = 0; i < n; i++) grid += `M${S.f(xOf(i))} ${S.f(y0)}V${S.f(y1)}`;
    s += `<path d="${grid}" stroke="${T.grid}" stroke-width="${S.f(0.5 * k)}"/>`;
    for (let hr = Math.ceil(prep.t0 / 60); hr * 60 <= prep.t1; hr++) {
      const y = tOf(hr * 60);
      s += `<path d="M${S.f(x0 - 4 * k)} ${S.f(y)}H${S.f(x1)}" stroke="${T.grid}" stroke-width="${S.f(0.5 * k)}"/>`;
      s += `<text class="mono" x="${S.f(x0 - 7 * k)}" y="${S.f(y + 2.6 * k)}" font-size="${S.f(f2)}" text-anchor="end" fill="${T.dim}">${String(hr % 24).padStart(2, '0')}</text>`;
    }
    const paths = { inner: '', outer: '', hero: '' };
    ds.runs.forEach((r, ri) => {
      let d = '', prev = null;
      for (const [st, arr, dep] of r.stops) {
        const x = xOf(st);
        if (prev == null || Math.abs(st - prev) > 1) d += `M${S.f(x)} ${S.f(tOf(arr))}`; else d += `L${S.f(x)} ${S.f(tOf(arr))}`;
        if (dep > arr) d += `L${S.f(x)} ${S.f(tOf(dep))}`;
        prev = st;
      }
      if (prep.isHero[ri]) paths.hero += d; else paths[r.dir] += d;
    });
    s += `<path d="${paths.outer}" stroke="${T.outer}" stroke-width="${S.f(0.45 * k)}" fill="none" opacity=".55"/>`;
    s += `<path d="${paths.inner}" stroke="${C.cyan}" stroke-width="${S.f(0.45 * k)}" fill="none" opacity=".75"/>`;
    s += `<path d="${paths.hero}" stroke="${C.magenta}" stroke-width="${S.f(0.75 * k)}" fill="none"/>`;
    const yn = tOf(minute);
    s += `<path d="M${S.f(x0 - 4 * k)} ${S.f(yn)}H${S.f(x1 + 4 * k)}" stroke="${C.violet}" stroke-width="${S.f(1 * k)}"/>`;
    for (const i of [0, 4, 12, 16, 19, 24, 29]) s += `<text class="mono" x="${S.f(xOf(i))}" y="${S.f(y1 + 12 * k)}" font-size="${S.f(7 * k)}" text-anchor="middle" fill="${T.dim}">${ds.stations[i].code.slice(2)}</text>`;
  }
  return s;
}

// Japanese runs in the credit line take the JP font, the rest the house mono
function creditSpans(t) {
  return t.split(/([　-鿿]+)/).filter(Boolean)
    .map((p) => `<tspan class="${/[　-鿿]/.test(p) ? 'jp' : 'mono'}">${S.esc(p)}</tspan>`).join('');
}

// approximate advance width: JetBrains Mono is 0.6 em, CJK glyphs are 1 em
export const textW = (str, size) => [...str].reduce((a, ch) => a + (/[　-鿿＀-￯]/.test(ch) ? 1 : 0.6), 0) * size;

const fmtMin = (min) => {
  const m = Math.floor(min);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};
