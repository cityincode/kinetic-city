// CH. 06 / MINIBUS live: green minibus HKI 1 on real ETAs, straight from the Transport
// Department's GMB API (it sends Access-Control-Allow-Origin: *), refreshed every 60 s.
// Test switches: ?offline (pretend the feed is down), ?portrait / ?landscape (force a layout).
import { layout, sceneSVG, heroPlacement, heroCSS } from '../src/scene.js';
import { liveState, hkt } from '../src/live-state.js';

const API = 'https://data.etagmb.gov.hk';
const REFRESH_MS = 60000;
const q = new URLSearchParams(location.search);

const [data, anim] = await Promise.all([
  fetch('../data/hk-gmb-1.json').then((r) => r.json()),
  fetch('../assets/minibus.json').then((r) => r.json()),
]);
await Promise.allSettled([document.fonts.load("16px 'JetBrains Mono'"), document.fonts.load("16px 'Noto Sans TC'", '山頂')]);

const stage = document.getElementById('stage');
const sceneEl = document.getElementById('scene');
const heroEl = document.getElementById('hero');
const statusEl = document.getElementById('status');
const player = lottie.loadAnimation({ container: heroEl, renderer: 'svg', loop: true, autoplay: false, animationData: anim });

// ---------------------------------------------------------------- layout: landscape or portrait sheet
let L = null;
let lastSvgKey = '', mode = '', shown = null;
function fit() {
  const portrait = q.has('portrait') || (!q.has('landscape') && innerHeight > innerWidth * 1.05);
  const W = portrait ? 1080 : 1920;
  const H = portrait ? Math.round(Math.min(2000, Math.max(1350, (1080 * innerHeight) / innerWidth))) : 1080;
  if (!L || L.W !== W || L.H !== H) L = layout(data, W, H);
  stage.style.width = `${W}px`; stage.style.height = `${H}px`;
  stage.style.transform = `scale(${Math.min(innerWidth / W, innerHeight / H)})`;
  lastSvgKey = '';
}
addEventListener('resize', fit);
fit();

// ---------------------------------------------------------------- fetch
let fetched = null;          // { etaByStop, at }
let clockSkew = 0;           // server time - local time, ms (from generated_timestamp)
let lastOk = null, lastTry = null, routeId = data.route.id;

async function getJSON(path) {
  const res = await fetch(API + path, { cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}
async function refresh() {
  lastTry = Date.now();
  if (q.has('offline')) { fetched = null; return; }
  try {
    // the route id is stable, but look it up once in case the TD reissues it
    if (routeId === data.route.id && !refresh.checked) {
      refresh.checked = true;
      try {
        const r = await getJSON('/route/HKI/1');
        const hit = r.data.find((d) => /normal/i.test(d.description_en)) || r.data[0];
        if (hit?.route_id) routeId = hit.route_id;
      } catch { /* keep the committed id */ }
    }
    const t0 = Date.now();
    const res = await Promise.all(data.stops.map((s) =>
      getJSON(`/eta/route-stop/${routeId}/${data.direction.seq}/${s.seq}`).then((j) => j, () => null)));
    const good = res.filter(Boolean);
    if (!good.length) throw new Error('no ETA responses');
    const gen = Date.parse(good[0].generated_timestamp);
    if (!Number.isNaN(gen)) clockSkew = gen - (t0 + Date.now()) / 2;
    fetched = {
      at: Date.now(),
      etaByStop: res.map((j, i) => {
        if (!j) return null;
        // the drawing uses the committed stop list; a stop id that no longer matches is shown as N/A
        if (j.data?.stop_id && j.data.stop_id !== data.stops[i].id) return null;
        return { enabled: j.data?.enabled !== false, eta: j.data?.eta || [] };
      }),
    };
    lastOk = Date.now();
  } catch (e) {
    console.warn('minibus live: feed unavailable', e);
    // keep the last good reading for up to 5 minutes, then admit it is gone
    if (!lastOk || Date.now() - lastOk > 5 * 60000) fetched = null;
  }
}

// ---------------------------------------------------------------- draw
function frame() {
  const now = Date.now() + clockSkew;
  const st = liveState(data, fetched, now, L);
  const target = st.heroPos;
  // ease the drawn position toward the estimate so refreshes never jump
  shown = shown == null || Math.abs(shown - target) > 2 ? target : shown + (target - shown) * 0.06;
  const hero = heroPlacement(L, shown);
  const upd = fetched ? `UPDATED ${hkt(lastOk + clockSkew).text} HKT` : 'TIMETABLE ONLY';
  const state = {
    ...st, hero,
    zzzPhase: (now / 1800) % 1,
    credit: `${data.source.credit} · LIVE ETA`,
    note: fetched ? `DIAGRAM · POSITIONS ESTIMATED FROM ETAS · ${upd} · REFRESH 60 S` : `DIAGRAM · ${upd} · RETRYING EVERY 60 S`,
    titleSub: 'CENTRAL (HONG KONG STATION) → THE PEAK · LIVE',
  };
  const key = JSON.stringify([state.clockText, state.stopState, state.headline, state.others.map((x) => x.toFixed(3)), state.sleeping ? Math.round(state.zzzPhase * 60) : 0, state.banner, upd, L.W, state.passed]);
  if (key !== lastSvgKey) { sceneEl.innerHTML = sceneSVG(L, state); lastSvgKey = key; }
  heroEl.style.transform = heroCSS(hero);
  if (st.mode !== mode) {
    mode = st.mode;
    if (mode === 'sleep') { player.setSpeed(0.6); player.playSegments([60, 120], true); }
    else { player.setSpeed(mode === 'wait' ? 0.35 : 1); player.playSegments([0, 60], true); }
  }
  statusEl.textContent = '';
  requestAnimationFrame(frame);
}

async function start() {
  await refresh();
  requestAnimationFrame(frame);
  setInterval(refresh, REFRESH_MS);
}
if (player.isLoaded) start(); else player.addEventListener('DOMLoaded', start);
