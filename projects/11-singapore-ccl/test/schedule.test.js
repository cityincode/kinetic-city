// node --test : the modelled service and the video's time window
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildService, positionAt, headway, departures } from '../src/schedule.js';
import { TL, FRAMES, FPS, frameState, layout, buildPaths } from '../src/scene.js';

const ds = JSON.parse(readFileSync(new URL('../data/ccl.json', import.meta.url), 'utf8'));
const runs = buildService(ds);
const st = Object.fromEntries(ds.stations.map((s) => [s.code, s]));

test('the video covers the whole service day, first train to last, in 15 s', () => {
  assert.equal(FRAMES / FPS, 15);
  assert.ok(TL.t0 <= ds.summary.firstMin, 'day starts before the first train');
  assert.ok(TL.t1 >= ds.summary.lastMin, 'day ends after the last train');
  assert.equal(frameState(0).phase, 'gap');
  assert.equal(frameState(TL.gapEnd).phase, 'close');
  assert.equal(frameState(TL.closeEnd).t, TL.t0);
  assert.equal(frameState(FRAMES - 1).phase, 'still');
  let prev = -1;
  for (let f = TL.closeEnd; f < TL.dayEnd; f++) {
    const t = frameState(f).t;
    assert.ok(t > prev);
    prev = t;
  }
});

test('modelled loop trains stop at a station only inside its real first and last train', () => {
  for (const r of runs.filter((x) => x.kind === 'loop')) {
    for (const [c, , dep] of r.times) {
      const s = st[c];
      assert.ok(dep >= s.first[r.dir] - 0.01 && dep <= s.last[r.dir] + 0.01, `${c} ${r.dir} ${dep}`);
    }
  }
});

test('no train runs outside the service window', () => {
  const deps = departures(runs);
  assert.ok(deps.length > 10000);
  assert.ok(deps[0][0] >= ds.summary.firstMin - 0.01);
  assert.ok(deps.at(-1)[0] <= ds.summary.lastMin + 0.01);
  assert.equal(runs.filter((r) => positionAt(r, TL.t0)).length, 0);
  assert.equal(runs.filter((r) => positionAt(r, TL.t1)).length, 0);
});

test('headways follow the published figures', () => {
  assert.equal(headway(8 * 60, ds.service, 'loop'), 2);
  assert.equal(headway(8 * 60, ds.service, 'spur'), 4);
  assert.equal(headway(14 * 60, ds.service, 'loop'), 5.5);
});

test('one magenta train set, followed lap after lap, through Stage 6', () => {
  const hero = runs.filter((r) => r.hero);
  assert.ok(hero.length >= 8, `${hero.length} laps`);
  assert.ok(hero.every((r) => r.kind === 'loop' && r.dir === 'acw'));
  assert.ok(hero[0].times.some(([c]) => c === 'CC30'));
});

test('the drawing closes the loop: every loop link has a path, Stage 6 flagged', () => {
  const L = layout(ds);
  const P = buildPaths(ds, L);
  for (const l of ds.link) {
    assert.ok(P[`${l.from}>${l.to}`], `${l.from}>${l.to}`);
    assert.ok(P[`${l.to}>${l.from}`], `${l.to}>${l.from}`);
  }
  const s6 = Object.entries(P).filter(([, p]) => p.s6).map(([k]) => k).sort();
  assert.deepEqual(s6, ['CC29>CC30', 'CC30>CC29', 'CC30>CC31', 'CC31>CC30', 'CC31>CC32', 'CC32>CC31', 'CC32>CC33', 'CC33>CC32']);
  // Stage 6 stations at their real depth: 20 m = 6 storeys (LTA)
  assert.ok(L.CC30.z > L.CC31.z && L.CC31.z > L.CC32.z && L.CC30.z < 0);
});
