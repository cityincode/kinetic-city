// Live page logic, kept pure so it can be tested: (committed data, latest ETA fetch, now) -> what to draw.
import { busesOnRoute, nextArrivals, departuresFromHeadways, isScheduled, fmtClock, HKT_OFFSET_MIN } from './route.js';
import { runningTimes } from './clip.js';

// HKT wall clock for an epoch ms
export function hkt(ms) {
  const d = new Date(ms + HKT_OFFSET_MIN * 60000);
  return { min: d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60, dow: d.getUTCDay(), text: d.toISOString().slice(11, 16) };
}

// Sunday -> holiday timetable; public holidays are not detected (the API has no calendar)
export function timetableFor(data, ms) {
  const { dow } = hkt(ms);
  return dow === 0 ? { type: 'holiday', ...data.timetable.holiday } : { type: 'weekday', ...data.timetable.weekday };
}

const rowsOf = (day) => day.rows.map((r) => ({ start_time: r.start + ':00', end_time: r.end + ':00', frequency: r.every, frequency_upper: r.upper }));

// fetched: null (feed unreachable) or { etaByStop: [{ enabled, eta: [...] } | null], at: ms }
export function liveState(data, fetched, nowMs, L) {
  const n = data.stops.length;
  const clock = hkt(nowMs);
  const day = timetableFor(data, nowMs);
  const deps = departuresFromHeadways(rowsOf(day));
  const t = clock.min;
  const inService = t >= day.first - 1 && t < day.last;
  const nextDep = deps.find((d) => d > t);
  const t0 = day.first - 60, t1 = day.last + 60;
  const norm = (x) => (x - t0) / (t1 - t0);
  const hours = [];
  for (let h = Math.ceil(t0 / 180) * 180; h <= t1; h += 180) hours.push([norm(h), fmtClock(h).slice(0, 2)]);
  const strip = {
    ticks: deps.filter((d) => d <= t).map(norm),
    future: deps.filter((d) => d > t).map(norm),
    now: t >= t0 && t <= t1 ? norm(t) : null,
    hours,
    label: `TODAY'S ${day.type === 'weekday' ? 'WEEKDAY (MON-SAT)' : 'SUNDAY / HOLIDAY'} TIMETABLE · A TICK PER DEPARTURE FROM CENTRAL`,
    right: `${deps.filter((d) => d <= t).length} / ${deps.length}`,
  };

  const out = { clockText: clock.text, strip, stopState: Array.from({ length: n }, () => ({})), others: [], passed: null };
  const feedOk = !!fetched && fetched.etaByStop.some((s) => s);
  const anyEta = feedOk && fetched.etaByStop.some((s) => s && s.enabled !== false && (s.eta || []).length);

  if (feedOk) {
    const arr = nextArrivals(fetched.etaByStop, nowMs);
    arr.forEach((a, i) => {
      const s = fetched.etaByStop[i];
      if (!s) out.stopState[i] = { eta: 'N/A', dim: true };
      else if (s.enabled === false) out.stopState[i] = { eta: 'PAUSED', dim: true, sub: 'ETA OFF' };
      else if (!a) out.stopState[i] = { eta: '·', dim: true };
      else if (a.scheduled) {
        const at = hkt(nowMs + a.min * 60000).text;
        out.stopState[i] = { eta: at, dim: true, sub: 'TIMETABLE' };
      } else {
        const m = Math.floor(a.min);
        out.stopState[i] = m < 1 ? { eta: 'NOW', hot: true, sub: 'ARRIVING' } : { eta: `${m} MIN`, sub: 'LIVE' };
      }
    });
  }

  const buses = feedOk ? busesOnRoute(fetched.etaByStop, runningTimes(data), nowMs) : [];
  const stop1 = feedOk ? nextArrivals([fetched.etaByStop[0]], nowMs)[0] : null;
  const leaveText = stop1 ? `LEAVES CENTRAL ${hkt(nowMs + stop1.min * 60000).text} · IN ${Math.max(0, Math.ceil(stop1.min))} MIN` : null;

  if (buses.length) {
    const hero = buses[0];
    out.mode = 'drive';
    out.heroPos = hero.pos;
    out.others = buses.slice(1).map((b) => b.pos);
    out.passed = Math.floor(hero.pos + 1e-6);
    out.headline = [`${buses.length} MINIBUS${buses.length > 1 ? 'ES' : ''} ON THE HILL`, leaveText ? `NEXT ${leaveText}` : 'LIVE ETA · TRANSPORT DEPARTMENT'];
  } else if (anyEta && stop1) {
    out.mode = 'wait';
    out.heroPos = 0;
    out.headline = ['WAITING AT CENTRAL', leaveText];
  } else if (feedOk && !anyEta) {
    out.mode = 'sleep';
    out.heroPos = 0;
    out.headline = ['ROUTE 1 IS ASLEEP', inService ? 'NO ETAS PUBLISHED RIGHT NOW' : `FIRST MINIBUS ${fmtClock(deps[0])} (TIMETABLE)`];
  } else {
    // feed unreachable: say so, and fall back to the timetable only
    out.banner = 'LIVE ETAS UNAVAILABLE · SHOWING THE TIMETABLE';
    out.heroPos = 0;
    if (inService && nextDep != null) {
      out.mode = 'wait';
      out.headline = [`NEXT FROM CENTRAL ${fmtClock(nextDep)}`, `IN ${Math.max(1, Math.ceil(nextDep - t))} MIN · TIMETABLE, NOT LIVE`];
    } else {
      out.mode = 'sleep';
      out.headline = ['ROUTE 1 IS ASLEEP', `FIRST MINIBUS ${fmtClock(deps[0])} (TIMETABLE)`];
    }
  }
  out.sleeping = out.mode === 'sleep';
  return out;
}

// for tests and the status line: how many stops returned tracked (non-scheduled) ETAs
export const trackedCount = (etaByStop) => etaByStop.reduce((a, s) => a + ((s?.eta || []).filter((e) => !isScheduled(e)).length), 0);
