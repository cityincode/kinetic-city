// schedule.js - the MODELLED weekday train service on the closed Circle Line. Pure functions.
//
// No per-train timetable for the Circle Line is published openly (LTA DataMall has none, and
// its key-only feeds are arrival estimates, not a timetable). What is published:
//   - first and last train per station and direction (SGTrains, from LTA and SMRT)   real
//   - run times between stations, read off the last-train rows (one train each)      real, whole minutes
//   - headways from 12 July 2026: loop about 2 min at peak, Dhoby Ghaut spur about
//     4 min, off-peak about 5 to 6 min (LTA)                                          real, approximate
// From these the service is MODELLED: trains are spaced by the headway curve, run the real
// run times with a 25 s dwell, and are only shown at a station between its real first and last
// train. Peak windows, shoulders and the late-evening headway are assumptions.

export const DWELL = 25 / 60; // minutes standing at each station before departure (assumed)

// headway in minutes at time t (minutes after 00:00), for 'loop' or 'spur'
export function headway(t, S, kind = 'loop') {
  const peakH = kind === 'loop' ? S.loopPeak : S.spurPeak;
  let h = S.offPeak;
  for (const [a, b] of S.peaks) {
    // linear ramp of S.ramp minutes into and out of each peak window
    const w = Math.min(Math.max((t - (a - S.ramp)) / S.ramp, 0), 1) * Math.min(Math.max(((b + S.ramp) - t) / S.ramp, 0), 1);
    h = Math.min(h, S.offPeak + (peakH - S.offPeak) * w);
  }
  if (t < 6 * 60 + 30) h = Math.max(h, S.early - (S.early - S.offPeak) * Math.max(0, (t - 5.5 * 60) / 60));
  if (t > 22 * 60 + 30) h = Math.max(h, S.late);
  return h;
}
export const isPeak = (t, S) => S.peaks.some(([a, b]) => t >= a && t <= b);

// ---------------------------------------------------------------- routes
// A route is a list of station codes and the run time of each link (minutes, moving only).
// Times: arrive at stop j at dep(j-1)+run, depart at arrive+DWELL.
export function routeTimes(route, t0) {
  const times = []; // [code, arr, dep]
  let t = t0;
  for (let j = 0; j < route.codes.length; j++) {
    const arr = j === 0 ? t : t + route.run[j - 1];
    const dep = arr + DWELL;
    times.push([route.codes[j], arr, dep]);
    t = dep;
  }
  return times;
}

// one full lap of the loop starting (departing) at loop[ref], direction 'acw' or 'cw'
export function lapRoute(ds, dir, refCode = 'CC29') {
  const n = ds.loop.length;
  const ref = ds.loop.indexOf(refCode);
  const codes = [], run = [];
  for (let j = 0; j <= n; j++) {
    const i = dir === 'acw' ? (ref + j) % n : (ref - j + n * 2) % n;
    codes.push(ds.loop[i]);
    if (j < n) {
      // ACW link i -> i+1 ; CW link i -> i-1 is ACW link i-1 reversed
      const L = dir === 'acw' ? ds.link[i] : ds.link[(i - 1 + n) % n];
      run.push(Math.max(1, (dir === 'acw' ? L.acw : L.cw) ?? L.min) - DWELL);
    }
  }
  return { codes, run, dir, kind: 'loop' };
}

// spur services: Dhoby Ghaut <-> Prince Edward Road (peak, via Promenade, Bayfront, Marina Bay),
// Dhoby Ghaut <-> Stadium (off-peak). Both appear in the published first/last train rows.
export function spurRoute(ds, to, back = false) {
  const byPair = (a, b) => {
    const s = ds.spurLinks.find((l) => (l.from === a && l.to === b) || (l.from === b && l.to === a));
    if (s) return s.min;
    const n = ds.loop.length, ia = ds.loop.indexOf(a), ib = ds.loop.indexOf(b);
    if ((ia + 1) % n === ib) return ds.link[ia].acw ?? ds.link[ia].min;
    if ((ib + 1) % n === ia) return ds.link[ib].cw ?? ds.link[ib].min;
    throw new Error(`no link ${a}-${b}`);
  };
  let codes = to === 'CC32' ? ['CC1', 'CC2', 'CC3', 'CC4', 'CC34', 'CC33', 'CC32'] : ['CC1', 'CC2', 'CC3', 'CC4', 'CC5', 'CC6'];
  if (back) codes = [...codes].reverse();
  const run = codes.slice(1).map((c, j) => Math.max(1, byPair(codes[j], c)) - DWELL);
  return { codes, run, dir: back ? 'in' : 'out', kind: 'spur', to: codes[codes.length - 1] };
}

// ---------------------------------------------------------------- the modelled day
// Returns runs: { id, kind, dir, codes, times:[[code,arr,dep]...], hero }
export function buildService(ds) {
  const S = ds.service;
  const st = Object.fromEntries(ds.stations.map((s) => [s.code, s]));
  const runs = [];
  let id = 0;
  // visibility: a run is shown at a stop only between that stop's real first and last train
  const shown = (code, dir, t) => {
    const s = st[code];
    const f = s.first[dir], l = s.last[dir];
    return f != null && l != null && t >= f - 0.01 && t <= l + 0.01;
  };
  for (const dir of ['acw', 'cw']) {
    const route = lapRoute(ds, dir);
    const lap = route.run.reduce((a, b) => a + b, 0) + DWELL * route.run.length;
    // passes at the reference station, spaced by the headway curve, covering the whole day
    let t = ds.summary.firstMin - lap;
    while (t <= ds.summary.lastMin + 1) {
      const times = routeTimes(route, t);
      // keep only the stops this train serves inside the real first/last window
      const keep = times.map(([c, , dep]) => shown(c, dir, dep));
      // a run is the longest stretch of consecutive kept stops (trains enter and leave service)
      let best = [0, -1], cur = null;
      keep.forEach((k, j) => {
        if (k) { cur = cur ?? j; if (j - cur > best[1] - best[0]) best = [cur, j]; }
        else cur = null;
      });
      if (best[1] > best[0]) {
        runs.push({ id: id++, kind: 'loop', dir, lap, times: times.slice(best[0], best[1] + 1) });
      }
      t += headway(Math.max(t, ds.summary.firstMin), S, 'loop');
    }
  }
  // spur
  for (const back of [false, true]) {
    const first = back ? st.CC4.first.cw : st.CC1.first.acw;
    const last = back ? st.CC4.last.cw : st.CC1.last.acw;
    let t = first;
    while (t <= last) {
      const peak = isPeak(t, S);
      const r = spurRoute(ds, peak ? 'CC32' : 'CC6', back);
      // the inbound run is timed so it reaches Promenade at t
      const t0 = back ? t - r.run.slice(0, r.codes.indexOf('CC4')).reduce((a, b) => a + b + DWELL, 0) : t;
      runs.push({ id: id++, kind: 'spur', dir: r.dir, to: r.to, times: routeTimes(r, t0) });
      t += headway(t, S, 'spur');
    }
  }
  // the hero: the first anticlockwise run of the day that passes Keppel (CC30), the first
  // stretch of the new Stage 6, followed lap after lap all day (same physical train set:
  // each lap continues from the run that starts nearest where the last one ended)
  const acw = runs.filter((r) => r.kind === 'loop' && r.dir === 'acw').sort((a, b) => a.times[0][1] - b.times[0][1]);
  const firstK = acw.find((r) => r.times.some(([c]) => c === 'CC30'));
  if (firstK) {
    let cur = firstK;
    const seen = new Set();
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur.hero = true;
      const end = cur.times[cur.times.length - 1];
      cur = acw.find((r) => !seen.has(r.id) && r.times[0][0] === end[0] && Math.abs(r.times[0][1] - end[2]) < 3);
    }
  }
  return runs;
}

// where a run is at time t: { code } standing, or { a, b, f } between stops, or null
export function positionAt(run, t) {
  const T = run.times;
  if (t < T[0][1] || t > T[T.length - 1][2]) return null;
  for (let j = 0; j < T.length; j++) {
    const [c, arr, dep] = T[j];
    if (t >= arr && t <= dep) return { code: c, j };
    if (j + 1 < T.length && t > dep && t < T[j + 1][1]) {
      return { a: c, b: T[j + 1][0], j, f: (t - dep) / (T[j + 1][1] - dep) };
    }
  }
  return null;
}

// all departures in the day: [time, code, run] sorted (for the sound layer)
export function departures(runs) {
  const out = [];
  for (const r of runs) for (let j = 0; j < r.times.length - 1; j++) out.push([r.times[j][2], r.times[j][0], r.id, !!r.hero]);
  return out.sort((a, b) => a[0] - b[0]);
}

// trains on the line every `step` minutes (the day strip)
export function profile(runs, t0, t1, step = 5) {
  const out = [];
  for (let t = t0; t <= t1; t += step) out.push([t, runs.filter((r) => positionAt(r, t)).length]);
  return out;
}
