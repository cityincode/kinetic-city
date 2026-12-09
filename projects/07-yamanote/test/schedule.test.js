// node --test : the schedule model (positions, index, fallback model) and the scene's rules
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { positionAt, makeIndex, modelRuns, MODEL_HEADWAYS, DWELL } from '../src/schedule.js';
import { inService } from '../src/data.js';
import { prepare, buildFrame, FRAMES, minuteAt, PALETTE } from '../src/scene.js';

const ds = JSON.parse(readFileSync(new URL('../data/yamanote.json', import.meta.url), 'utf8'));
const run = { no: 'T', dir: 'inner', stops: [[0, 600, 600], [1, 602, 602], [2, 605, 606], [3, 608, 608]] };

test('positionAt: off the line before departure and after the last arrival', () => {
  assert.equal(positionAt(run, 599), null);
  assert.equal(positionAt(run, 608.5), null);
  assert.deepEqual(positionAt(run, 600 - DWELL / 2), { a: 0, b: 0, f: 0, dwell: true, k: 0 });
});

test('positionAt: moves between stations and dwells before each departure', () => {
  const p = positionAt(run, 601);
  assert.equal(p.a, 0);
  assert.equal(p.b, 1);
  assert.ok(p.f > 0.5 && p.f < 0.7);
  const d = positionAt(run, 602 - DWELL / 2);
  assert.equal(d.dwell, true);
  assert.equal(d.a, 1);
  // a published arrival (着) is used when it differs from the departure
  const q = positionAt(run, 605.5);
  assert.equal(q.dwell, true);
  assert.equal(q.a, 2);
  // progress is monotonic
  let last = -1;
  for (let t = 600; t < 602 - DWELL; t += 0.1) {
    const f = positionAt(run, t).f;
    assert.ok(f >= last);
    last = f;
  }
});

test('makeIndex.active equals a brute-force scan', () => {
  const idx = makeIndex(ds.runs);
  for (const t of [270, 300, 465, 720, 1100, 1440, 1500, 1520]) {
    const got = idx.active(t - 3, t).sort((a, b) => a - b);
    const want = ds.runs.map((r, i) => [r, i]).filter(([r]) => r.stops[0][2] - DWELL <= t && r.stops[r.stops.length - 1][1] >= t - 3).map(([, i]) => i);
    assert.deepEqual(got, want, `t=${t}`);
  }
});

test('inService: nothing before the first train or after the last', () => {
  assert.equal(inService(ds.runs, ds.summary.firstMin - 1), 0);
  assert.equal(inService(ds.runs, ds.summary.lastMin + 1), 0);
  assert.ok(inService(ds.runs, 8 * 60) >= 30, 'morning peak is busy');
});

test('fallback model: full laps, both directions, published-style headways', () => {
  const link = { inner: new Array(30).fill(2), outer: new Array(30).fill(2) };
  const runs = modelRuns({ link });
  assert.ok(runs.every((r) => r.model && r.stops.length === 31));
  for (const dir of ['inner', 'outer']) {
    const deps = runs.filter((r) => r.dir === dir).map((r) => r.stops[0][2]);
    assert.equal(runs.find((r) => r.dir === dir).stops[0][0], 23, 'starts at Osaki');
    const peak = deps.filter((t) => t >= 7 * 60 && t < 9.5 * 60);
    const midday = deps.filter((t) => t >= 11 * 60 && t < 15 * 60);
    assert.ok(peak.length / 2.5 > midday.length / 4, 'peak denser than midday');
    assert.ok(deps[0] >= MODEL_HEADWAYS[0][0]);
  }
  const r = runs[0];
  assert.equal(r.stops[30][2] - r.stops[0][2], 60, 'a lap is an hour');
});

test('scene: frames are deterministic and the clock covers the service day', () => {
  const prep = prepare(ds);
  const a = buildFrame(prep, 123).svg, b = buildFrame(prep, 123).svg;
  assert.equal(a, b);
  assert.ok(minuteAt(prep, 0) < ds.summary.firstMin);
  assert.ok(minuteAt(prep, FRAMES - 1) > ds.summary.lastMin);
  assert.equal(buildFrame(prep, FRAMES - 1).live, 0, 'still after the last train');
});

// house rule: no orange, amber, salmon, ochre or orange-leaning yellow, anywhere
const hue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return { h: 0, s: 0 };
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: d / mx };
};
test('scene: no orange-family colour and no em dash in any frame', () => {
  const prep = prepare(ds);
  for (const fr of [40, 150, 300, 440]) {
    const svg = buildFrame(prep, fr).svg + buildFrame(prep, fr, { mode: 'print', W: 2376, H: 3364 }).svg;
    assert.ok(!svg.includes('\u2014'), 'no em dash');
    for (const hex of new Set(svg.match(/#[0-9a-fA-F]{6}\b/g))) {
      const { h, s } = hue(hex);
      assert.ok(!(s > 0.25 && h >= 10 && h <= 65), `orange-family colour ${hex}`);
    }
  }
  for (const hex of Object.values(PALETTE)) assert.ok(!(hue(hex).s > 0.25 && hue(hex).h >= 10 && hue(hex).h <= 65));
});
