// node --test — the real-data dataset (data/cells-hk.json, built by scripts/make-hk.mjs)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as G from '../src/geometry.js';
import { prepare, buildFrame, cellAt, slotOf, FRAMES } from '../src/scene.js';

const data = JSON.parse(readFileSync(new URL('../data/cells-hk.json', import.meta.url)));
const weather = JSON.parse(readFileSync(new URL('../data/hk-weather.json', import.meta.url)));

// plan radius of a cell's whole ruled surface at one instant: every ruling lies inside the
// convex hull of floor ∪ top ring, so the max distance of those rings from the centre bounds it
function planRadius(cell) {
  const { rulings } = G.sampleRulings(cell, 96, cell.twist * G.DEG);
  let r = 0;
  for (const { a, b } of rulings)
    r = Math.max(r, Math.hypot(a[0] - cell.c[0], a[1] - cell.c[1]), Math.hypot(b[0] - cell.c[0], b[1] - cell.c[1]));
  return r;
}

test('walls never intersect in any frame (painter\'s sort precondition)', () => {
  const prep = prepare(data);
  for (let f = 0; f < FRAMES; f += 1) {
    const s = slotOf(prep, f);
    const cs = prep.cells.map((c) => cellAt(c, s));
    const R = cs.map(planRadius);
    for (let i = 0; i < cs.length; i++) {
      assert.ok(R[i] <= cs[i].extent + 1e-6, `${cs[i].id} exceeds its budget at frame ${f}`);
      for (let j = i + 1; j < cs.length; j++) {
        const d = Math.hypot(cs[i].c[0] - cs[j].c[0], cs[i].c[1] - cs[j].c[1]);
        assert.ok(R[i] + R[j] < d, `${cs[i].id}/${cs[j].id} overlap at frame ${f}`);
      }
    }
  }
});

test('heights are the real gusts (1 unit = gustPerUnit km/h) and tags read raw values', () => {
  for (const c of data.cells) {
    const raw = weather.wind[c.id];
    assert.equal(c.read.gust.length, weather.times.length);
    raw.forEach((w, i) => assert.equal(c.read.gust[i], w?.gust ?? null));
    // smoothed series stays close to the raw gust (3-tap [1,2,1] smoothing only)
    const gmax = Math.max(...raw.map((w) => w?.gust ?? 0));
    const hmax = Math.max(...c.series.h) * data.grid.gustPerUnit;
    assert.ok(hmax <= gmax + 1e-6 && hmax > gmax * 0.8, `${c.id}: ${hmax} vs ${gmax}`);
  }
});

test('schematic plan keeps real geography: latitude band and west→east order', () => {
  const st = Object.fromEntries(weather.stations.map((s) => [s.id, s]));
  const band = (lat) => (lat < 22.26 ? 0 : lat < 22.3 ? 1 : 2);
  const rows = [[], [], []];
  for (const c of data.cells) rows[band(st[c.id].lat)].push(c);
  rows.forEach((row, b) => {
    for (const c of row) for (const o of rows[b + 1] || []) assert.ok(c.c[1] < o.c[1], `${c.id} should be south of ${o.id}`);
    const byLon = [...row].sort((p, q) => st[p.id].lon - st[q.id].lon);
    for (let k = 1; k < byLon.length; k++) assert.ok(byLon[k - 1].c[0] < byLon[k].c[0], `order ${byLon[k - 1].id} < ${byLon[k].id}`);
  });
});

test('HK frames are deterministic', () => {
  assert.equal(buildFrame(prepare(data), 147).svg, buildFrame(prepare(data), 147).svg);
});
