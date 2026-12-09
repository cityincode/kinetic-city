// CH. 06 / MINIBUS: the drawing. Pure functions that return SVG strings, shared by the frame
// page (render/), the live page (live/) and the tests. The minibus itself is a Lottie
// animation laid over the SVG at heroPlacement().
import { relaxGaps, fmtClock } from './route.js';

export const PAL = {
  paper: '#EDEAE2', night: '#0E1A2B', magenta: '#E2367A', cyan: '#29C4D6', violet: '#9B6BFF',
  cyanSoft: '#BFEDF2', magentaSoft: '#F6C3D7', violetSoft: '#DCCDFF', road: '#D3EEF0',
};
// Lottie canvas: the wheels touch the road at (200, 266)
export const HERO = { w: 400, h: 300, footX: 200, footY: 266, wheelHalf: 74 };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f1 = (x) => +x.toFixed(1);

// ---------------------------------------------------------------- layout
// x: scheduled running time from the first stop (from the TD ETA schedule; falls back to
// straight-line distance), relaxed so no two stops sit closer than a label's width;
// y: ground height at each stop from the LandsD DTM.
export function layout(data, W = 1920, H = 1080) {
  const portrait = H > W;
  const x0 = portrait ? 150 : 300, x1 = W - (portrait ? 150 : 300);
  const base = portrait ? H * 0.56 : H * 0.655, top = portrait ? Math.max(H * 0.30, 400) : H * 0.28;
  const stops = data.stops;
  const run = data.scheduledMinutesFromFirstStop;
  const byTime = Array.isArray(run) && run.length === stops.length && run.every((x) => x != null);
  const dist = byTime ? run : stops.map((s) => s.dist);
  const span = dist.at(-1) - dist[0] || 1;
  const xsRaw = dist.map((d) => x0 + ((d - dist[0]) / span) * (x1 - x0));
  const xs = relaxGaps(xsRaw, portrait ? 116 : 150);
  const zMax = Math.max(...stops.map((s) => s.z ?? 0), 1);
  const ys = stops.map((s) => base - ((s.z ?? 0) / zMax) * (base - top));
  const pxPerMx = (x1 - x0) / span, pxPerMz = (base - top) / zMax;
  const pts = [[portrait ? 40 : 110, ys[0]], ...xs.map((x, i) => [x, ys[i]]), [W - (portrait ? 40 : 110), ys.at(-1)]];
  const curve = monotone(pts);
  return {
    W, H, portrait, xs, ys, base, top, curve, stops, byTime,
    exaggeration: byTime ? null : Math.round(pxPerMz / pxPerMx),
    pxPerMinute: byTime ? pxPerMx : null,
    labelY: portrait ? H * 0.615 : H * 0.735,
    stripY: portrait ? H * 0.885 : H * 0.905,
    stagger: portrait ? 125 : 0,
    stripX: portrait ? [90, W - 90] : [300, W - 300],
  };
}

// Fritsch-Carlson monotone cubic through points sorted by x: no overshoot, so the road never
// dips below a stop it is climbing to.
export function monotone(pts) {
  const n = pts.length;
  const d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((pts[i + 1][1] - pts[i][1]) / (pts[i + 1][0] - pts[i][0]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], h = a * a + b * b;
    if (h > 9) { const t = 3 / Math.sqrt(h); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const seg = (x) => { let i = 0; while (i < n - 2 && x > pts[i + 1][0]) i++; return i; };
  const at = (x) => {
    const i = seg(x), [xa, ya] = pts[i], [xb, yb] = pts[i + 1], h = xb - xa, t = Math.min(1, Math.max(0, (x - xa) / h));
    const t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * h * m[i + 1];
    const dy = ((6 * t2 - 6 * t) * ya + (3 * t2 - 4 * t + 1) * h * m[i] + (-6 * t2 + 6 * t) * yb + (3 * t2 - 2 * t) * h * m[i + 1]) / h;
    return { y, slope: dy };
  };
  let dPath = `M${f1(pts[0][0])} ${f1(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = pts[i + 1][0] - pts[i][0];
    dPath += ` C${f1(pts[i][0] + h / 3)} ${f1(pts[i][1] + (m[i] * h) / 3)} ${f1(pts[i + 1][0] - h / 3)} ${f1(pts[i + 1][1] - (m[i + 1] * h) / 3)} ${f1(pts[i + 1][0])} ${f1(pts[i + 1][1])}`;
  }
  return { at, d: dPath, pts };
}

// road between two x positions as a path (sampled), for the soft cyan underlay
function roadPath(L, xa, xb) {
  let d = '';
  const n = Math.max(2, Math.ceil((xb - xa) / 8));
  for (let k = 0; k <= n; k++) { const x = xa + ((xb - xa) * k) / n; d += `${k ? 'L' : 'M'}${f1(x)} ${f1(L.curve.at(x).y)}`; }
  return d;
}

// position in stop units (0 = first stop, n-1 = last) -> point on the road + tilt
export function heroPlacement(L, pos, scale) {
  const n = L.xs.length;
  const p = Math.min(n - 1, Math.max(0, pos));
  const i = Math.min(n - 2, Math.floor(p)), fr = p - i;
  const x = L.xs[i] + (L.xs[i + 1] - L.xs[i]) * fr;
  const sc = scale ?? (L.portrait ? 0.58 : 0.72);
  // sit both wheels on the road: tilt to the chord between the two contact points
  const half = HERO.wheelHalf * sc;
  const ya = L.curve.at(x - half).y, yb = L.curve.at(x + half).y;
  const angle = Math.max(-38, Math.min(38, (Math.atan2(yb - ya, 2 * half) * 180) / Math.PI));
  return { x, y: (ya + yb) / 2, angle, scale: sc };
}

// CSS transform for a 400 x 300 Lottie box whose transform-origin is the wheel contact point
export function heroCSS(pl) {
  return `translate(${f1(pl.x - HERO.footX)}px, ${f1(pl.y - HERO.footY)}px) rotate(${f1(pl.angle)}deg) scale(${pl.scale})`;
}

// ---------------------------------------------------------------- drawing
const T = (x, y, s, { size = 14, fill = PAL.night, op = 1, anchor = 'start', weight = 400, track = 0.08, family = 'mono', extra = '' } = {}) =>
  `<text x="${f1(x)}" y="${f1(y)}" font-family="${family === 'tc' ? "'Noto Sans TC', 'JetBrains Mono', sans-serif" : "'JetBrains Mono', monospace"}" font-size="${size}" font-weight="${weight}" fill="${fill}"${op < 1 ? ` fill-opacity="${op}"` : ''} text-anchor="${anchor}" letter-spacing="${track}em"${extra}>${esc(s)}</text>`;

// state: {
//   clockText, mode: 'archive'|'live', sleeping, hero: placement|null, zzzPhase (0..1 loop),
//   stopState: [{ eta: '3 MIN'|null, hot: bool }], passed: stop index reached by the hero,
//   others: [pos...] (other minibuses on the road, live only),
//   headline: [big line, small line], note: string, strip: { ticks:[0..1], now: 0..1|null, label },
//   credit, titleSub
// }
export function sceneSVG(L, st, opt = {}) {
  const { W, H } = L;
  const out = [];
  const s = L.portrait ? 1.25 : 1;
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  out.push(`<rect width="${W}" height="${H}" fill="${PAL.paper}"/>`);

  // title block, top-left
  const mx = L.portrait ? 70 : 90, my = L.portrait ? 96 : 92;
  out.push(T(mx, my, 'CH. 06 / MINIBUS', { size: 15 * s, op: 0.6, track: 0.16 }));
  out.push(T(mx, my + 46 * s, 'GREEN MINIBUS HKI 1', { size: 34 * s, weight: 600, track: 0.08 }));
  out.push(T(mx, my + 84 * s, '專線小巴 1 號 · 中環 → 山頂', { size: 22 * s, family: 'tc', op: 0.8, track: 0.04 }));
  out.push(T(mx, my + 114 * s, st.titleSub || 'CENTRAL (HONG KONG STATION) → THE PEAK', { size: 13 * s, op: 0.55, track: 0.1 }));

  // clock + countdown, top-right
  // portrait: under the title on the left, where the hill is still low; landscape: top-right
  const rx = L.portrait ? mx : W - mx, ra = L.portrait ? 'start' : 'end';
  const cy = L.portrait ? my + 250 * s : my + 40;
  out.push(T(rx, cy, st.clockText, { size: L.portrait ? 64 * s : 72, anchor: ra, weight: 300, track: 0.04 }));
  const hy = L.portrait ? cy + 44 * s : my + 84;
  if (st.headline?.[0]) out.push(T(rx, hy, st.headline[0], { size: 17 * s, anchor: ra, fill: st.sleeping ? PAL.violet : PAL.night, weight: 500, track: 0.1 }));
  if (st.headline?.[1]) out.push(T(rx, hy + 26 * s, st.headline[1], { size: 13 * s, anchor: ra, op: 0.55, track: 0.1 }));

  // the road: a soft cyan band under the route, the hill line over it
  out.push(`<path d="${roadPath(L, L.xs[0], L.xs.at(-1))}" fill="none" stroke="${PAL.road}" stroke-width="${16 * s}" stroke-linecap="round" stroke-linejoin="round"/>`);
  out.push(`<path d="${L.curve.d}" fill="none" stroke="${PAL.night}" stroke-opacity="0.22" stroke-width="2.5" stroke-linecap="round"/>`);
  out.push(`<path d="${roadPath(L, L.xs[0], L.xs.at(-1))}" fill="none" stroke="${PAL.night}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>`);

  // stops: dot on the road, a hairline down to the label row
  L.xs.forEach((x, i) => {
    const y = L.ys[i];
    const ss = st.stopState?.[i] || {};
    const reached = st.passed != null && i <= st.passed;
    out.push(`<line x1="${f1(x)}" y1="${f1(y + 16)}" x2="${f1(x)}" y2="${f1(L.labelY + (i % 2 ? L.stagger : 0) - 34 * s)}" stroke="${PAL.night}" stroke-opacity="0.18" stroke-width="1.2" stroke-dasharray="2 6" stroke-linecap="round"/>`);
    const fill = ss.hot ? PAL.magenta : reached ? PAL.cyan : PAL.paper;
    out.push(`<circle cx="${f1(x)}" cy="${f1(y)}" r="${8.5 * s}" fill="${fill}" stroke="${PAL.night}" stroke-width="2.5"/>`);
    const ly = L.labelY + (i % 2 ? L.stagger : 0);
    out.push(T(x, ly - 8 * s, String(i + 1).padStart(2, '0'), { size: 11 * s, anchor: 'middle', op: 0.45, track: 0.1 }));
    out.push(T(x, ly + 14 * s, L.stops[i].short_en, { size: 12.5 * s, anchor: 'middle', op: 0.8, track: 0.06 }));
    out.push(T(x, ly + 38 * s, L.stops[i].short_tc, { size: 15 * s, anchor: 'middle', family: 'tc', op: 0.7, track: 0.02 }));
    if (ss.eta) out.push(T(x, ly + 68 * s, ss.eta, { size: 16 * s, anchor: 'middle', fill: ss.hot ? PAL.magenta : PAL.night, op: ss.dim ? 0.4 : 1, weight: ss.dim ? 400 : 600, track: 0.06 }));
    if (ss.sub) out.push(T(x, ly + 88 * s, ss.sub, { size: 10.5 * s, anchor: 'middle', op: 0.45, track: 0.08 }));
  });

  // other minibuses on the road (live): small cyan capsules
  for (const pos of st.others || []) {
    const pl = heroPlacement(L, pos, 1);
    out.push(`<g transform="translate(${f1(pl.x)} ${f1(pl.y)}) rotate(${f1(pl.angle)})"><rect x="-15" y="-19" width="30" height="16" rx="8" fill="${PAL.paper}" stroke="${PAL.night}" stroke-width="2"/><rect x="-15" y="-19" width="30" height="6" rx="3" fill="${PAL.cyan}"/></g>`);
  }

  // zzz above the sleeping minibus
  if (st.sleeping && st.hero) out.push(zzz(st.hero, st.zzzPhase || 0, s));

  // day strip: one tick per scheduled departure
  if (st.strip) {
    const [sx0, sx1] = L.stripX, sy = L.stripY;
    out.push(`<line x1="${sx0}" y1="${f1(sy)}" x2="${sx1}" y2="${f1(sy)}" stroke="${PAL.night}" stroke-opacity="0.16" stroke-width="1.5"/>`);
    for (const t of st.strip.future || []) {
      const x = sx0 + (sx1 - sx0) * t;
      out.push(`<line x1="${f1(x)}" y1="${f1(sy - 9)}" x2="${f1(x)}" y2="${f1(sy)}" stroke="${PAL.night}" stroke-opacity="0.16" stroke-width="2.2" stroke-linecap="round"/>`);
    }
    for (const t of st.strip.ticks) {
      const x = sx0 + (sx1 - sx0) * t;
      out.push(`<line x1="${f1(x)}" y1="${f1(sy - 9)}" x2="${f1(x)}" y2="${f1(sy)}" stroke="${PAL.cyan}" stroke-width="2.2" stroke-linecap="round"/>`);
    }
    for (const [t, lab] of st.strip.hours || []) {
      const x = sx0 + (sx1 - sx0) * t;
      out.push(T(x, sy + 22, lab, { size: 10.5 * s, anchor: 'middle', op: 0.4, track: 0.06 }));
    }
    if (st.strip.now != null) {
      const x = sx0 + (sx1 - sx0) * st.strip.now;
      out.push(`<circle cx="${f1(x)}" cy="${f1(sy)}" r="4.5" fill="${PAL.violet}"/>`);
    }
    if (st.strip.label) out.push(T(sx0, sy - 22, st.strip.label, { size: 11.5 * s, op: 0.6, track: 0.1 }));
    if (st.strip.right) out.push(T(sx1, sy - 22, st.strip.right, { size: 11.5 * s, op: 0.6, anchor: 'end', track: 0.1 }));
  }

  // notes: diagram honesty (bottom-right), credit (bottom-left)
  const by = H - (L.portrait ? 50 : 40);
  out.push(T(mx, by, st.credit, { size: 11.5 * s, op: 0.7, track: 0.08 }));
  if (st.note) out.push(T(L.portrait ? mx : W - mx, L.portrait ? by - 26 : by, st.note, { size: 11.5 * s, op: 0.5, anchor: L.portrait ? 'start' : 'end', track: 0.08 }));
  if (st.banner) out.push(T(W / 2, L.top - 80, st.banner, { size: 15 * s, anchor: 'middle', fill: PAL.violet, weight: 500, track: 0.12 }));
  out.push('</svg>');
  return out.join('\n');
}

// three soft z's drifting up and to the right, each on its own phase
function zzz(pl, phase, s) {
  const out = [];
  const r = pl.scale / 0.72;
  const bx = pl.x + 100 * r, by = pl.y - 150 * r;
  for (let k = 0; k < 3; k++) {
    const p = (phase + k / 3) % 1;
    const a = Math.sin(Math.PI * p);
    const x = bx + 56 * r * p + 7 * Math.sin(2 * Math.PI * p);
    const y = by - 90 * r * p;
    out.push(T(x, y, 'z', { size: (15 + 18 * p) * r * s, fill: PAL.violet, op: +(0.85 * a).toFixed(3), anchor: 'middle', weight: 600, track: 0 }));
  }
  return out.join('');
}

export { fmtClock };
