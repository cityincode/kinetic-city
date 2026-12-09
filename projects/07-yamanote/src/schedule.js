// schedule.js - where every train is at minute t, and an honest fallback model.
// Pure functions, no I/O, no clocks.
//
// A run is { no, dir: 'inner'|'outer', stops: [[stationIndex, arr, dep], ...] } with times in
// minutes after 00:00 of the service day (01:10 after midnight = 25 * 60 + 10).
// JR East's station boards and train pages give whole minutes and, at ordinary stops, only the
// departure; we assume a 20 s dwell, so a train is "in the station" for the last 20 s before
// each published departure and moves between stations the rest of the time.

export const DWELL = 1 / 3; // minutes

// Position of a run at minute t, or null when it is not on the line.
//   { a, b, f }   moving from station a to station b, f in [0,1)
//   { a, b: a, f: 0, dwell: true }   standing at station a
export function positionAt(run, t) {
  const S = run.stops;
  if (t < S[0][2] - DWELL || t > S[S.length - 1][1]) return null;
  if (t <= S[0][2]) return { a: S[0][0], b: S[0][0], f: 0, dwell: true, k: 0 };
  for (let k = 0; k < S.length - 1; k++) {
    const dep = S[k][2], nextDep = S[k + 1][2], nextArr = S[k + 1][1];
    // arrival at k+1: published arrival if it differs from departure, else departure minus dwell
    const arr = nextArr < nextDep ? nextArr : Math.max(dep + (nextDep - dep) * 0.5, nextDep - DWELL);
    if (t >= dep && t < arr) return { a: S[k][0], b: S[k + 1][0], f: (t - dep) / Math.max(1e-6, arr - dep), k };
    if (t >= arr && t <= nextDep) return { a: S[k + 1][0], b: S[k + 1][0], f: 0, dwell: true, k: k + 1 };
  }
  return { a: S[S.length - 1][0], b: S[S.length - 1][0], f: 0, dwell: true, k: S.length - 1 };
}

// Runs on the line at minute t (indices), using a precomputed index sorted by start time.
export function makeIndex(runs) {
  const spans = runs.map((r, i) => ({ i, t0: r.stops[0][2] - DWELL, t1: r.stops[r.stops.length - 1][1] }));
  const maxLen = Math.max(...spans.map((s) => s.t1 - s.t0));
  spans.sort((a, b) => a.t0 - b.t0);
  return {
    active(t0, t1 = t0) {
      const out = [];
      // binary search for the first span that could still be running at t0
      let lo = 0, hi = spans.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (spans[m].t0 < t0 - maxLen) lo = m + 1; else hi = m; }
      for (let k = lo; k < spans.length && spans[k].t0 <= t1; k++) if (spans[k].t1 >= t0) out.push(spans[k].i);
      return out;
    },
  };
}

// Trains standing at (or within `win` minutes of) each station at minute t: count per station.
export function stationActivity(runs, ids, t, nStations, win = 0.75) {
  const act = new Array(nStations).fill(0);
  for (const i of ids) {
    for (const [s, arr, dep] of runs[i].stops) {
      if (t >= Math.min(arr, dep - DWELL) - win && t <= dep + win) act[s]++;
    }
  }
  return act;
}

// ------------------------------------------------------------------ fallback model
// Only used when the real timetable cannot be fetched (scripts/fetch-data.mjs --model).
// It is a model, labelled as such on screen: departures from Osaki in each direction at a
// headway that follows a published-style weekday pattern (about 2.5 to 3 min in the morning
// peak, 4 to 5 min in the day, 3 to 4 min in the evening, longer late), every train making
// one full lap at constant link times. Link times are given (minutes, station i -> next).
export const MODEL_HEADWAYS = [
  // [from, to, headway] in minutes after 00:00
  [4 * 60 + 25, 6 * 60, 8],
  [6 * 60, 7 * 60, 4],
  [7 * 60, 9 * 60 + 30, 2.75],
  [9 * 60 + 30, 16 * 60 + 30, 4.5],
  [16 * 60 + 30, 20 * 60, 3.5],
  [20 * 60, 23 * 60, 5],
  [23 * 60, 24 * 60 + 35, 8],
];

export function modelRuns({ link, start = 23, headways = MODEL_HEADWAYS, n = link.inner.length }) {
  const runs = [];
  for (const dir of ['inner', 'outer']) {
    const step = dir === 'inner' ? 1 : -1;
    let k = 0;
    for (const [t0, t1, h] of headways) {
      for (let t = t0; t < t1; t += h) {
        const stops = [];
        let s = start, tt = Math.round(t * 2) / 2;
        for (let j = 0; j <= n; j++) {
          stops.push([s, tt, tt]);
          const from = s;
          s = (s + step + n) % n;
          // link time from `from` towards `s` in this direction
          const lt = dir === 'inner' ? link.inner[from] : link.outer[from];
          tt += lt ?? 2;
        }
        runs.push({ no: `M${dir === 'inner' ? 'I' : 'O'}${String(++k).padStart(3, '0')}`, dir, stops, model: true });
      }
    }
  }
  return runs.sort((a, b) => a.stops[0][2] - b.stops[0][2]);
}
