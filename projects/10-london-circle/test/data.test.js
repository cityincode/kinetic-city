// Dataset integrity: the tea-cup route, ridership, runs, and the time window of the video.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { teaCupPath, mapIntervals, toMin, shortName } from '../src/data.js';
import { prepare, minuteAt, FRAMES, FPS, DAY_F1 } from '../src/scene.js';
import { positionAt } from '../src/schedule.js';

const url = (p) => new URL(p, import.meta.url);
const ds = JSON.parse(readFileSync(url('../data/circle.json'), 'utf8'));
const names = ds.path.map((si) => ds.stations[si].name);

test('route sequence: Hammersmith to Edgware Road, round the loop, back to Edgware Road', () => {
  assert.equal(ds.path.length, 37);
  assert.equal(ds.stations.length, 36);
  assert.equal(names[0], 'Hammersmith');
  assert.equal(names[9], 'Edgware Road');
  assert.equal(names[36], 'Edgware Road');
  assert.equal(ds.path[9], ds.path[36], 'the loop starts and ends at the same station');
  // the loop passes the stations of the old circle, in clockwise order from Edgware Road
  const loop = names.slice(9);
  for (const [a, b] of [['Baker Street', "King's Cross St Pancras"], ["King's Cross St Pancras", 'Liverpool Street'], ['Liverpool Street', 'Tower Hill'], ['Tower Hill', 'Embankment'], ['Embankment', 'Victoria'], ['Victoria', 'South Kensington'], ['South Kensington', 'Notting Hill Gate'], ['Notting Hill Gate', 'Paddington']]) {
    assert.ok(loop.indexOf(a) >= 0 && loop.indexOf(a) < loop.indexOf(b), `${a} before ${b}`);
  }
  // the raw outbound sequence rebuilds the same path
  const raw = JSON.parse(readFileSync(url('../data/raw/route-sequence-outbound.json'), 'utf8'));
  assert.deepEqual(teaCupPath(raw), ds.path.map((si) => ds.stations[si].id));
});

test('ridership: every station has a positive annual count from the same year', () => {
  assert.ok(ds.meta.countsYear >= 2023);
  for (const s of ds.stations) {
    assert.ok(s.entex > 0, `${s.name} has entries + exits`);
    assert.ok(Number.isFinite(s.lat) && Number.isFinite(s.lon));
  }
  const kx = ds.stations.find((s) => s.name.startsWith("King's Cross"));
  assert.equal(Math.max(...ds.stations.map((s) => s.entex)), kx.entex, "King's Cross is the busiest");
});

test('runs: valid nodes, times increase, directions follow the path', () => {
  assert.ok(ds.runs.length > 200);
  let full = 0;
  for (const r of ds.runs) {
    const s = r.stops;
    for (let i = 0; i < s.length; i++) {
      assert.ok(s[i][0] >= 0 && s[i][0] < 37);
      assert.ok(s[i][2] >= s[i][1], 'departure not before arrival');
      if (i) {
        assert.ok(s[i][1] >= s[i - 1][2], 'arrival not before previous departure');
        assert.equal(s[i][0] - s[i - 1][0], r.dir === 'out' ? 1 : -1);
      }
    }
    if (s.length === 37) full++;
  }
  assert.ok(full > 150, `${full} full tea cups`);
  // the runs' departures and the boards' departures agree to within 0.5 %
  assert.ok(Math.abs(ds.summary.departures - ds.summary.boardsTotal) / ds.summary.boardsTotal < 0.005);
});

test('time window: the video runs from before the first train to after the last', () => {
  const prep = prepare(ds);
  assert.equal(FRAMES / FPS, 15);
  assert.ok(minuteAt(prep, 0) < ds.summary.firstMin);
  assert.ok(minuteAt(prep, DAY_F1) > ds.summary.lastMin);
  assert.ok(ds.summary.firstMin >= 4 * 60 && ds.summary.firstMin < 6 * 60, 'first train in the early morning');
  assert.ok(ds.summary.lastMin > 24 * 60 && ds.summary.lastMin < 27 * 60, 'last train after midnight');
  // nobody is running before the first or after the last train
  const on = (t) => ds.runs.filter((r) => positionAt(r, t)).length;
  assert.equal(on(minuteAt(prep, 0)), 0);
  assert.equal(on(minuteAt(prep, FRAMES - 1)), 0);
  assert.ok(on(9 * 60) > 8);
});

test('parsers', () => {
  assert.equal(toMin('24', '30'), 1470);
  assert.equal(toMin('0', '15'), 1455);
  assert.equal(toMin('5', '07'), 307);
  assert.equal(shortName('Paddington (H&C Line)-Underground'), 'Paddington (H&C)');
  const p = ['A', 'B', 'C', 'A', 'D'];
  assert.deepEqual(mapIntervals(p, 0, [{ stopId: 'B', timeToArrival: 2 }, { stopId: 'C', timeToArrival: 3 }, { stopId: 'A', timeToArrival: 5 }]), [[1, 2], [2, 3], [3, 5]]);
});
