// live.js - the live page. Static, no keys: TfL's arrivals endpoint is keyless and sends
// Access-Control-Allow-Origin: *, so the browser asks it directly every 30 s.
// Between refreshes the same predictions are aged by the elapsed seconds and the trains are
// re-placed every 2 s, so they creep along their links. If the feed fails or returns no
// trains, the page shows the weekday timetable for the current London time instead and says so.

import { prepare, buildFrame, scheduledTrains } from '../src/scene.js';
import { placeArrivals, ARRIVALS_URL } from '../src/arrivals.js';

const REFRESH_MS = 30000;
const TICK_MS = 2000;
const stage = document.getElementById('stage');

const london = (ms) => {
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' })
    .formatToParts(new Date(ms))
    .reduce((o, p) => ((o[p.type] = p.value), o), {});
  return { h: +parts.hour, m: +parts.minute, s: +parts.second, text: `${parts.hour}:${parts.minute}:${parts.second}` };
};
// minutes of the service day (after midnight counts as 24:xx until 03:00)
const serviceMinute = (ms) => {
  const t = london(ms);
  let m = t.h * 60 + t.m + t.s / 60;
  if (t.h < 3) m += 1440;
  return m;
};

let prep = null;
let feed = { preds: null, at: 0, ok: false, error: '' };

async function refresh() {
  try {
    const ctl = new AbortController();
    const to = setTimeout(() => ctl.abort(), 12000);
    const res = await fetch(ARRIVALS_URL, { signal: ctl.signal, cache: 'no-store' });
    clearTimeout(to);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const preds = await res.json();
    if (!Array.isArray(preds)) throw new Error('unexpected response');
    feed = { preds, at: Date.now(), ok: true, error: '' };
  } catch (e) {
    feed = { ...feed, ok: false, error: e.name === 'AbortError' ? 'TIMEOUT' : String(e.message || e).toUpperCase() };
  }
  draw();
}

function draw() {
  if (!prep) return;
  const now = Date.now();
  const minute = serviceMinute(now);
  let trains = [];
  let status;
  const fresh = feed.ok && now - feed.at < 3 * REFRESH_MS;
  if (fresh) trains = placeArrivals(feed.preds, prep.ds, prep.world, now);
  if (fresh && trains.length) {
    status = {
      line1: `${trains.length} TRAIN${trains.length === 1 ? '' : 'S'} ON THE LINE, LIVE`,
      line2: `TFL ARRIVALS · UPDATED ${london(feed.at).text}`,
    };
  } else {
    trains = scheduledTrains(prep, minute, 1.2);
    const why = !feed.ok ? (feed.error ? `LIVE FEED DOWN (${feed.error})` : 'CONNECTING TO TFL') : 'NO TRAINS IN THE LIVE FEED';
    status = { line1: why, line2: 'SHOWING THE WEEKDAY TIMETABLE', warn: true };
  }
  const { svg } = buildFrame(prep, { mode: 'live', minute, trains, status });
  stage.innerHTML = svg;
}

async function boot() {
  const res = await fetch('../data/circle.json');
  if (!res.ok) {
    stage.textContent = 'Could not load data/circle.json. Serve the project folder over http (see README).';
    return;
  }
  prep = prepare(await res.json());
  draw();
  await refresh();
  setInterval(refresh, REFRESH_MS);
  setInterval(draw, TICK_MS);
}

boot();
