// node --test : the dataset, the parsers and the researched Stage 6 status
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as D from '../src/data.js';

const ds = JSON.parse(readFileSync(new URL('../data/ccl.json', import.meta.url), 'utf8'));

test('station codes are in LTA order: CC1 to CC17, CC19 to CC34 (no CC18)', () => {
  const want = [...Array.from({ length: 17 }, (_, i) => `CC${i + 1}`), ...Array.from({ length: 16 }, (_, i) => `CC${i + 19}`)];
  assert.deepEqual(D.STATIONS.map((s) => s.code), want);
  assert.deepEqual(ds.stations.map((s) => s.code), want);
  assert.equal(ds.stations.length, 33);
  // the Circle Line Extension kept its old codes as legacy
  assert.equal(ds.stations.find((s) => s.code === 'CC33').legacy, 'CE2');
  assert.equal(ds.stations.find((s) => s.code === 'CC34').legacy, 'CE1');
});

test('topology: a 30-station loop with the Dhoby Ghaut stub joining at Promenade', () => {
  assert.equal(ds.loop.length, 30);
  assert.equal(ds.loop[0], 'CC4');
  assert.deepEqual(ds.loop.slice(-5), ['CC30', 'CC31', 'CC32', 'CC33', 'CC34']);
  assert.deepEqual(ds.spur, ['CC1', 'CC2', 'CC3', 'CC4']);
  assert.equal(ds.link.length, 30);
  assert.equal(ds.link.at(-1).from, 'CC34');
  assert.equal(ds.link.at(-1).to, 'CC4'); // the loop is closed
  for (const l of ds.link) assert.ok(l.min >= 1 && l.min <= 6, `${l.from}>${l.to} ${l.min}`);
});

test('Stage 6 status matches the research: open since 12 July 2026', () => {
  assert.equal(D.STAGE6.status, 'open');
  assert.equal(ds.stage6.status, 'open');
  assert.equal(ds.stage6.opened, '2026-07-12');
  assert.deepEqual(ds.stage6.stations, ['CC30', 'CC31', 'CC32']);
  // the LTA release fetched by scripts/fetch-data.mjs states the date and the depths
  const v = ds.stage6.verified;
  assert.ok(v.some((c) => /12 July 2026/.test(c.opensOn || '')), 'LTA text with the opening date');
  assert.deepEqual(v[0].depths, [20, 28, 30]);
  assert.deepEqual(ds.stations.filter((s) => s.stage === 'S6').map((s) => s.depthM), [20, 28, 30]);
  // Stage 6 stations have first and last trains in the published timings (they run)
  for (const c of ['CC30', 'CC31', 'CC32']) {
    const s = ds.stations.find((x) => x.code === c);
    assert.ok(s.first.acw && s.first.cw && s.last.acw && s.last.cw, c);
  }
});

test('ridership is positive where present, and absent only for the new Stage 6 stations', () => {
  for (const s of ds.stations) {
    if (s.riders != null) {
      assert.ok(Number.isInteger(s.riders) && s.riders > 0, s.code);
      assert.equal(s.ridersPeriod, 'June 2024', s.code);
    }
  }
  assert.deepEqual(ds.stations.filter((s) => s.riders == null).map((s) => s.code), ['CC30', 'CC31', 'CC32']);
});

test('coordinates are in Singapore and Chinese names are present', () => {
  for (const s of ds.stations) {
    assert.ok(s.lat > 1.2 && s.lat < 1.48 && s.lon > 103.6 && s.lon < 104.1, s.code);
    assert.ok(s.zh && /^[一-鿿]+$/.test(s.zh), `${s.code} ${s.zh}`);
  }
});

test('toMin counts 00:00 to 02:59 as the same service day', () => {
  assert.equal(D.toMin('05:16'), 316);
  assert.equal(D.toMin('00:40'), 1480);
  assert.equal(D.fmt(1480), '00:40');
});

test('parseTimingPage reads the Circle Line table and its direction marks', () => {
  const html = `<div class="line line-mrt-dark ccl">Circle Line <span class="sr-only">(SMRT Trains)</span></div><table id="cc" class="table"><thead><tr><th class="first-header">Mon&ndash;Sat</th><th class="first-header">Sun &amp; PH</th><th class="last-header">Daily</th></tr></thead>
  <tr><td class="destination"><div><span class="ccl-acw"></span>Anticlockwise Loop</div></td><td class="timing">05:49</td><td class="timing">06:14</td><td class="timing">&ndash;</td></tr>
  <tr><td class="destination"><div><span class="ccl-cw"></span>Marina Bay</div></td><td class="timing">&ndash;</td><td class="timing">&ndash;</td><td class="timing">22:57</td></tr></table>`;
  const t = D.parseTimingPage(html);
  assert.deepEqual(t.headers, ['Mon-Sat', 'Sun & PH', 'Daily']);
  assert.deepEqual(t.rows[0], { dir: 'acw', dest: 'Anticlockwise Loop', first: { weekday: '05:49', sat: '05:49', sun: '06:14' }, last: null });
  assert.equal(t.rows[1].dir, 'cw');
  assert.equal(t.rows[1].last, '22:57');
});

test('parseInfoboxRidership reads the infobox figure', () => {
  const r = D.parseInfoboxRidership('| passengers = 51,738 per day<ref>{{cite web |title=Land Transport DataMall}}</ref>\n| pass_year = June 2024\n');
  assert.equal(r.perDay, 51738);
  assert.equal(r.period, 'June 2024');
  assert.equal(D.parseInfoboxRidership('| passengers = \n').perDay, null);
});
