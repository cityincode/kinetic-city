// live.js: the tower in the browser. Same drawing code as the video (../src/scene.js, plain ES
// modules, no bundler), redrawn about once a second.
//
// Two modes, always labelled on the sheet:
//   LIVE      with the visitor's own ODPT consumer key: odpt:Train positions for the JR East
//             Yamanote line, polled every 30 s straight from the browser (ODPT answers GET with
//             Access-Control-Allow-Origin: *, and a plain GET needs no preflight).
//   MODELLED  without a key, or when ODPT fails or returns nothing: trains run from typical
//             weekday headways (data/yamanote-model.json, src/schedule.js MODEL_HEADWAYS),
//             not from any timetable, at the current time in Tokyo.
//
// The key is kept only in this browser's localStorage and is only sent to the ODPT endpoint
// the visitor picks. It is never written into the page, the URL or any file.

import { prepare, buildFrame } from '../src/scene.js';
import { positionAt } from '../src/schedule.js';
import { ENDPOINTS, trainUrl, parseTrains, modelPositions } from '../src/odpt.js';

const LS_KEY = 'kineticcity.07.odptKey';
const LS_EP = 'kineticcity.07.odptEndpoint';
const POLL_MS = 30000;
const STALE_MS = 3 * 60000;

const $ = (id) => document.getElementById(id);
const stage = $('stage'), modeEl = $('mode'), keyEl = $('key'), epEl = $('endpoint'), speedEl = $('speed');

const store = {
  get(k) { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* private mode: memory only */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

const ds = await (await fetch('../data/yamanote-model.json')).json();
const prep = prepare(ds);

const state = {
  key: store.get(LS_KEY),
  endpoint: store.get(LS_EP) || 'standard',
  records: null, liveAt: 0, error: null, polling: false,
  seen: new Map(), hero: null, modelHero: null,
  speed: 1, t0: performance.now(), m0: 0,
};
epEl.value = ENDPOINTS[state.endpoint] ? state.endpoint : 'standard';
keyEl.placeholder = state.key ? 'key saved in this browser' : 'your own consumer key';

// ------------------------------------------------------------------ clocks (JST, service day)
// Minutes after 00:00 JST, with 00:00 to 02:59 counted as 24:00 to 26:59 of the day before.
function jstMinute(ms = Date.now()) {
  const d = new Date(ms + 9 * 3600e3);
  let m = d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
  if (m < 180) m += 1440;
  return m;
}
const hhmm = (m) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(Math.floor(m % 60)).padStart(2, '0')}`;
function modelMinute() {
  if (state.speed === 1) return jstMinute();
  const span = prep.t1 - prep.t0;
  const m = state.m0 + ((performance.now() - state.t0) / 60000) * state.speed;
  return prep.t0 + ((((m - prep.t0) % span) + span) % span);
}

// ------------------------------------------------------------------ ODPT polling
async function poll() {
  if (!state.key || state.polling) return;
  state.polling = true;
  try {
    const res = await fetch(trainUrl(ENDPOINTS[state.endpoint], state.key), { cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    state.records = Array.isArray(body) ? body : [];
    state.liveAt = Date.now();
    state.error = null;
  } catch (e) {
    state.error = e instanceof TypeError ? 'NETWORK' : String(e.message || e).toUpperCase();
    state.records = null;
  } finally {
    state.polling = false;
    draw();
  }
}
setInterval(poll, POLL_MS);

// ------------------------------------------------------------------ one drawing
const CREDIT_RIDERS = `RIDERSHIP: JR EAST 各駅の乗車人員 FY${ds.sources.ridership.fiscalYear} · STATIONS: WIKIDATA (CC0)`;

function draw() {
  const live = !!(state.key && state.records && state.records.length && !state.error && Date.now() - state.liveAt < STALE_MS);
  let minute, trains, labels;
  if (live) {
    minute = jstMinute();
    trains = parseTrains(state.records, { link: ds.link, seen: state.seen });
    if (!trains.some((t) => t.id === state.hero)) state.hero = [...trains].sort((a, b) => (a.id < b.id ? -1 : 1))[0]?.id ?? null;
    for (const t of trains) if (t.id === state.hero) { t.hero = true; t.tag = t.id; }
    const late = trains.filter((t) => t.delay >= 60).length;
    labels = {
      clock: hhmm(minute),
      status: `${trains.length} TRAINS ON THE LOOP${late ? ` · ${late} LATE` : ''}`,
      mode: `LIVE · ODPT · ${hhmm(jstMinute(state.liveAt))} JST`,
      sub: '30 STATIONS · ONE LOOP · LIVE TRAIN POSITIONS',
      hero: `TRAIN ${state.hero ?? ''}`,
      profile: 'MODELLED WEEKDAY, FOR REFERENCE',
      credit: [
        'TRAIN POSITIONS: ODPT (PUBLIC TRANSPORTATION OPEN DATA CENTER), JR EAST, LIVE',
        CREDIT_RIDERS,
        'KINETIC CITY 07 · LIVE · POSITION ALONG A LINK IS ESTIMATED FROM LINK TIMES',
      ],
    };
  } else {
    minute = modelMinute();
    trains = modelPositions(ds.runs, prep.idx.active(minute), minute, positionAt);
    if (!trains.some((t) => t.id === state.modelHero)) state.modelHero = trains.find((t) => t.dir === 'inner')?.id ?? null;
    for (const t of trains) if (t.id === state.modelHero) t.hero = true;
    const why = !state.key
      ? 'NO ODPT KEY: TRAINS MODELLED FROM TYPICAL WEEKDAY HEADWAYS, NOT LIVE'
      : state.error
        ? `ODPT UNAVAILABLE (${state.error}): TRAINS MODELLED, NOT LIVE`
        : state.records && !state.records.length
          ? 'ODPT RETURNED NO YAMANOTE POSITIONS: TRAINS MODELLED, NOT LIVE'
          : 'WAITING FOR ODPT: TRAINS MODELLED, NOT LIVE';
    labels = {
      mode: state.speed === 1 ? 'MODELLED · NOT LIVE · JST' : `MODELLED · NOT LIVE · ${state.speed}X`,
      modeColor: 'violet',
      sub: '30 STATIONS · ONE LOOP · MODELLED WEEKDAY HEADWAYS',
      hero: 'ONE MODELLED TRAIN',
      profile: 'MODELLED TRAINS ON THE LOOP, EVERY 5 MIN',
      credit: [why, CREDIT_RIDERS, 'KINETIC CITY 07 · LIVE PAGE · MODELLED MODE'],
    };
  }
  const { svg } = buildFrame(prep, 0, { mode: 'live', minute, trains, labels });
  stage.innerHTML = svg;
  modeEl.textContent = live ? 'LIVE · ODPT' : 'MODELLED';
  modeEl.className = live ? 'live' : '';
}

// ------------------------------------------------------------------ controls
$('ui').addEventListener('submit', (e) => {
  e.preventDefault();
  const k = keyEl.value.trim();
  if (k) { state.key = k; store.set(LS_KEY, k); }
  keyEl.value = '';
  keyEl.placeholder = state.key ? 'key saved in this browser' : 'your own consumer key';
  state.records = null; state.error = null; state.seen.clear();
  poll();
  draw();
});
$('forget').addEventListener('click', () => {
  state.key = ''; store.del(LS_KEY);
  keyEl.value = ''; keyEl.placeholder = 'your own consumer key';
  state.records = null; state.error = null;
  draw();
});
epEl.addEventListener('change', () => {
  state.endpoint = epEl.value; store.set(LS_EP, epEl.value);
  state.records = null; state.error = null; state.seen.clear();
  poll();
});
let timer = null;
function schedule() {
  clearInterval(timer);
  timer = setInterval(draw, state.speed === 1 ? 1000 : 200);
}
speedEl.addEventListener('change', () => {
  state.m0 = modelMinute();
  state.speed = +speedEl.value;
  state.t0 = performance.now();
  schedule();
  draw();
});

state.m0 = jstMinute();
draw();
schedule();
poll();
