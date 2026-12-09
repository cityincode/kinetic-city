// node --test test/   (no dependencies)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  departuresFromHeadways, headwaysFor, scheduledOffsets, busesOnRoute, nextArrivals, relaxGaps, runPos, stopEase, fmtClock,
} from '../src/route.js';
import { layout, heroPlacement } from '../src/scene.js';
import { buildClip } from '../src/clip.js';
import { liveState } from '../src/live-state.js';
import { toLottie } from '../src/character.js';

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => JSON.parse(fs.readFileSync(path.join(PROJ, p), 'utf8'));
const data = read('data/hk-gmb-1.json');
const raw = (f) => read(path.join('data', 'raw', f));
const rid = data.route.id;

test('timetable: departures from the real headway table', () => {
  const route = raw('route-HKI-1.json').data.find((d) => d.route_id === rid);
  const dir = route.directions.find((d) => d.route_seq === 2);
  const deps = departuresFromHeadways(headwaysFor(dir, 'weekday'));
  assert.deepEqual(deps, data.timetable.weekday.departures);
  assert.equal(fmtClock(deps[0]), data.timetable.weekday.rows[0].start);
  assert.ok(deps.every((d, i) => i === 0 || d > deps[i - 1]), 'strictly increasing');
  // every gap is one of the published frequencies
  const freqs = new Set(data.timetable.weekday.rows.map((r) => r.every));
  for (let i = 1; i < deps.length; i++) assert.ok(freqs.has(Math.round(deps[i] - deps[i - 1])), `gap at ${fmtClock(deps[i])}`);
  assert.ok(deps.at(-1) < 1440, 'a band ending 00:00 means midnight, not 00:00 of the same day');
});

test('timetable: overlapping bands are merged, after-midnight ends wrap', () => {
  const rows = [
    { start_time: '08:55:00', end_time: '15:55:50', frequency: 10 },
    { start_time: '15:55:00', end_time: '16:15:00', frequency: 5 },
    { start_time: '23:30:00', end_time: '00:25:00', frequency: 12 },
  ];
  const deps = departuresFromHeadways(rows).map(fmtClock);
  assert.equal(deps.filter((d) => d === '15:55').length, 1);
  assert.deepEqual(deps.slice(-5), ['23:30', '23:42', '23:54', '00:06', '00:18']);
});

test('ETA: scheduled running times from the raw snapshot', () => {
  const etas = data.stops.map((s) => raw(`eta-${rid}-2-${s.seq}.json`).data);
  const off = scheduledOffsets(etas);
  assert.deepEqual(off, data.scheduledMinutesFromFirstStop);
  assert.equal(off[0], 0);
  assert.ok(off.every((x, i) => i === 0 || x >= off[i - 1]), 'monotonic');
});

test('ETA: buses between stops from tracked counts; scheduled ETAs are not buses', () => {
  const now = Date.parse('2026-12-09T14:40:00+08:00');
  const at = (m, sched) => ({ timestamp: new Date(now + m * 60000).toISOString(), remarks_en: sched ? 'Scheduled' : null });
  const etaByStop = [
    { eta: [at(5, true), at(20, true)] },
    { eta: [at(9, true)] },
    { eta: [at(1)] },            // one bus approaching stop 3 (between 2 and 3)
    { eta: [at(3)] },            // the same bus, further on
    { eta: [at(2), at(9)] },     // + one more approaching stop 5
  ];
  const offsets = [0, 4, 10, 12, 21];
  const buses = busesOnRoute(etaByStop, offsets, now);
  assert.equal(buses.length, 2);
  assert.equal(buses[0].seg, 2);
  assert.ok(Math.abs(buses[0].frac - (1 - 1 / 6)) < 1e-9);
  assert.equal(buses[1].seg, 4);
  const next = nextArrivals(etaByStop, now);
  assert.equal(next[0].scheduled, true);
  assert.ok(Math.abs(next[2].min - 1) < 1e-9);
});

test('geometry: stop heights from the 5 m DTM, layout keeps order and gaps', () => {
  const elev = raw('elevation.json');
  data.stops.forEach((s, i) => assert.ok(Math.abs(s.z - elev.heights[i]) < 0.1));
  assert.ok(data.stops[0].z < 10 && data.stops.at(-1).z > 400, 'harbour level to the Peak');
  const xs = relaxGaps([0, 5, 12, 300, 700, 1000], 100);
  assert.ok(xs.every((x, i) => i === 0 || x - xs[i - 1] >= 100 - 1e-6));
  assert.ok(Math.abs(xs.at(-1) - 1000) < 1e-6 && xs[0] === 0, 'span kept');
  for (const [W, H] of [[1920, 1080], [1080, 1350]]) {
    const L = layout(data, W, H);
    assert.ok(L.xs.every((x, i) => i === 0 || x > L.xs[i - 1]));
    assert.ok(L.xs.every((x) => x > 0 && x < W));
    for (let p = 0; p <= 6; p += 0.25) { const pl = heroPlacement(L, p); assert.ok(Math.abs(pl.angle) <= 38 && pl.y > 0 && pl.y < H); }
  }
  assert.equal(runPos([0, 4, 10], 0), 0);
  assert.equal(runPos([0, 4, 10], 1), 2);
  assert.ok(Math.abs(runPos([0, 4, 10], 0.4) - 1) < 1e-9);
  assert.equal(stopEase(2.1), 2);
});

test('clip: deterministic, 14 s, asleep at both ends, every departure ticked', () => {
  const L = layout(data, 1920, 1080);
  const a = buildClip(data, L), b = buildClip(data, L);
  assert.deepEqual(a, b);
  assert.equal(a.frames.length, 420);
  assert.ok(a.frames[0].sleeping && a.frames.at(-1).sleeping);
  assert.equal(a.frames.at(-1).strip.ticks.length, data.timetable.weekday.departures.length);
  assert.ok(a.frames.every((f) => f.opacity >= 0 && f.opacity <= 1 && f.lottieFrame >= 0 && f.lottieFrame < 120));
  assert.ok(a.frames.some((f) => f.pos > 5.9), 'reaches the Peak');
});

test('live: honest states for feed down, route closed, and a real snapshot', () => {
  const L = layout(data, 1920, 1080);
  const noon = Date.parse('2026-12-09T12:00:00+08:00');   // a Wednesday
  const down = liveState(data, null, noon, L);
  assert.match(down.banner, /UNAVAILABLE/);
  assert.equal(down.mode, 'wait');
  const night = liveState(data, null, Date.parse('2026-12-09T03:00:00+08:00'), L);
  assert.equal(night.mode, 'sleep');
  const empty = { at: noon, etaByStop: data.stops.map(() => ({ enabled: true, eta: [] })) };
  assert.equal(liveState(data, empty, noon, L).mode, 'sleep');
  const snap = { at: noon, etaByStop: data.stops.map((s) => raw(`eta-${rid}-2-${s.seq}.json`).data) };
  const gen = Date.parse(raw(`eta-${rid}-2-1.json`).generated_timestamp);
  const st = liveState(data, snap, gen, L);
  assert.ok(['drive', 'wait'].includes(st.mode));
  assert.equal(st.stopState.length, data.stops.length);
  assert.ok(!st.banner);
});

test('character: Lottie is well-formed, two segments, house colours only', () => {
  const j = toLottie();
  assert.equal(j.op, 120);
  assert.deepEqual(j.markers.map((m) => m.cm), ['drive', 'sleep']);
  const cols = new Set();
  JSON.stringify(j, (k, v) => { if (k === 'c' && v?.k && Array.isArray(v.k)) cols.add(v.k.slice(0, 3).map((x) => Math.round(x * 255)).join(',')); return v; });
  for (const c of cols) assert.ok(!isOrange(c.split(',').map(Number)), `orange-ish colour ${c}`);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(PROJ, 'assets', 'minibus.json'), 'utf8')), j, 'assets/minibus.json is up to date');
});

test('house rules: no em dash, no orange hex anywhere in the chapter', () => {
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (['node_modules', 'raw', 'vendor', 'renders', 'fonts'].includes(e.name)) continue;
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(js|mjs|jsx|json|html|css|md)$/.test(e.name)) files.push(p);
    }
  };
  walk(PROJ);
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.ok(!txt.includes(String.fromCharCode(0x2014)), `em dash in ${path.relative(PROJ, f)}`);
    for (const m of txt.matchAll(/#([0-9a-fA-F]{6})\b/g)) {
      const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
      assert.ok(!isOrange(rgb), `orange-ish #${m[1]} in ${path.relative(PROJ, f)}`);
    }
  }
});

// hue 10..65 deg with real saturation = orange, amber, salmon, ochre or orange-leaning yellow
function isOrange([r, g, b]) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 40) return false;                       // greys and paper are fine
  let h;
  if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return h >= 10 && h <= 65;
}
