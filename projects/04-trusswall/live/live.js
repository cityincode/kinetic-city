// live.js - the trusswall drawn from the rolling live HKO window, in the browser.
// Same modules as the Node renderer (../src/*.js): hk-cells.js turns hk-weather.json into
// cells, scene.js draws a frame. This file only fetches, decides what the sheet says, and plays.
//
// Playback: the window's slots are spread over the scene's 360 frames (12 s at 30 fps). The
// first pass plays the intro (grid draws in, walls rise); it then holds on the latest reading
// ("now") for a few seconds and loops with the intro settled. Data refresh every 10 minutes,
// no reload. If the live feed cannot be read, the Saola archive (../data/hk-weather.json) plays
// instead and the sheet says so.
//
// URL flags (for testing): ?archive forces the fallback, ?frame=N pauses on frame N.

import { prepare, buildFrame, FRAMES, PALETTE } from '../src/scene.js';
import { makeHkData } from '../src/hk-cells.js';
import * as S from '../src/svg.js';

const LIVE_BASE = 'https://raw.githubusercontent.com/cityincode/kinetic-city/live-data/';
const ARCHIVE_URL = '../data/hk-weather.json';
const REFRESH_MS = 10 * 60 * 1000;
const HOLD_MS = 4000;          // pause on "now" at the end of each pass
const FULL_STEPS = 145;       // 24 h of 10-min steps
const MIN_SLOTS = 7;          // shortest window shown while collecting (1 h)
const BRAND = 'KINETIC CITY';
const DEFAULT_CREDIT = 'DATA: HONG KONG OBSERVATORY · DATA.GOV.HK';
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const stage = $('stage');

// ---------------------------------------------------------------- time helpers (HKT stamps)
// stamps are "YYYYMMDDHHMM" in HKT (UTC+8), as written by shared/live/collect.mjs
const stampMs = (t) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)) - 8 * 3600e3;
const hhmm = (t) => `${t.slice(8, 10)}:${t.slice(10, 12)}`;
const day = (t) => `${+t.slice(6, 8)} ${MON[+t.slice(4, 6) - 1]}`;

// ---------------------------------------------------------------- fetching
async function getJSON(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}
async function fetchLive() {
  if (params.has('archive')) throw new Error('archive forced by ?archive');
  const bust = `?b=${Math.floor(Date.now() / 60000)}`;
  const [w, now] = await Promise.allSettled([getJSON(LIVE_BASE + 'hk-weather.json' + bust), getJSON(LIVE_BASE + 'now.json' + bust)]);
  if (w.status !== 'fulfilled') throw w.reason;
  const W = w.value;
  if (!Array.isArray(W.times) || !W.times.length || !W.wind || !W.stations) throw new Error('live hk-weather.json has no window yet');
  return { W, now: now.status === 'fulfilled' ? now.value : null };
}

// ---------------------------------------------------------------- live window -> dataset
const hasReading = (W, k) => W.stations.some((s) => W.wind[s.id]?.[k]?.gust != null) || W.pressure?.[k] != null;

// While collecting, the leading slots have never been filled: show only what exists (plus a
// little empty lead so the clock trace has an axis). Nothing is invented: gaps stay null.
function trimWindow(W) {
  const n = W.times.length;
  let first = -1;
  for (let k = 0; k < n; k++) if (hasReading(W, k)) { first = k; break; }
  const start = first < 0 ? Math.max(0, n - MIN_SLOTS) : Math.max(0, Math.min(first, n - MIN_SLOTS));
  const filled = W.times.filter((_, k) => hasReading(W, k)).length;
  const out = start === 0 ? W : {
    ...W,
    times: W.times.slice(start),
    pressure: (W.pressure || []).slice(start),
    wind: Object.fromEntries(Object.entries(W.wind).map(([id, a]) => [id, a.slice(start)])),
  };
  return { W: out, first: first < 0 ? null : W.times[first], filled, collecting: filled < FULL_STEPS / 2 };
}

// height scale: 1 unit = gustPerUnit km/h. The archive's 22 km/h suits a super typhoon; a calm
// day would be all stubs. Pick the smallest step that keeps the window's top gust under 7 units.
// The datum on the sheet is lettered in km/h from the same number, so the scale stays honest.
function gustScale(W) {
  let g = 0;
  for (const s of W.stations) for (const w of W.wind[s.id] || []) if (w?.gust != null) g = Math.max(g, w.gust);
  return [6, 8, 11, 16, 22, 33, 44].find((u) => g / u <= 7) ?? 44;
}

// signal board: TC signal number if one is up, else the warnings in force, else NO WARNINGS
function boardFrom(now) {
  if (!now) return { title: 'WARNINGS', lines: ['FEED N/A'], hot: false };
  if (now.signal) return { title: 'SIGNAL · NOW', big: String(now.signal), hot: true };
  if (!Array.isArray(now.warnings)) return { title: 'WARNINGS', lines: ['FEED N/A'], hot: false };
  const names = now.warnings.filter((w) => w && w.name && w.code !== 'WTCSGNL').map((w) => String(w.name).toUpperCase());
  if (!names.length) return { title: 'IN FORCE NOW', lines: ['NO WARNINGS'], hot: false };
  const lines = names.slice(0, 3);
  if (names.length > 3) lines[2] = `+${names.length - 2} MORE`;
  return { title: 'IN FORCE NOW', lines, hot: true };
}

let radiiCache = null; // envelope floor radii depend only on the station layout
function buildLive(Wfull, now) {
  const tw = trimWindow(Wfull);
  const W = tw.W;
  const t0 = W.times[0], t1 = W.times.at(-1);
  const data = makeHkData(W, {
    live: true,
    envelope: true,
    radii: radiiCache || undefined,
    gustPerUnit: gustScale(W),
    name: 'Live · Victoria Harbour',
    title: 'LIVE · VICTORIA HARBOUR · AXONOMETRIC',
    brand: BRAND,
    clockLabel: tw.collecting ? 'LIVE · COLLECTING' : 'LIVE · LAST 24 H',
    rangeLabel: `${hhmm(t0)} → ${hhmm(t1)} HKT`,
    credit: (now?.credit || DEFAULT_CREDIT).toUpperCase(),
  });
  radiiCache = Object.fromEntries(data.cells.map((c) => [c.id, c.r[0]]));
  data.clock.board = boardFrom(now);
  return { data, mode: 'live', now, latest: Wfull.window?.end || t1, collect: tw };
}
function buildArchive(W, err) {
  const data = makeHkData(W, {
    title: 'ARCHIVE · SUPER TYPHOON SAOLA · AXONOMETRIC',
    brand: BRAND,
  });
  return { data, mode: 'archive', error: String(err?.message || err), latest: W.times.at(-1) };
}

// ---------------------------------------------------------------- overlay (live status)
// Drawn in the scene's own coordinate system and classes, under the clock top-left.
function overlay(state, frame) {
  const x = 62, y = 206, out = [];
  if (state.mode === 'archive') {
    out.push(S.text({ class: 'vi', x, y, 'font-size': 10.5, 'letter-spacing': 0.84 }, 'LIVE FEED UNAVAILABLE · SHOWING ARCHIVE: SUPER TYPHOON SAOLA, 1-2 SEP 2023'));
    out.push(S.text({ class: 'dm', x, y: y + 16, 'font-size': 9, 'letter-spacing': 0.5 }, `RETRYING EVERY 10 MIN · ${state.error.toUpperCase().slice(0, 80)}`));
    return S.g({}, out);
  }
  const L = state.latest;
  const ageMin = Math.max(0, Math.round((Date.now() - stampMs(L)) / 60000));
  const stale = ageMin > 45; // the collector runs every 10 min, but scheduled Actions can lag
  out.push(S.el('circle', { cx: x + 4, cy: y - 3.5, r: 3.6, fill: stale ? PALETTE.violet : PALETTE.cyan }));
  out.push(S.text({ class: stale ? 'vi' : 'lb', x: x + 14, y, 'font-size': 10.5, 'letter-spacing': 0.84 },
    `LIVE · LATEST READING ${hhmm(L)} HKT ${day(L)} · UPDATED ${ageMin < 1 ? 'JUST NOW' : `${ageMin} MIN AGO`}`));
  const now = state.now;
  if (now) {
    const bits = [];
    if (now.temperatureHKO != null) bits.push(`HKO ${now.temperatureHKO}°C`);
    if (now.humidity != null) bits.push(`RH ${now.humidity}%`);
    if (now.lightning?.length) bits.push(`LIGHTNING: ${now.lightning.join(', ').toUpperCase()}`);
    if (bits.length) out.push(S.text({ class: 'dm', x, y: y + 16, 'font-size': 9, 'letter-spacing': 0.5 }, `NOW · ${bits.join(' · ')}`));
  }
  const c = state.collect;
  if (c.collecting) {
    const since = c.first ? `COLLECTING SINCE ${hhmm(c.first)} HKT ${day(c.first)}` : 'COLLECTING · NO READINGS YET';
    out.push(S.text({ class: 'vi', x, y: y + 32, 'font-size': 9, 'letter-spacing': 0.5 },
      `${since} · ${c.filled} OF ${FULL_STEPS} TEN-MINUTE STEPS SO FAR · LOW DIM WALLS = NO READING`));
  }
  return S.g({}, out);
}

// ---------------------------------------------------------------- player
let state = null, prep = null;
let frame = 0, settled = false, playing = !params.has('frame'), holdUntil = 0, lastT = 0;
if (params.has('frame')) { frame = Math.max(0, Math.min(FRAMES - 1, +params.get('frame') || 0)); settled = true; }

function setState(next) {
  const d = structuredClone(next.data);
  d.hatch.density *= 0.5; // browser: half the rulings and fewer bands keeps it at frame rate
  d.hatch.bands = 3;
  prep = prepare(d);
  state = next;
}

async function load() {
  try {
    const { W, now } = await fetchLive();
    const stamp = `${W.window?.end}|${now?.stamp}|${now?.fetchedUTC}`;
    if (state?.mode === 'live' && state.stamp === stamp) return;
    const s = buildLive(W, now);
    s.stamp = stamp;
    setState(s);
  } catch (err) {
    // a failed refresh keeps the live window we already have (the age indicator turns violet
    // after 45 min); only a page that never got live data falls back to the archive
    console.warn('live feed unavailable:', err);
    if (state) return;
    try {
      setState(buildArchive(await getJSON(ARCHIVE_URL), err));
    } catch (e2) {
      $('status').textContent = 'no data: live feed and archive both unavailable';
      throw e2;
    }
  }
  $('status').textContent = state.mode === 'live' ? `live · ${prep.data.clock.times.length} steps` : 'archive (live feed unavailable)';
}

function slotTime(f) {
  const times = prep.data.clock.times;
  return times[Math.round((f / (FRAMES - 1)) * (times.length - 1))];
}

// redraw when the frame moves, or every 20 s for the "updated N min ago" line
let drawn = { frame: -1, at: 0, prep: null, settled: null };
function draw(now) {
  if (!prep) return;
  if (drawn.frame === frame && drawn.prep === prep && drawn.settled === settled && now - drawn.at < 20000) return;
  drawn = { frame, at: now, prep, settled };
  const { inner } = buildFrame(prep, frame, { settled });
  stage.innerHTML = `<rect width="1920" height="1080" fill="${PALETTE.night}"/>` + inner + overlay(state, frame);
  $('scrub').value = frame;
  const T = slotTime(frame);
  $('when').value = `${hhmm(T)} HKT`;
}

function tick(now) {
  if (playing && prep) {
    if (holdUntil) {
      if (now >= holdUntil) { holdUntil = 0; frame = 0; settled = true; lastT = now; }
    } else {
      const step = Math.floor((now - lastT) / (1000 / 30));
      if (step > 0) {
        lastT += step * (1000 / 30);
        frame = Math.min(FRAMES - 1, frame + Math.min(step, 3));
        if (frame === FRAMES - 1) holdUntil = now + HOLD_MS;
      }
    }
  } else lastT = now;
  draw(now);
  requestAnimationFrame(tick);
}

$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? 'Pause' : 'Play'; };
$('now').onclick = () => { frame = FRAMES - 1; settled = true; holdUntil = performance.now() + HOLD_MS; };
$('scrub').oninput = (e) => { frame = +e.target.value; settled = true; holdUntil = 0; if (playing) $('play').click(); };
$('play').textContent = playing ? 'Pause' : 'Play';

await load();
setInterval(load, REFRESH_MS);
requestAnimationFrame((t) => { lastT = t; tick(t); });
