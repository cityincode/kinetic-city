// node --test : the data transform (parsers and dataset)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../src/data.js';

const ds = JSON.parse(readFileSync(new URL('../data/yamanote.json', import.meta.url), 'utf8'));

test('toMin: the service day runs past midnight', () => {
  assert.equal(D.toMin('4:28'), 268);
  assert.equal(D.toMin('23:59'), 1439);
  assert.equal(D.toMin('0:05'), 1445);
  assert.equal(D.toMin('1:03'), 1503);
  assert.equal(D.fmt(1503), '01:03');
});

test('parseRidershipTable reads best-100 rows and 101+ rows', () => {
  const html = `<title>各駅の乗車人員 2024年度</title><table>
    <tr><td>1</td><td class="stationName"><a href="x">新宿</a></td><td>336,631</td><td>330,178</td><td>666,809</td><td>102.5</td></tr>
    <tr><td class="stationName">高輪ゲートウェイ</td><td>4,917</td><td>9,291</td><td>14,209</td></tr></table>`;
  const t = D.parseRidershipTable(html);
  assert.equal(t.year, 2024);
  assert.deepEqual(t.rows[0], { rank: 1, station: '新宿', nonCommuter: 336631, commuter: 330178, total: 666809, yoy: 102.5 });
  assert.equal(t.rows[1].station, '高輪ゲートウェイ');
  assert.equal(t.rows[1].total, 14209);
  assert.ok(Math.abs(t.rows[1].nonCommuter + t.rows[1].commuter - t.rows[1].total) <= 1); // daily averages, rounded separately
});

test('parseTrainPage splits laps into runs and joins an arrival with the next departure', () => {
  const td = (t) => `<td class="time"><ul><li><span class="time_normal">${t}</span></li></ul></td><td class="platform"></td>`;
  const empty = '<td class="time"></td><td class="platform"></td>';
  const row = (tt, a, b) => `<tr class="time"><th class="time"><a href="../../../timetable/list${tt}.html">x</a></th>${a}${b}</tr>`;
  const html = `<table id="tbl_train"><tbody>
    <tr class="train"><th>列車番号</th><td colspan="2">1000G</td><td colspan="2">1100G</td></tr>
    <tr class="train"><th>運転日</th><td colspan="2"><ul><li>平日運転</li></ul></td><td colspan="2"><ul><li>平日運転</li></ul></td></tr>
    ${row('0319', td('10:08 発'), empty)}
    ${row('0788', td('10:11 発'), empty)}
    ${row('0319', td('11:12 着'), td('11:13 発'))}
    ${row('0788', empty, td('11:16 発'))}
  </tbody></table>`;
  const runs = D.parseTrainPage(html);
  assert.equal(runs.length, 2);
  assert.equal(runs[0].no, '1000G');
  assert.deepEqual(runs[0].stops, [[23, null, 608], [24, null, 611], [23, 672, null]]);
  assert.deepEqual(runs[1].stops, [[23, null, 673], [24, null, 676]]);
  const n = D.normaliseRun(runs[0]);
  assert.equal(n.dir, 'inner'); // Osaki JY24 -> Shinagawa JY25: numbers increase
  assert.deepEqual(n.stops[2], [23, 672, 672]);
});

test('runDirection handles the wrap between JY30 and JY01', () => {
  assert.equal(D.runDirection([[29, 0, 0], [0, 2, 2]]), 'inner');
  assert.equal(D.runDirection([[0, 0, 0], [29, 2, 2]]), 'outer');
  assert.equal(D.runDirection([[5, 0, 0], [4, 2, 2]]), 'outer');
});

test('dataset: 30 stations in JR East order with real coordinates and ridership', () => {
  assert.equal(ds.stations.length, 30);
  ds.stations.forEach((s, i) => {
    assert.equal(s.code, `JY${String(i + 1).padStart(2, '0')}`);
    assert.ok(s.lat > 35.6 && s.lat < 35.75 && s.lon > 139.69 && s.lon < 139.79, s.code + ' inside the loop bbox');
    assert.ok(s.riders > 10000, s.code + ' has boardings');
    assert.ok(Math.abs(s.nonCommuter + s.commuter - s.riders) <= 1, s.code + " parts add up (rounding)");
  });
  const max = ds.stations.reduce((a, b) => (b.riders > a.riders ? b : a));
  assert.equal(max.en, 'SHINJUKU');
  assert.equal(ds.sources.ridership.fiscalYear, 2024);
});

test('dataset: every station board matches the reconstructed runs exactly', () => {
  // the boards (per station, per direction) and the per-train pages are scraped separately;
  // counting departures of the runs at each station must give the board's count
  assert.equal(ds.boards.length, 60);
  for (const b of ds.boards) {
    const i = ds.stations.findIndex((s) => s.code === b.code);
    let n = 0;
    for (const r of ds.runs) if (r.dir === b.dir) for (let k = 0; k < r.stops.length - 1; k++) if (r.stops[k][0] === i) n++;
    assert.equal(n, b.n, `${b.code} ${b.dir}`);
  }
});

test('dataset: runs are monotonic in time and move one station at a time', () => {
  for (const r of ds.runs) {
    const step = r.dir === 'inner' ? 1 : 29;
    for (let k = 1; k < r.stops.length; k++) {
      const [s0, , d0] = r.stops[k - 1], [s1, a1, d1] = r.stops[k];
      assert.equal((s0 + step) % 30, s1, `${r.no} station order`);
      assert.ok(a1 >= d0 && d1 >= a1, `${r.no} time order`);
      assert.ok(a1 - d0 <= 8, `${r.no} link time ${a1 - d0} min`); // late-night holds reach 6 min
    }
  }
});

test('dataset: a full lap is about an hour; the morning peak is the busiest', () => {
  const lapIn = ds.link.inner.reduce((a, b) => a + b, 0);
  assert.ok(lapIn >= 55 && lapIn <= 66, `inner lap ${lapIn} min`);
  const pk = ds.profile.reduce((a, b) => (b[1] > a[1] ? b : a));
  assert.ok(pk[0] >= 7 * 60 && pk[0] <= 9 * 60, 'peak in the morning');
  assert.equal(ds.profile[ds.profile.length - 1][1], 0, 'line empty after the last train');
});
