// The archive clip: one real weekday of the HKI 1 timetable, compressed into 14 s.
// Every frame's state is computed up front, in order, from the frame index only, so any frame
// can be rendered on its own and renders are deterministic.
import { clipClock, climbProgress, stopEase, bandAt, fmtClock, runPos } from './route.js';

export const CLIP = { fps: 30, frames: 420, sleepIn: 60, sleepOut: 60, perClimb: 32, dayType: 'weekday' };

export function buildClip(data, L, opt = {}) {
  const c = { ...CLIP, ...opt };
  const day = data.timetable[c.dayType];
  const deps = day.departures;
  const rows = day.rows.map((r) => ({ start_time: r.start + ':00', end_time: r.end + ':00', frequency: r.every, frequency_upper: r.upper }));
  const n = data.stops.length;
  const offsets = runningTimes(data);
  const clip = { frames: c.frames, sleepIn: c.sleepIn, sleepOut: c.sleepOut, first: day.first, last: day.last };
  const t0 = day.first - 60, t1 = day.last + 60;
  const lastDep = deps.at(-1);
  const hours = [];
  for (let h = Math.ceil(t0 / 180) * 180; h <= t1; h += 180) hours.push([(h - t0) / (t1 - t0), fmtClock(h).slice(0, 2)]);

  const raw = [];
  let lf = 0;
  for (let f = 0; f < c.frames; f++) {
    const t = clipClock(f, clip);
    const sleeping = t < deps[0] || t >= lastDep;
    const pr = climbProgress(deps, t, c.perClimb, n);
    const within = runPos(offsets, pr.climbs % 1);
    const pos = sleeping ? 0 : stopEase(within);
    const resting = !sleeping && within % 1 < 0.18;
    // the Lottie's drive loop runs while moving, slows at stops; the sleep loop is 60..119
    lf += sleeping ? 1 : resting ? 0.4 : 1;
    const lottieFrame = sleeping ? 60 + (f % 60) : lf % 60;
    const next = deps.find((d) => d > t);
    const band = bandAt(rows, t);
    let headline;
    if (t < deps[0]) headline = ['ROUTE 1 IS ASLEEP', `FIRST MINIBUS ${fmtClock(deps[0])}`];
    else if (sleeping) headline = ['ROUTE 1 IS ASLEEP', `LAST MINIBUS LEFT ${fmtClock(lastDep)} · BACK ${fmtClock(deps[0])}`];
    else headline = [`NEXT FROM CENTRAL ${fmtClock(next)}`, `IN ${Math.max(1, Math.ceil(next - t))} MIN${band ? ` · EVERY ${band.every}${band.upper ? `-${band.upper}` : ''} MIN` : ''}`];
    raw.push({
      f, t, sleeping, lap: pr.lap, pos, lottieFrame,
      clockText: fmtClock(t),
      passed: sleeping ? null : Math.floor(pos + 1e-6),
      hotStop: resting && Math.floor(pos + 1e-6) > 0 ? Math.floor(pos + 1e-6) : null,
      headline,
      strip: {
        ticks: deps.filter((d) => d <= t).map((d) => (d - t0) / (t1 - t0)),
        now: (t - t0) / (t1 - t0),
        hours,
        label: `${c.dayType === 'weekday' ? 'WEEKDAY (MON-SAT)' : 'SUNDAY / HOLIDAY'} TIMETABLE · A TICK PER DEPARTURE FROM CENTRAL`,
        right: `${deps.filter((d) => d <= t).length} / ${deps.length}`,
      },
      zzzPhase: (f / 54) % 1,
    });
  }
  // fade out at the summit before each wrap, fade back in at Central after it
  const FADE = 6;
  for (let f = 0; f < raw.length; f++) {
    let o = 1;
    for (let k = 1; k <= FADE; k++) {
      if (raw[f + k] && raw[f + k].lap !== raw[f].lap && !raw[f].sleeping) o = Math.min(o, (k - 0.5) / FADE);
      if (raw[f - k] && raw[f - k].lap !== raw[f].lap) o = Math.min(o, (k - 0.5) / FADE);
    }
    raw[f].opacity = +o.toFixed(3);
  }
  const exag = L.exaggeration;
  const fixed = {
    credit: data.source.credit,
    note: L.byTime ? 'DIAGRAM · ACROSS: SCHEDULED MINUTES FROM CENTRAL · UP: GROUND HEIGHT AT EACH STOP (LANDSD DTM)' : `DIAGRAM · ACROSS: STRAIGHT-LINE DISTANCE · UP: GROUND HEIGHT (LANDSD DTM) ×${exag}`,
    titleSub: `CENTRAL (HONG KONG STATION) → THE PEAK · ${data.stops.length} STOPS · ${Math.round(data.stops.at(-1).z)} M UP`,
  };
  return { frames: raw, fixed, config: c };
}

// scheduled running time per stop, or straight-line distance when the snapshot had none
export function runningTimes(data) {
  const o = data.scheduledMinutesFromFirstStop;
  if (o && o.every((x) => x != null)) return o;
  return data.stops.map((s) => s.dist);
}

// frame state -> sceneSVG state
export function sceneState(fr, fixed, L, heroPlacementFn) {
  const hero = heroPlacementFn(L, fr.pos);
  return {
    ...fixed,
    clockText: fr.clockText,
    sleeping: fr.sleeping,
    hero,
    zzzPhase: fr.zzzPhase,
    passed: fr.passed,
    stopState: L.xs.map((_, i) => ({ hot: fr.hotStop === i })),
    headline: fr.headline,
    strip: fr.strip,
  };
}
