// node --test: the shared transform (src/hk-cells.js) and the live-window path used by live/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/geometry.js';
import { makeHkData } from '../src/hk-cells.js';
import { prepare, buildFrame, cellAt, slotOf, FRAMES } from '../src/scene.js';

const weather = JSON.parse(readFileSync(new URL('../data/hk-weather.json', import.meta.url)));
const committed = JSON.parse(readFileSync(new URL('../data/cells-hk.json', import.meta.url)));

function planRadius(cell) {
  const { rulings } = G.sampleRulings(cell, 96, cell.twist * G.DEG);
  let r = 0;
  for (const { a, b } of rulings)
    r = Math.max(r, Math.hypot(a[0] - cell.c[0], a[1] - cell.c[1]), Math.hypot(b[0] - cell.c[0], b[1] - cell.c[1]));
  return r;
}
function assertNoOverlap(data) {
  const prep = prepare(data);
  for (let f = 0; f < FRAMES; f += 3) {
    const cs = prep.cells.map((c) => cellAt(c, slotOf(prep, f)));
    const R = cs.map(planRadius);
    for (let i = 0; i < cs.length; i++) {
      assert.ok(R[i] <= cs[i].extent + 1e-6, `${cs[i].id} exceeds its budget at frame ${f}`);
      for (let j = i + 1; j < cs.length; j++)
        assert.ok(R[i] + R[j] < Math.hypot(cs[i].c[0] - cs[j].c[0], cs[i].c[1] - cs[j].c[1]), `${cs[i].id}/${cs[j].id} overlap at frame ${f}`);
    }
  }
}

// a synthetic live window: the first 120 slots never collected, a 2-slot and a 6-slot gap later
const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
function liveWindow() {
  const n = 145;
  const W = structuredClone(weather);
  W.live = true;
  W.wind = {};
  W.stations.forEach((s, i) => {
    W.wind[s.id] = Array.from({ length: n }, (_, k) => {
      if (k < 120 || (k >= 125 && k < 127) || (i === 3 && k >= 132 && k < 138)) return null;
      const d = COMPASS[(k + i) % 8];
      return { dir: d, bearing: COMPASS.indexOf(d) * 45, mean: (k * 7 + i * 13) % 60, gust: 20 + ((k * 11 + i * 5) % 90) };
    });
  });
  W.pressure = Array.from({ length: n }, (_, k) => (k < 120 || k === 130 ? null : 1010 + (k % 5) * 0.3));
  W.rainBulletins = [{ issued: W.times[121], rain: { 'Sai Kung': 12 }, signal: null }];
  return W;
}

test('archive build through src/hk-cells.js equals the committed cells-hk.json', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(makeHkData(weather))), committed);
});

test('live window: gaps stay gaps (no invented readings), missing walls are low and dimmed', () => {
  const W = liveWindow();
  const d = makeHkData(W, { live: true, envelope: true, gustPerUnit: 16 });
  assert.equal(d.live, true);
  for (const c of d.cells) {
    W.wind[c.id].forEach((w, k) => assert.equal(c.read.gust[k], w?.gust ?? null));
    for (let k = 0; k < 120; k++) {
      assert.equal(c.series.dim[k], 1);
      assert.equal(c.series.h[k], 0.3);
    }
    // short (2-slot) interior gap is bridged for motion only; tags still read null
    assert.equal(c.series.dim[125], 0);
    assert.equal(c.read.gust[125], null);
  }
  const gi = d.cells[3];
  for (let k = 132; k < 138; k++) assert.equal(gi.series.dim[k], 1, 'a 6-slot gap is not bridged');
  W.pressure.forEach((p, k) => assert.equal(d.clock.pressure[k], p == null ? null : Math.round(p * 10) / 10));
  assert.equal(d.cells.find((c) => c.district === 'Central & Western District').read.rain[0], null);
});

test('envelope fit keeps walls apart for any data (live window and the Saola extremes)', () => {
  assertNoOverlap(makeHkData(liveWindow(), { live: true, envelope: true, gustPerUnit: 16 }));
  assertNoOverlap(makeHkData(weather, { live: true, envelope: true }));
});

test('envelope radii depend only on the layout: reusing them gives the same dataset', () => {
  const a = makeHkData(liveWindow(), { live: true, envelope: true });
  const radii = Object.fromEntries(a.cells.map((c) => [c.id, c.r[0]]));
  const b = makeHkData(liveWindow(), { live: true, envelope: true, radii });
  assert.deepEqual(b.cells.map((c) => c.r[0]), a.cells.map((c) => c.r[0]));
});

test('live frames render with nulls, a custom board and a settled intro', () => {
  const d = makeHkData(liveWindow(), { live: true, envelope: true, title: 'LIVE · TEST', brand: 'KINETIC CITY', clockLabel: 'LIVE', rangeLabel: 'A → B' });
  d.clock.board = { title: 'IN FORCE NOW', lines: ['THUNDERSTORM WARNING'], hot: true };
  const prep = prepare(d);
  assert.equal(prep.ribbon[0], -1, 'nobody holds the magenta ribbon while every station is missing');
  const svg0 = buildFrame(prep, 0, { settled: true }).svg;
  assert.ok(svg0.includes('THUNDERSTORM WARNING') && svg0.includes('LIVE · TEST') && svg0.includes('KINETIC CITY'));
  assert.ok(svg0.includes('MSLP N/A'));
  assert.ok(!svg0.includes('NaN'));
  // settled: walls are fully up on frame 0; the intro frame 0 has no walls yet
  assert.ok(svg0.length > buildFrame(prepare(d), 0).svg.length * 2);
  assert.ok(!buildFrame(prep, FRAMES - 1, { settled: true }).svg.includes('NaN'));
});
