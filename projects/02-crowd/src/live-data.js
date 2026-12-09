// Live data for the web version: fetch the rolling 24 h window that the GitHub Action
// (shared/live/collect.mjs) publishes to the `live-data` branch, and resolve, per detector,
// which real number to show right now and where it came from. Nothing here invents a value:
// every number is a live reading, an older live reading (labelled with its time), or the
// archived day in data/hk-traffic.json (labelled ARCHIVE).
import archive from '../data/hk-traffic.json';

const BASE = 'https://raw.githubusercontent.com/cityincode/kinetic-city/live-data/';
export const URLS = { traffic: BASE + 'hk-traffic.json', now: BASE + 'now.json', weather: BASE + 'hk-weather.json' };
export const REFRESH_MS = 10 * 60 * 1000;
export const IDS = archive.detectors.map((d) => d.id);
const STALE_MIN = 24 * 60;          // a reading older than this is not "live" any more

// ---- time: YYYYMMDDHHMM stamps are Hong Kong time (UTC+8, no DST) ----
export const HKT_OFFSET = 8 * 3600 * 1000;
export const stampToMs = (t) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)) - HKT_OFFSET;
export const stampHour = (t) => +t.slice(8, 10) + +t.slice(10, 12) / 60;
export const hktParts = (ms) => { const d = new Date(ms + HKT_OFFSET); return { h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), d }; };
export const hktHour = (ms) => { const p = hktParts(ms); return p.h + p.m / 60 + p.s / 3600; };
export const fmtHM = (t) => `${t.slice(8, 10)}:${t.slice(10, 12)}`;

// archived day, by hour (Tue 17 Nov 2026): the fallback and the faint reference curve
export const ARCHIVE = { date: archive.date, weekday: archive.weekday, vph: archive.detectors.map((d) => d.vehPerHour) };
export const ARCHIVE_MAX = Math.max(...ARCHIVE.vph.flat());
// cyclic Catmull-Rom through the archived hourly values (same as src/footfall.js)
export function archiveAt(hour, zi) {
  const rows = ARCHIVE.vph[zi], h0 = Math.floor(hour), t = hour - h0;
  const p = (k) => rows[((h0 + k) % 24 + 24) % 24];
  const p0 = p(-1), p1 = p(0), p2 = p(1), p3 = p(2), t2 = t * t, t3 = t2 * t;
  return Math.max(0, 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3));
}

async function getJSON(url) {
  // raw.githubusercontent caches ~5 min; the query string only stops the *browser* cache from adding more
  const res = await fetch(`${url}?t=${Math.floor(Date.now() / 60000)}`, { cache: 'no-store' });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return res.json();
}

// Fetch everything; each feed may fail on its own. Returns a plain snapshot object.
export async function fetchLive() {
  const [traffic, now, weather] = await Promise.allSettled([getJSON(URLS.traffic), getJSON(URLS.now), getJSON(URLS.weather)]);
  const errors = [traffic, now, weather].filter((r) => r.status === 'rejected').map((r) => String(r.reason?.message || r.reason));
  const tr = traffic.status === 'fulfilled' ? traffic.value : null;
  const nw = now.status === 'fulfilled' ? now.value : null;
  const wx = weather.status === 'fulfilled' ? weather.value : null;
  // readings: the 10-min series; now.json's latest reading is merged in case it is newer
  const map = new Map();
  for (const r of tr?.readings || []) if (r?.t && r.vph) map.set(r.t, r);
  if (nw?.traffic?.t && nw.traffic.vph && !map.has(nw.traffic.t)) map.set(nw.traffic.t, nw.traffic);
  const readings = [...map.values()].sort((a, b) => (a.t < b.t ? -1 : 1));
  // rain in the last hourly bulletin for the district this chapter is in (only if recent)
  let rain = null;
  const b = wx?.rainBulletins?.at?.(-1);
  if (b && Date.now() - stampToMs(b.issued) < 90 * 60000) {
    const v = b.rain?.['Central & Western District'];
    if (v != null) rain = { mm: v, issued: b.issued };
  }
  return {
    fetchedAt: Date.now(),
    errors,
    readings,
    hourly: tr?.detectors ? IDS.map((id) => tr.detectors.find((d) => d.id === id)?.vehPerHour || Array(24).fill(null)) : null,
    warnings: (nw?.warnings || []).filter((w) => w && w.name),
    lightning: nw?.lightning || [],
    temperature: nw?.temperatureHKO ?? null,
    humidity: nw?.humidity ?? null,
    signal: nw?.signal ?? null,
    credit: nw?.credit || null,
    rain,
  };
}

// What to show per detector at wall-clock time `ms` (or, in replay, at reading index `upto`).
// src: 'live' (in the latest reading), 'last' (latest reading had no value, an older live one is
// used and its time is shown), 'archive' (no live value in the window at all).
export function resolve(snap, ms, upto = null) {
  const rs = snap?.readings || [];
  const end = upto == null ? rs.length - 1 : Math.min(upto, rs.length - 1);
  const latest = end >= 0 ? rs[end] : null;
  const fresh = latest && ms - stampToMs(latest.t) < STALE_MIN * 60000;
  const hour = hktHour(ms);
  const out = IDS.map((id, zi) => {
    if (fresh) {
      for (let k = end; k >= 0; k--) {
        const v = rs[k].vph[id];
        if (v == null) continue;
        if (ms - stampToMs(rs[k].t) >= STALE_MIN * 60000) break;
        return { vph: v, src: k === end ? 'live' : 'last', t: rs[k].t };
      }
    }
    return { vph: archiveAt(hour, zi), src: 'archive', t: null };
  });
  return { latest: fresh ? latest : null, values: out, archiveOnly: out.every((v) => v.src === 'archive') };
}
