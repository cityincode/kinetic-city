// schedule.js - where every train is at minute t. Pure functions, no I/O, no clocks.
//
// A run is { dir: 'out'|'in', stops: [[node, arr, dep], ...] } with nodes on the 37-node
// tea-cup path (outbound order) and times in minutes after 00:00 of the service day.
// TfL boards give whole minutes. Where a stop has only one time we assume a 20 s dwell
// before the departure; where the board departure is later than the predicted arrival
// (the Edgware Road layovers) the train stands for the whole difference.

export const DWELL = 1 / 3; // minutes

// { a, b, f } moving from node a to node b (f in [0,1)), or { a, b: a, f: 0, dwell: true }.
export function positionAt(run, t) {
  const S = run.stops;
  if (t < S[0][2] - DWELL || t > S[S.length - 1][1]) return null;
  if (t <= S[0][2]) return { a: S[0][0], b: S[0][0], f: 0, dwell: true, k: 0 };
  for (let k = 0; k < S.length - 1; k++) {
    const dep = S[k][2], nextArr = S[k + 1][1], nextDep = S[k + 1][2];
    const arr = nextArr < nextDep ? nextArr : Math.max(dep + (nextDep - dep) * 0.5, nextDep - DWELL);
    if (t >= dep && t < arr) return { a: S[k][0], b: S[k + 1][0], f: (t - dep) / Math.max(1e-6, arr - dep), k };
    if (t >= arr && t <= nextDep) return { a: S[k + 1][0], b: S[k + 1][0], f: 0, dwell: true, k: k + 1 };
  }
  const L = S[S.length - 1][0];
  return { a: L, b: L, f: 0, dwell: true, k: S.length - 1 };
}

// Runs on the line between t0 and t1 (indices), from an index sorted by start time.
export function makeIndex(runs) {
  const spans = runs.map((r, i) => ({ i, t0: r.stops[0][2] - DWELL, t1: r.stops[r.stops.length - 1][1] }));
  const maxLen = Math.max(...spans.map((s) => s.t1 - s.t0));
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

// Chain runs into train workings: a run that ends at node e is followed by the earliest
// unclaimed run that starts at e within 0.5..25 min. TfL's timetable does not publish
// train set numbers, so this pairing is inferred (it is how the "signature" set is followed).
export function chainRuns(runs) {
  const next = new Array(runs.length).fill(-1);
  const claimed = new Set();
  const order = runs.map((r, i) => i).sort((a, b) => runs[a].stops.at(-1)[1] - runs[b].stops.at(-1)[1]);
  for (const i of order) {
    const end = runs[i].stops.at(-1);
    let best = -1, bt = Infinity;
    for (let j = 0; j < runs.length; j++) {
      if (j === i || claimed.has(j)) continue;
      const s = runs[j].stops[0];
      if (s[0] !== end[0]) continue;
      const gap = s[2] - end[1];
      if (gap >= 0.5 && gap <= 25 && s[2] < bt) { bt = s[2]; best = j; }
    }
    if (best >= 0) { next[i] = best; claimed.add(best); }
  }
  return { next, claimed };
}

// The signature set: the working that starts with the first full tea cup out of Hammersmith.
export function signatureSet(runs, N) {
  const { next, claimed } = chainRuns(runs);
  const starts = runs.map((r, i) => i).filter((i) => !claimed.has(i) && runs[i].dir === 'out' && runs[i].stops[0][0] === 0 && runs[i].stops.length === N);
  starts.sort((a, b) => runs[a].stops[0][2] - runs[b].stops[0][2]);
  const set = [];
  for (let i = starts[0] ?? -1; i >= 0; i = next[i]) set.push(i);
  return set;
}
