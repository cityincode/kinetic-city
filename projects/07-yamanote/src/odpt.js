// odpt.js: read ODPT train positions (odpt:Train) for the JR East Yamanote line into the
// positions the scene draws. Pure functions, no I/O, no key handling: the live page owns the
// visitor's key (localStorage only) and passes it to trainUrl() at request time.
//
// An odpt:Train object (ODPT API v4) carries, among others:
//   odpt:trainNumber, odpt:railDirection, odpt:fromStation, odpt:toStation (null while the
//   train stands at fromStation), odpt:delay (s), dc:date (when the record was produced).

import { STATIONS } from './data.js';

export const ENDPOINTS = {
  standard: 'https://api.odpt.org/api/v4',
  challenge: 'https://api-challenge.odpt.org/api/v4',
};
export const RAILWAY = 'odpt.Railway:JR-East.Yamanote';

// The request URL. ODPT takes the consumer key as a query parameter (acl:consumerKey); it is
// a plain GET with no custom headers, so the browser sends it without a CORS preflight.
export function trainUrl(endpoint, key) {
  return `${endpoint.replace(/\/$/, '')}/odpt:Train?odpt:railway=${RAILWAY}&acl:consumerKey=${encodeURIComponent(key)}`;
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z]/g, '');
const BY_NAME = new Map(STATIONS.map((s, i) => [norm(s.en), i]));
// odpt.Station:JR-East.Yamanote.NishiNippori -> 7 ; -1 if unknown (another line's station)
export const stationIndex = (id) => (id ? BY_NAME.get(norm(String(id).split('.').pop())) ?? -1 : -1);

// Direction from the two stations when they are adjacent (inner loop = station numbers
// increase, JY30 -> JY01 wraps), else from odpt:railDirection.
export function direction(a, b, railDirection, n = STATIONS.length) {
  if (a >= 0 && b >= 0 && a !== b) {
    if ((a + 1) % n === b) return 'inner';
    if ((b + 1) % n === a) return 'outer';
  }
  return /outer/i.test(railDirection || '') ? 'outer' : 'inner';
}

// odpt:Train records -> [{ id, dir, a, b, f, dwell, delay }]. `link` is the dataset's median
// link times (minutes) per direction; `seen` is a Map the caller keeps between polls so a train
// keeps the time it was first seen on its current link; `now` is ms since epoch.
export function parseTrains(records, { link, now = Date.now(), seen = new Map() } = {}) {
  const out = [];
  for (const r of Array.isArray(records) ? records : []) {
    if (r['odpt:railway'] && r['odpt:railway'] !== RAILWAY) continue;
    const a = stationIndex(r['odpt:fromStation']);
    if (a < 0) continue;
    let b = stationIndex(r['odpt:toStation']);
    if (b < 0) b = a;
    const dir = direction(a, b, r['odpt:railDirection']);
    const id = String(r['odpt:trainNumber'] || r['owl:sameAs'] || r['@id'] || `${a}-${b}-${out.length}`);
    const state = `${a}>${b}`;
    const stamp = Date.parse(r['dc:date']) || now;
    const prev = seen.get(id);
    const since = prev && prev.state === state ? prev.since : Math.min(stamp, now);
    seen.set(id, { state, since });
    let f = 0;
    if (a !== b) {
      const mins = (dir === 'inner' ? link?.inner?.[a] : link?.outer?.[a]) ?? 2;
      f = Math.max(0, Math.min(0.95, (now - since) / (mins * 60000)));
    }
    out.push({ id, dir, a, b, f, dwell: a === b, delay: +r['odpt:delay'] || 0 });
  }
  return out;
}

// Modelled positions from a prepared (modelled) dataset at a minute: the same shape as
// parseTrains, so the page draws both modes the same way.
export function modelPositions(runs, ids, minute, positionAt) {
  const out = [];
  for (const i of ids) {
    const p = positionAt(runs[i], minute);
    if (p) out.push({ id: runs[i].no, dir: runs[i].dir, a: p.a, b: p.b, f: p.f, dwell: !!p.dwell });
  }
  return out;
}
