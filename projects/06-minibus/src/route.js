// Pure transforms for CH. 06 / MINIBUS. No DOM, no fs: used by scripts/fetch-data.mjs,
// render/frame.js, live/live.js and test/route.test.js.
//
//   API responses (data.etagmb.gov.hk)  ->  stops, timetable, live bus positions
//
// Times are HKT (UTC+8). Clock times inside a service day are "minutes after 00:00 of that
// day" and may exceed 1440 for departures after midnight.

export const HKT_OFFSET_MIN = 8 * 60;

// ---------------------------------------------------------------- geometry

// shared/place.json: x = (lon - lon0) * 111320 * cos(lat0), y = (lat - lat0) * 110540
export function toLocal(lon, lat, origin) {
  const k = Math.cos((origin.lat * Math.PI) / 180);
  return { x: (lon - origin.lon) * 111320 * k, y: (lat - origin.lat) * 110540 };
}

// Bilinear height (m above Principal Datum) from the 30 m DTM grid committed by chapter 03.
// Grid rows run south -> north, z in decimetres. Returns null outside the grid.
export function sampleTerrain(terrain, x, y) {
  const { x0, y0, step, nx, ny, z_dm: z } = terrain;
  const fx = (x - x0) / step, fy = (y - y0) / step;
  if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return null;
  const i = Math.min(Math.floor(fx), nx - 2), j = Math.min(Math.floor(fy), ny - 2);
  const u = fx - i, v = fy - j;
  const at = (a, b) => z[b * nx + a];
  const h = (1 - u) * (1 - v) * at(i, j) + u * (1 - v) * at(i + 1, j) + (1 - u) * v * at(i, j + 1) + u * v * at(i + 1, j + 1);
  return h / 10;
}

// cumulative straight-line distance between consecutive stops, metres
export function cumulativeDistance(points) {
  const out = [0];
  for (let i = 1; i < points.length; i++) {
    const dx = points[i].x - points[i - 1].x, dy = points[i].y - points[i - 1].y;
    out.push(out[i - 1] + Math.hypot(dx, dy));
  }
  return out;
}

// 1-D relaxation: keep the order and the proportions of `xs`, but no two neighbours closer
// than `minGap` (the three Central stops are a few hundred metres apart; the hill is 3 km).
export function relaxGaps(xs, minGap) {
  const out = xs.slice();
  for (let iter = 0; iter < 200; iter++) {
    let moved = false;
    for (let i = 1; i < out.length; i++) {
      const gap = out[i] - out[i - 1];
      if (gap < minGap - 1e-6) { out[i] = out[i - 1] + minGap; moved = true; }
    }
    // squeeze back into the original span
    const span0 = xs.at(-1) - xs[0], span1 = out.at(-1) - out[0];
    if (span1 > span0 + 1e-6) {
      const fixed = minGap * (out.length - 1);
      if (fixed >= span0) return out.map((_, i) => xs[0] + (span0 * i) / (out.length - 1));
      // shrink only the gaps that are larger than minGap
      const extra = span1 - span0;
      const big = out.slice(1).map((x, i) => Math.max(0, x - out[i] - minGap));
      const bigSum = big.reduce((a, b) => a + b, 0);
      let acc = xs[0];
      const next = [acc];
      for (let i = 1; i < out.length; i++) { acc += minGap + big[i - 1] * (1 - extra / bigSum); next.push(acc); }
      for (let i = 0; i < out.length; i++) out[i] = next[i];
      moved = true;
    }
    if (!moved) break;
  }
  return out;
}

// ---------------------------------------------------------------- timetable

const hhmm = (s) => { const [h, m, sec] = s.split(':').map(Number); return h * 60 + m + (sec || 0) / 60; };
export const fmtClock = (min) => {
  const m = ((Math.round(min) % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// headway rows for one day type: 'weekday' = Mon-Sat (weekdays[0..5]), 'holiday' = Sun / PH.
// The API's weekdays[] runs Monday..Sunday.
export function headwaysFor(direction, dayType) {
  return (direction.headways || []).filter((h) =>
    dayType === 'holiday' ? (h.public_holiday || h.weekdays?.[6]) : h.weekdays?.slice(0, 6).some(Boolean) && !h.public_holiday);
}

// Scheduled departures implied by the headway table: from each band's start, every
// `frequency` minutes (the lower bound when a range like 5-7 is given), up to the band's end.
// An end at or before the start means "after midnight". Duplicates from overlapping bands
// (e.g. a band ending 15:55:50 and the next starting 15:55) are merged within 1 minute.
export function departuresFromHeadways(rows) {
  const out = [];
  for (const h of rows) {
    const start = hhmm(h.start_time);
    let end = hhmm(h.end_time);
    if (end <= start) end += 1440;
    const f = Number(h.frequency);
    if (!(f > 0)) continue;
    for (let t = start; t < end - 1e-6; t += f) out.push(t);
  }
  out.sort((a, b) => a - b);
  const merged = [];
  for (const t of out) if (!merged.length || t - merged.at(-1) >= 1) merged.push(t);
  return merged;
}

export function serviceSpan(rows) {
  let first = Infinity, last = -Infinity;
  for (const h of rows) {
    const s = hhmm(h.start_time);
    let e = hhmm(h.end_time);
    if (e <= s) e += 1440;
    first = Math.min(first, s); last = Math.max(last, e);
  }
  return { first, last };
}

// band in force at clock minute t (for the "EVERY n MIN" caption)
export function bandAt(rows, t) {
  for (const h of rows) {
    const s = hhmm(h.start_time);
    let e = hhmm(h.end_time);
    if (e <= s) e += 1440;
    if (t >= s && t < e) return { from: s, to: e, every: h.frequency, upper: h.frequency_upper ?? null };
  }
  return null;
}

// ---------------------------------------------------------------- ETA

// Scheduled running time from the first stop to each stop, read from one ETA snapshot:
// ETAs marked "Scheduled" (未開出) belong to minibuses that have not left the terminus yet,
// so the earliest scheduled ETA at stop k and at stop 1 are the same departure.
export function scheduledOffsets(etaByStop) {
  const sched = etaByStop.map((s) => (s?.eta || []).filter(isScheduled).map((e) => Date.parse(e.timestamp)).sort((a, b) => a - b));
  const base = sched[0]?.[0];
  if (base == null) return null;
  const out = sched.map((list) => (list.length ? (list[0] - base) / 60000 : null));
  for (let i = 1; i < out.length; i++) if (out[i] != null && out[i - 1] != null && out[i] < out[i - 1]) return null;
  return out;
}

export const isScheduled = (e) => /scheduled/i.test(e?.remarks_en || '') || /未開出/.test(e?.remarks_tc || '');

// Where are the minibuses right now? Buses only move forward, so the tracked (non-scheduled)
// ETAs at stop k are every bus on the road that has not reached k yet. The number of buses
// between stop k-1 and stop k is tracked(k) - tracked(k-1); they are the ones with the
// smallest ETAs at k. Their position along the segment is 1 - remaining / segment time,
// where segment time comes from the scheduled running times.
//
//   etaByStop[k] = { enabled, eta: [{ timestamp, remarks_en, remarks_tc }] }  (k = 0..n-1)
//   offsets[k]   = scheduled minutes from stop 0 to stop k
//   nowMs        = epoch ms (server-corrected)
// returns [{ seg: k (bus is between k-1 and k), frac 0..1, etaMin, pos: k-1+frac }]
export function busesOnRoute(etaByStop, offsets, nowMs) {
  const n = etaByStop.length;
  const tracked = etaByStop.map((s) => (s?.eta || [])
    .filter((e) => !isScheduled(e))
    .map((e) => (Date.parse(e.timestamp) - nowMs) / 60000)
    .sort((a, b) => a - b));
  const buses = [];
  for (let k = 1; k < n; k++) {
    const count = tracked[k].length - tracked[k - 1].length;
    for (let j = 0; j < count; j++) {
      const etaMin = tracked[k][j];
      const segT = offsets && offsets[k] != null && offsets[k - 1] != null ? Math.max(0.5, offsets[k] - offsets[k - 1]) : 5;
      const frac = Math.min(1, Math.max(0, 1 - Math.max(0, etaMin) / segT));
      buses.push({ seg: k, frac, etaMin, pos: k - 1 + frac });
    }
  }
  return buses.sort((a, b) => a.pos - b.pos);
}

// next arrival per stop (any kind), minutes from now; null when the feed lists none
export function nextArrivals(etaByStop, nowMs) {
  return etaByStop.map((s) => {
    if (!s || s.enabled === false) return null;
    const list = (s.eta || []).map((e) => ({ min: (Date.parse(e.timestamp) - nowMs) / 60000, scheduled: isScheduled(e) }))
      .filter((e) => e.min > -1).sort((a, b) => a.min - b.min);
    return list[0] || null;
  });
}

// ---------------------------------------------------------------- the clip's clock

// Piecewise-linear clock: a quiet hour before the first departure, the service day, a quiet
// hour after the last. Returns clock minutes for frame f.
export function clipClock(f, clip) {
  const { frames, sleepIn, sleepOut, first, last } = clip;
  if (f < sleepIn) return first - 60 + (60 * f) / sleepIn;
  if (f >= frames - sleepOut) return last + (60 * (f - (frames - sleepOut))) / sleepOut;
  return first + ((last - first) * (f - sleepIn)) / (frames - sleepIn - sleepOut);
}

// How far the character has climbed at clock minute t, in stops (0 .. nStops-1 per climb).
// One climb per `perClimb` scheduled departures, so it hurries when the timetable is busy.
// Departure count is smoothed linearly between departures so the motion is continuous.
export function climbProgress(departures, t, perClimb, nStops) {
  let i = 0;
  while (i < departures.length && departures[i] <= t) i++;
  let count = i;
  if (i > 0 && i < departures.length) count = i - 1 + (t - departures[i - 1]) / (departures[i] - departures[i - 1]);
  if (i === 0) count = 0;
  const climbs = count / perClimb;
  return { climbs, lap: Math.floor(climbs), within: (climbs % 1) * (nStops - 1), count: i };
}

// fraction of one climb (0..1) -> position in stop units, spending time on each segment in
// proportion to its scheduled running time (offsets[k] = minutes from the first stop)
export function runPos(offsets, frac) {
  const total = offsets.at(-1);
  const t = Math.min(1, Math.max(0, frac)) * total;
  let k = 1;
  while (k < offsets.length - 1 && t > offsets[k]) k++;
  const seg = offsets[k] - offsets[k - 1] || 1;
  return k - 1 + Math.min(1, Math.max(0, (t - offsets[k - 1]) / seg));
}

// stop-to-stop easing: rest a little at each stop dot, then putter to the next
export function stopEase(p) {
  const seg = Math.floor(p), fr = p - seg;
  const u = Math.min(1, Math.max(0, (fr - 0.18) / 0.72));
  return seg + u * u * u * (u * (u * 6 - 15) + 10);
}
