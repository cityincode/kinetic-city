// node --test : parsers and the dataset (station count, the loop closes, ridership, time window)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import * as D from '../src/data.js';
import { positionAt } from '../src/schedule.js';
import { dayWindow, minuteAt, secondAt, DAY_F0, DAY_F1, FRAMES, FPS } from '../src/timeline.js';

const ds = JSON.parse(readFileSync(new URL('../data/line2.json', import.meta.url), 'utf8'));
const n = ds.stations.length;

test('parseCSV handles quoted and unquoted fields', () => {
  const rows = D.parseCSV('"a","b,c",d\r\n1,"2",""\n');
  assert.deepEqual(rows, [['a', 'b,c', 'd'], ['1', '2', '']]);
});

test('toMin: the service day runs past midnight', () => {
  assert.equal(D.toMin('05:30:00'), 330);
  assert.equal(D.toMin('05:39:30'), 339.5);
  assert.equal(D.toMin('24:10:00'), 1450);
  assert.equal(D.toMin('00:10:00'), 1450);
  assert.equal(D.fmt(1514), '01:14');
});

test('timetable rows become trips; a lap is one train code', () => {
  const head = ['고유번호', '호선', '역사코드', '역사명', '주중주말', '방향', '급행여부', '열차코드', '열차도착시간', '열차출발시간', '출발역', '도착역'];
  const row = (code, name, arr, dep) => ['1', '2', code, name, 'DAY', 'OUT', '0', '2002', arr, dep, '성수', '성수'];
  const trows = D.timetableRows([head, row('0242', '아현', '', '10:00:00'), row('0243', '충정로', '10:01:30', '10:02:00'), row('0201', '시청', '10:04:00', '')]);
  const { loop } = D.buildTrips(trows);
  assert.equal(loop.length, 1);
  assert.equal(loop[0].dir, 'out');
  assert.deepEqual(loop[0].stops, [[41, 600, 600], [42, 601.5, 602], [0, 604, 604]]);
  assert.equal(D.runDirection(loop[0].stops), 'out');
});

test('dataset: 43 loop stations, 201 to 243 in order, with names, coordinates and ridership', () => {
  assert.equal(n, 43);
  ds.stations.forEach((s, i) => {
    assert.equal(s.code, String(201 + i));
    assert.ok(s.ko && s.en, s.code);
    assert.ok(s.lat > 37.4 && s.lat < 37.7 && s.lon > 126.8 && s.lon < 127.2, `${s.code} inside Seoul`);
    assert.ok(Number.isInteger(s.riders) && s.riders > 0, `${s.code} boardings positive`);
  });
  assert.equal(ds.stations.reduce((a, b) => (b.riders > a.riders ? b : a)).ko, '강남');
  assert.equal(ds.branches.length, 2);
  assert.deepEqual(ds.branches.map((b) => [b.junction, b.stations.length]), [[10, 4], [33, 4]]);
});

test('the loop closes: every link, both directions, including 243 -> 201 and both Han crossings', () => {
  const seen = new Set();
  for (const r of ds.runs)
    for (let k = 1; k < r.stops.length; k++) seen.add(`${r.stops[k - 1][0]}>${r.stops[k][0]}`);
  for (let i = 0; i < n; i++) {
    assert.ok(seen.has(`${i}>${(i + 1) % n}`), `out ${i}`);
    assert.ok(seen.has(`${(i + 1) % n}>${i}`), `in ${i}`);
  }
  assert.deepEqual(ds.crossings, [[13, 14], [36, 37]]);
  const laps = ds.runs.filter((r) => r.stops.length === n + 1);
  assert.ok(laps.length > 400, 'full laps');
  for (const r of laps) assert.equal(r.stops[0][0], r.stops[n][0]);
});

test('runs: adjacent stations, time moves forward, direction is consistent', () => {
  for (const r of ds.runs) {
    const step = r.dir === 'out' ? 1 : n - 1;
    for (let k = 0; k < r.stops.length; k++) {
      const [s, arr, dep] = r.stops[k];
      assert.ok(arr <= dep, `${r.no} dwell`);
      if (k) {
        assert.equal((r.stops[k - 1][0] + step) % n, s, `${r.no} adjacency`);
        assert.ok(arr > r.stops[k - 1][2], `${r.no} forward`);
      }
    }
  }
  const r = ds.runs.find((x) => x.stops.length === n + 1);
  const mid = (r.stops[3][2] + r.stops[4][1]) / 2;
  const p = positionAt(r, mid);
  assert.equal(p.a, r.stops[3][0]);
  assert.ok(p.f > 0 && p.f < 1);
  assert.equal(positionAt(r, r.stops[0][1] - 1), null);
});

test('time window: first train to last, the 15 s clip covers the whole service day', () => {
  const s = ds.summary;
  assert.ok(s.firstMin >= 4.5 * 60 && s.firstMin <= 6.5 * 60, `first ${s.first}`);
  assert.ok(s.lastMin >= 24 * 60 && s.lastMin <= 26 * 60, `last ${s.last}`);
  const win = dayWindow(s);
  assert.ok(win.t0 < s.firstMin && win.t1 > s.lastMin);
  assert.equal(minuteAt(win, 0), win.t0);
  assert.equal(minuteAt(win, DAY_F0), win.t0);
  assert.equal(minuteAt(win, DAY_F1), win.t1);
  assert.equal(minuteAt(win, FRAMES - 1), win.t1);
  assert.ok(Math.abs(secondAt(win, 720) * FPS - (DAY_F0 + ((720 - win.t0) / (win.t1 - win.t0)) * (DAY_F1 - DAY_F0))) < 1e-9);
  assert.equal(FRAMES / FPS, 15);
  assert.ok(s.peak.trains > 40 && s.peak.trains < 90);
});

test('sources are recorded with licences; the committed extracts match their metadata', () => {
  assert.match(ds.sources.timetable.page, /data\.go\.kr\/data\/15098251/);
  assert.match(ds.sources.ridership.page, /data\.go\.kr\/data\/15048032/);
  assert.match(ds.sources.stations.licence, /CC0/);
  for (const k of ['timetable', 'ridership']) assert.ok(ds.sources[k].licence && ds.sources[k].retrieved, k);
  const ext = new URL('../data/raw/line2-timetable-weekday.csv', import.meta.url);
  const meta = JSON.parse(readFileSync(new URL('../data/raw/line2-timetable-weekday.meta.json', import.meta.url), 'utf8'));
  if (existsSync(ext)) assert.equal(D.parseCSV(readFileSync(ext, 'utf8')).length - 1, meta.rows);
});
