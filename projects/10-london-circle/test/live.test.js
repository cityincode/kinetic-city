// The live page's parser: a cached sample of Line/circle/Arrivals becomes train positions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { placeArrivals } from '../src/arrivals.js';
import { makeWorld } from '../src/structure.js';
import { prepare, buildFrame } from '../src/scene.js';

const url = (p) => new URL(p, import.meta.url);
const ds = JSON.parse(readFileSync(url('../data/circle.json'), 'utf8'));
const sample = JSON.parse(readFileSync(url('./fixtures/arrivals-sample.json'), 'utf8'));
const world = makeWorld(ds);

test('sample arrivals place trains on the structure', () => {
  assert.ok(Array.isArray(sample) && sample.length > 20);
  const trains = placeArrivals(sample, ds, world);
  const vehicles = new Set(sample.map((p) => p.vehicleId));
  assert.ok(trains.length >= 5 && trains.length <= vehicles.size, `${trains.length} trains`);
  for (const t of trains) {
    assert.ok(['out', 'in'].includes(t.dir));
    assert.ok(t.a >= 0 && t.a < 37 && t.b >= 0 && t.b < 37);
    assert.ok(Math.abs(t.a - t.b) <= 1);
    if (t.a !== t.b) assert.equal(t.b - t.a, t.dir === 'out' ? 1 : -1);
    assert.ok(t.f >= 0 && t.f <= 1);
    assert.ok(t.head.every(Number.isFinite));
  }
  // a train's predicted next station lies ahead of it in its direction of travel
  for (const t of trains) {
    const ahead = [];
    for (let i = 0; i < 8; i++) {
      const n = t.dir === 'out' ? t.b + i : t.b - i;
      if (n >= 0 && n < 37) ahead.push(ds.stations[ds.path[n]].id);
    }
    assert.ok(ahead.includes(t.next), String(t.id));
  }
});

test('bad or empty feeds give no trains, never a throw', () => {
  assert.deepEqual(placeArrivals(null, ds, world), []);
  assert.deepEqual(placeArrivals({ message: 'error' }, ds, world), []);
  assert.deepEqual(placeArrivals([], ds, world), []);
  assert.deepEqual(placeArrivals([{ naptanId: 'nope', timeToStation: 10, vehicleId: '1' }], ds, world), []);
});

test('the live frame draws with placed trains and a fallback status', () => {
  const prep = prepare(ds);
  const trains = placeArrivals(sample, ds, world);
  const live = buildFrame(prep, { mode: 'live', minute: 8 * 60 + 31, trains, status: { line1: 'LIVE', line2: 'TFL ARRIVALS' } });
  assert.ok(live.svg.startsWith('<svg') && live.svg.includes('LIVE: TFL UNIFIED API'));
  const fb = buildFrame(prep, { mode: 'live', minute: 8 * 60 + 31, status: { line1: 'LIVE FEED DOWN', line2: 'SHOWING THE WEEKDAY TIMETABLE', warn: true } });
  assert.ok(fb.svg.includes('SHOWING THE WEEKDAY TIMETABLE') && fb.trains > 5);
});

test('the live page has no keys and calls the keyless endpoint', () => {
  const js = readFileSync(url('../live/live.js'), 'utf8') + readFileSync(url('../src/arrivals.js'), 'utf8');
  assert.match(js, /https:\/\/api\.tfl\.gov\.uk\/Line\/circle\/Arrivals/);
  assert.doesNotMatch(js, /app_key|app_id|api_key|apikey/i);
});
