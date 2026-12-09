// arrivals.js - TfL live arrival predictions -> estimated train positions on the tea cup.
// Pure (no fetch, no DOM): the live page feeds it the JSON from
// https://api.tfl.gov.uk/Line/circle/Arrivals and the tests feed it a cached sample.
//
// TfL does not publish train positions, only predictions: for each train (vehicleId) the
// stations ahead of it and the seconds until it reaches each (timeToStation). We take a
// train's predictions in time order, find the direction and the place on the 37-node path
// where that sequence of stations fits best, then walk back from the next station by the
// scheduled run time of each link to estimate where it is now. Positions between stations
// are therefore estimates, not observations.

import { trackPoint, laneOf } from './structure.js';

export const ARRIVALS_URL = 'https://api.tfl.gov.uk/Line/circle/Arrivals';
const MAX_AHEAD = 20 * 60; // ignore trains whose next stop is more than 20 min away (sidings, depots)

function dirPaths(ds) {
  const out = ds.path.map((si) => ds.stations[si].id);
  return { out, in: out.slice().reverse() };
}

// seconds of the link between directional path nodes j-1 -> j
function linkSec(ds, dir, j) {
  const N = ds.path.length;
  const k = dir === 'out' ? j - 1 : N - 1 - j; // outbound link index
  return Math.max(30, (ds.link[k] ?? 2) * 60);
}

export function placeArrivals(preds, ds, world, nowMs = null) {
  if (!Array.isArray(preds)) return [];
  const N = ds.path.length;
  const paths = dirPaths(ds);
  const byVeh = new Map();
  for (const p of preds) {
    if (p.lineId && p.lineId !== 'circle') continue;
    if (!p.naptanId || typeof p.timeToStation !== 'number') continue;
    const key = p.vehicleId && p.vehicleId !== '000' ? p.vehicleId : `${p.destinationNaptanId}:${p.expectedArrival}`;
    if (!byVeh.has(key)) byVeh.set(key, []);
    byVeh.get(key).push(p);
  }
  const trains = [];
  for (const [veh, list] of byVeh) {
    const age = (q) => (nowMs != null && q.timestamp ? Math.max(0, (nowMs - Date.parse(q.timestamp)) / 1000) : 0);
    const seq = list.map((q) => ({ id: q.naptanId, tts: q.timeToStation - age(q), dir: q.direction })).sort((a, b) => a.tts - b.tts);
    // drop duplicate stations, keep the earliest
    const seen = new Set();
    const s = seq.filter((q) => (seen.has(q.id) ? false : (seen.add(q.id), true)));
    if (!s.length || s[0].tts > MAX_AHEAD) continue;
    let best = null;
    for (const dir of ['out', 'in']) {
      const P = paths[dir];
      for (let k = 0; k < N; k++) {
        if (P[k] !== s[0].id) continue;
        let score = 0, m = k;
        for (let i = 1; i < s.length; i++) {
          let q = -1;
          for (let j = m + 1; j < Math.min(N, m + 6); j++) if (P[j] === s[i].id) { q = j; break; }
          if (q < 0) break;
          score++;
          m = q;
        }
        const named = s[0].dir === (dir === 'out' ? 'outbound' : 'inbound') ? 0.5 : 0;
        const sc = score + named + (k > 0 ? 0.25 : 0); // prefer a place with a link behind it
        if (!best || sc > best.sc) best = { dir, k, sc };
      }
    }
    if (!best) continue;
    // walk back from the next node by scheduled link times
    let j = best.k, rem = Math.max(0, s[0].tts);
    while (j > 0 && rem > linkSec(ds, best.dir, j)) { rem -= linkSec(ds, best.dir, j); j--; }
    let a, b, f;
    if (j === 0 || s[0].tts <= 0) { a = b = j; f = 0; }
    else { a = j - 1; b = j; f = 1 - rem / linkSec(ds, best.dir, j); }
    const toOut = (x) => (best.dir === 'out' ? x : N - 1 - x);
    const A = toOut(a), B = toOut(b);
    const lane = laneOf(best.dir);
    const head = trackPoint(world, A, B, f, lane);
    const trail = [];
    for (let i = 6; i >= 0; i--) {
      const ff = f - (i / 6) * 0.5;
      if (a === b) trail.push(head);
      else if (ff >= 0) trail.push(trackPoint(world, A, B, ff, lane));
    }
    trains.push({ id: veh, dir: best.dir, sig: false, head, trail, at: a === b ? A : -1, a: A, b: B, f, next: s[0].id, tts: s[0].tts });
  }
  return trains;
}
