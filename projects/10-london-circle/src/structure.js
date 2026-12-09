// structure.js - the London object in world space. Pure, shared by the video and the live page.
//
// The tea cup wound up a stacked brick viaduct. Every node of the 37-node path stands at its
// real position in plan (kilometres east and north of the loop's centroid) and at a height
// set by cumulative scheduled run time from Hammersmith (z = 0) to Edgware Road the second
// time (z = HZ). Under the track a brick arcade wall runs down to the ground, its arches
// stacked in tiers, so the low Hammersmith tail is a one-arch viaduct and the end of the loop
// is a tower of arches. Edgware Road stands twice on the same spot: at the foot of the loop
// and at its top, with nothing between them.

import { DEG, rng } from './geometry.js';

export const GEO = {
  Z0: 0.35,        // deck height at Hammersmith (the first arch)
  HZ: 20,          // rise from Hammersmith to the top of the loop
  deckHalf: 0.17,  // half width of the deck
  deckThick: 0.12,
  lane: 0.075,     // lanes at -/+ lane from the centre line (left-hand running)
  tier: 0.85,      // height of one tier of arches
  bay: 0.46,       // target arch bay length along the wall
  plinthPad: 0.6,  // plinth margin around the plan
  plinthH: 0.28,
};

export const LOOP_START = 9; // Edgware Road, first visit (where the loop begins)

const km = (lat0, lon0) => (s) => [(s.lon - lon0) * 111.32 * Math.cos(lat0 * DEG), (s.lat - lat0) * 110.57];

export function makeWorld(ds) {
  const st = ds.stations, path = ds.path, N = path.length;
  const loopIdx = [...new Set(path.slice(LOOP_START))];
  const lat0 = loopIdx.reduce((a, i) => a + st[i].lat, 0) / loopIdx.length;
  const lon0 = loopIdx.reduce((a, i) => a + st[i].lon, 0) / loopIdx.length;
  const toKm = km(lat0, lon0);
  const plan = path.map((si) => toKm(st[si]));

  // height from cumulative median run time
  const cum = [0];
  for (let k = 0; k < N - 1; k++) cum.push(cum[k] + ds.link[k]);
  const total = cum[N - 1];
  const u = cum.map((c) => c / total);
  const z = u.map((v) => GEO.Z0 + GEO.HZ * v);

  // tangents and left normals (left of outbound travel = outside of the clockwise loop)
  const tan = plan.map((p, k) => {
    const a = plan[Math.max(0, k - 1)], b = plan[Math.min(N - 1, k + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1];
    if (k === N - 1) { dx = p[0] - plan[k - 1][0]; dy = p[1] - plan[k - 1][1]; }
    const l = Math.hypot(dx, dy) || 1;
    return [dx / l, dy / l];
  });
  const left = tan.map(([x, y]) => [-y, x]);

  // stations as rooms: footprint from the square root of annual entries + exits
  const maxE = Math.max(...st.map((s) => s.entex));
  const rooms = path.map((si, k) => {
    const s = st[si];
    const q = Math.sqrt(s.entex / maxE);
    const rnd = rng(4049 + si * 53);
    const dots = Math.max(1, Math.round(s.entex / 1e6)); // one dot = 1,000,000 a year
    return {
      k, si, q,
      w: 0.22 + 0.5 * q,  // along the track
      d: 0.2 + 0.36 * q,  // outward
      h: 0.22 + 0.3 * q,  // storey
      dots,
      pts: Array.from({ length: dots }, () => [rnd(), rnd()]),
    };
  });

  // plinth bounds
  const xs = plan.map((p) => p[0]), ys = plan.map((p) => p[1]);
  const pad = GEO.plinthPad;
  const plinth = [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];

  return { N, plan, z, u, tan, left, rooms, plinth, lat0, lon0, toKm, total, maxE };
}

// world position of a point at fraction f between nodes a and b, on a lane (-1 inner, +1 outer, 0 centre)
export function trackPoint(W, a, b, f, lane = 0) {
  const pa = W.plan[a], pb = W.plan[b];
  const la = W.left[a], lb = W.left[b];
  const o = lane * GEO.lane;
  return [
    pa[0] + (pb[0] - pa[0]) * f + (la[0] + (lb[0] - la[0]) * f) * o,
    pa[1] + (pb[1] - pa[1]) * f + (la[1] + (lb[1] - la[1]) * f) * o,
    W.z[a] + (W.z[b] - W.z[a]) * f,
  ];
}

// lane of a direction: outbound keeps left (outer side of the loop), inbound the other side
export const laneOf = (dir) => (dir === 'out' ? 1 : -1);
