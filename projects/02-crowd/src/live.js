// Live web version of 02 CROWD. Same city, camera and crowd as src/main.js, but:
//   - the scene clock is the real current time in Hong Kong (not a 12 s fast-forward day);
//   - the crowd per zone follows the latest real Transport Department reading, fetched from the
//     `live-data` branch every 10 minutes, and eases toward each new value;
//   - REPLAY scrubs the last 24 h of 10-min readings.
// src/main.js (the deterministic offline renderer) is not touched by this file.
import * as THREE from 'three';
import { PAL, setLineResolution } from './materials.js';
import { buildWorld, updateWorld, camAt, escalatorDir, VIEW_HALF_H, FPS, DUR } from './world.js';
import traffic from '../data/hk-traffic.json';
import { Crowd } from './crowd.js';
import { loadHudFonts } from './hud.js';
import { LiveHUD } from './live-hud.js';
import { fetchLive, resolve, REFRESH_MS, ARCHIVE_MAX, IDS, stampToMs, stampHour, hktHour } from './live-data.js';

const q = new URLSearchParams(location.search);
const SEED = Number(q.get('seed') ?? 20261208);
const W = 1920, H = 1080;
const SS = Number(q.get('ss') ?? Math.min(2, devicePixelRatio));
const OFFLINE = q.has('offline');          // test switch: skip the fetch, show the archive fallback
const CAM_CYCLE = 120;                     // s for one slow climb up the escalator and back
const REPLAY_S = 30;                       // the last 24 h of readings in 30 s
const EASE_S = 6;                          // crowd eases toward a new reading over ~6 s

// ---------------- renderer + scene ----------------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(SS);
renderer.setSize(W, H, false);
renderer.autoClear = false;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const ground = new THREE.Color(PAL.ground);
setLineResolution(W * SS, H * SS);
function fitCanvas() {
  const s = Math.min(innerWidth / W, innerHeight / H);
  canvas.style.width = `${W * s}px`; canvas.style.height = `${H * s}px`;
}
fitCanvas();
addEventListener('resize', fitCanvas);

const scene = new THREE.Scene();
const layers = {};
for (const name of ['L0_ground', 'L1_decks', 'L2_crowd', 'L3_tubes_roofs']) { layers[name] = new THREE.Group(); scene.add(layers[name]); }
const world = buildWorld(SEED, layers);
const crowd = new Crowd(world.agents);
layers.L2_crowd.add(crowd.mesh);
await loadHudFonts();
const hud = new LiveHUD(traffic, world);

const aspect = W / H;
const camera = new THREE.OrthographicCamera(-VIEW_HALF_H * aspect, VIEW_HALF_H * aspect, VIEW_HALF_H, -VIEW_HALF_H, 1, 2000);
const ISO = new THREE.Vector3(1, 1, 1).normalize();
function updateCamera(t) {
  const { target, zoom } = camAt(t);
  camera.position.copy(target).addScaledVector(ISO, 600);
  camera.lookAt(target);
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
}

// ---------------- weather overlays (data-driven, deliberately simple) ----------------
// Rain: a cyan diagonal hatch over the city when HKO's last hourly rainfall for Central & Western
// is above 0 mm; stronger for more rain. Lightning: when HKO reports lightning over
// "Hong Kong and Kowloon", a faint paper flash every 20-40 s (timing is decorative, the
// on/off is the data).
function hatchTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 48;
  const g = c.getContext('2d');
  g.strokeStyle = PAL.cyan; g.lineWidth = 1.2;
  for (let k = -48; k < 96; k += 16) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + 12, 48); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(W / 48, H / 48); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const rainMat = new THREE.MeshBasicMaterial({ map: hatchTexture(), transparent: true, opacity: 0, depthTest: false, depthWrite: false });
const rainQuad = new THREE.Mesh(new THREE.PlaneGeometry(W, H), rainMat);
rainQuad.position.set(W / 2, H / 2, 0); rainQuad.renderOrder = 0; rainQuad.visible = false;
hud.scene.add(rainQuad);
const flashMat = new THREE.MeshBasicMaterial({ color: PAL.paper, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
const flashQuad = new THREE.Mesh(new THREE.PlaneGeometry(W, H), flashMat);
flashQuad.position.set(W / 2, H / 2, 0); flashQuad.renderOrder = 1; flashQuad.visible = false;
hud.scene.add(flashQuad);

// ---------------- live data ----------------
let snap = null;                       // last successful fetch
let scale = ARCHIVE_MAX;               // veh/h that fills a zone; never below the archived day's peak
async function refresh() {
  if (OFFLINE) return;
  try {
    const s = await fetchLive();
    if (s.errors.length) console.warn('[live] some feeds failed:', s.errors.join('; '));
    if (s.readings.length || !snap) snap = s;      // keep the previous window if this one came back empty
    const liveMax = Math.max(0, ...snap.readings.flatMap((r) => IDS.map((id) => r.vph[id] ?? 0)));
    scale = Math.max(ARCHIVE_MAX, liveMax);
  } catch (e) {
    console.warn('[live] fetch failed, keeping previous data:', e.message || e);
  }
}
await refresh();
setInterval(refresh, REFRESH_MS);
addEventListener('visibilitychange', () => {
  if (!document.hidden && snap && Date.now() - snap.fetchedAt > REFRESH_MS) refresh();
});

// ---------------- replay button ----------------
let replay = null;                     // { start: ms } while scrubbing the last 24 h
const btn = document.getElementById('replay');
btn.addEventListener('click', () => {
  if (replay) { replay = null; } else if (snap?.readings.length > 1) { replay = { start: performance.now() }; }
  syncButton();
});
function syncButton() {
  const n = snap?.readings.length || 0;
  btn.disabled = !replay && n < 2;
  btn.textContent = replay ? 'BACK TO LIVE' : n < 2 ? 'REPLAY: NOT ENOUGH READINGS YET' : 'REPLAY LAST 24 H';
}
syncButton();
setInterval(syncButton, 5000);

// ---------------- loop ----------------
const t0 = performance.now();
const maxEnd = Math.max(...world.modules.map((m) => m.delay + m.dur));
const tubeOff = world.modules.filter((m) => m.anim === 'tube').map(() => 0);
let built = 0, introDone = false, lastT = 0, hudT = -1;
let dens = null;
let flash = { next: 8, at: -10 };
let people = 0;

function frame() {
  const now = performance.now();
  const el = (now - t0) / 1000;
  const dt = Math.min(0.1, el - lastT); lastT = el;

  // which moment are we showing?
  let ms = Date.now(), upto = null, mode = 'live';
  if (replay) {
    const n = snap.readings.length;
    const f = Math.min(1, (now - replay.start) / 1000 / REPLAY_S);
    upto = Math.min(n - 1, Math.floor(f * n));
    ms = stampToMs(snap.readings[upto].t);
    mode = 'replay';
    if (f >= 1) { replay = null; syncButton(); }
  }
  const res = resolve(snap, ms, upto);
  if (!replay && res.archiveOnly) mode = 'archive';
  const hour = mode === 'replay' ? stampHour(snap.readings[upto].t) : hktHour(ms);
  const target = res.values.map((v) => v.vph / scale);
  if (!dens) dens = target.slice();
  const k = 1 - Math.exp(-dt / (replay ? 0.25 : EASE_S));
  for (let z = 0; z < 4; z++) dens[z] += (target[z] - dens[z]) * k;

  // camera: a slow climb up the escalator and back; the city assembles ahead of the first climb
  const camT = DUR * (0.5 - 0.5 * Math.cos((2 * Math.PI * el) / CAM_CYCLE));
  built = Math.max(built, el, el < CAM_CYCLE / 2 ? camT : Infinity);
  if (!introDone) {
    const nB = Math.round(Math.min(built, maxEnd + 0.1) * FPS);
    updateWorld(world, nB, () => hour, () => dens);
    introDone = built >= maxEnd + 0.1;
  }
  // band scrolling at the live speed (escalator by its real timetable, covered bridges by density)
  let ti = 0;
  for (const m of world.modules) {
    if (m.anim !== 'tube') continue;
    const v = m.tube.kind === 'escalator' ? 2.2 * escalatorDir(hour) : m.tube.speed * (0.25 + 1.5 * dens[m.tube.zone]);
    tubeOff[ti] += v * dt;
    m.mat.uniforms.uOffset.value = tubeOff[ti++];
  }
  people = crowd.update(el, dens);
  updateCamera(camT);

  // weather (only from the latest snapshot; replay does not re-time it)
  const rain = mode !== 'archive' && snap?.rain && snap.rain.mm > 0 ? snap.rain.mm : 0;
  rainQuad.visible = rain > 0;
  if (rain > 0) {
    rainMat.opacity = Math.min(0.24, 0.09 + 0.012 * rain);
    rainMat.map.offset.set((el * 0.6) % 1, (el * 2.4) % 1);
  }
  const bolt = mode !== 'archive' && snap?.lightning?.includes('Hong Kong and Kowloon');
  if (bolt && el > flash.next) { flash = { at: el, next: el + 20 + Math.random() * 20 }; }
  const fa = bolt ? Math.max(0, 1 - (el - flash.at) / 0.35) : 0;
  flashQuad.visible = fa > 0; flashMat.opacity = 0.07 * fa * (0.6 + 0.4 * Math.sin((el - flash.at) * 60));

  if (el - hudT > 1 / 15 || hudT < 0) {
    hudT = el;
    hud.draw({ ms, hour, dens, people, scale, res, snap, mode, replayUpto: upto, blink: 0.5 + 0.5 * Math.cos(el * Math.PI) });
  }

  renderer.setClearColor(ground, 1);
  renderer.clear();
  renderer.render(scene, camera);
  renderer.clearDepth();
  renderer.render(hud.scene, hud.camera);
  window.__live = { mode, hour, dens: dens.slice(), values: res.values, readings: snap?.readings.length ?? 0, people, rain, lightning: !!bolt, warnings: snap?.warnings.map((w) => w.name) ?? [] };
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.__ready = true;
window.__startReplay = () => { if (snap?.readings.length > 1) { replay = { start: performance.now() }; syncButton(); } };
