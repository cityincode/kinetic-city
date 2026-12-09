// schedule.js - where every train is at minute t. Pure functions, no I/O, no clocks.
//
// A run is { no, dir: 'out'|'in', stops: [[stationIndex, arr, dep], ...] } with times in minutes
// after 00:00 of the service day (00:30 after midnight = 24 * 60 + 30). Seoul Metro's file gives
// both arrival and departure at every stop to the half minute, so dwell times are real; only the
// motion between two stations (an ease in and out) is modelled.

// Position of a run at minute t, or null when it is not on the line.
//   { a, b, f, k }                 moving from station a to station b, f in [0,1)
//   { a, b: a, f: 0, dwell: true } standing at station a
export function positionAt(run, t) {
  const S = run.stops;
  if (t < S[0][1] || t > S[S.length - 1][2]) return null;
  for (let k = 0; k < S.length; k++) {
    if (t >= S[k][1] && t <= S[k][2]) return { a: S[k][0], b: S[k][0], f: 0, dwell: true, k };
    if (k < S.length - 1 && t > S[k][2] && t < S[k + 1][1]) {
      return { a: S[k][0], b: S[k + 1][0], f: (t - S[k][2]) / Math.max(1e-6, S[k + 1][1] - S[k][2]), k };
    }
  }
  return null;
}

// A gentle accelerate / brake profile along a link
export const ease = (f) => {
  const s = f * f * (3 - 2 * f);
  return s * 0.75 + f * 0.25;
};

// Runs on the line in [t0, t1] (indices), from an index sorted by start time.
export function makeIndex(runs) {
  const spans = runs.map((r, i) => ({ i, t0: r.stops[0][1], t1: r.stops[r.stops.length - 1][2] }));
  const maxLen = Math.max(0, ...spans.map((s) => s.t1 - s.t0));
  spans.sort((a, b) => a.t0 - b.t0);
  return {
    active(t0, t1 = t0) {
      const out = [];
      let lo = 0, hi = spans.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (spans[m].t0 < t0 - maxLen) lo = m + 1; else hi = m; }
      for (let k = lo; k < spans.length && spans[k].t0 <= t1; k++) if (spans[k].t1 >= t0) out.push(spans[k].i);
      return out;
    },
  };
}

// Trains standing at (or within `win` minutes of) each station at minute t: count per station.
export function stationActivity(runs, ids, t, nStations, win = 0.4) {
  const act = new Array(nStations).fill(0);
  for (const i of ids) for (const [s, arr, dep] of runs[i].stops) if (t >= arr - win && t <= dep + win) act[s]++;
  return act;
}

// Every departure in the day, for the sound layer: [minute, stationIndex, dir, runIndex]
// (a run's last stop has no departure). Sorted by time.
export function departures(runs) {
  const out = [];
  runs.forEach((r, ri) => r.stops.forEach(([s, , dep], k) => { if (k < r.stops.length - 1) out.push([dep, s, r.dir, ri]); }));
  return out.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
}
