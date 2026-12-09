// node --test test/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../src/geometry.js';
import { prepare, buildFrame } from '../src/scene.js';
import { readFileSync } from 'node:fs';

const close = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

test('iso30 at 45° azimuth is a true isometric: plan axes at ±30°, equal foreshortening', () => {
  const P = G.makeProjector({ preset: 'iso30', azimuth: 45 * G.DEG, s: 1 });
  const o = P([0, 0, 0]), x = P([1, 0, 0]), y = P([0, 1, 0]), z = P([0, 0, 1]);
  const ang = (p) => Math.atan2(-(p[1] - o[1]), p[0] - o[0]) / G.DEG; // screen angle, y up
  close(ang(x), 30, 1e-6);
  close(ang(y), 150, 1e-6);
  close(ang(z), 90, 1e-6);
  const L = (p) => Math.hypot(p[0] - o[0], p[1] - o[1]);
  close(L(x), L(y), 1e-12);
  close(L(x), L(z), 1e-12); // all three axes equally foreshortened (√(2/3))
  close(L(x), Math.sqrt(2 / 3), 1e-12);
});

test('projection is linear (affine): midpoint of a segment projects to midpoint', () => {
  const P = G.makeProjector({ preset: 'iso30', azimuth: 0.37, s: 41, cx: 960, cy: 540 });
  const a = [3, -2, 5], b = [-7, 11, 0.5];
  const m = P(G.vlerp(a, b, 0.5)), pa = P(a), pb = P(b);
  for (let k = 0; k < 3; k++) close(m[k], (pa[k] + pb[k]) / 2, 1e-9);
});

test('depth: points nearer the viewer have smaller depth', () => {
  const P = G.makeProjector({ preset: 'iso30', azimuth: 30 * G.DEG });
  const far = P([0, 10, 0])[2], near = P([0, -10, 0])[2], high = P([0, 0, 10])[2], low = P([0, 0, 0])[2];
  assert.ok(near < far);
  assert.ok(high < low); // looking down: higher points are closer
});

test('plan45 oblique keeps verticals vertical and at true length', () => {
  const P = G.makeProjector({ preset: 'plan45', azimuth: 45 * G.DEG, s: 1 });
  const o = P([0, 0, 0]), z = P([0, 0, 1]);
  close(z[0], o[0]);
  close(o[1] - z[1], 1);
});

test('superellipse with n=2 is an ellipse', () => {
  const c = G.superellipse(3, 2, 2);
  for (let i = 0; i < 16; i++) {
    const [x, y] = c(i / 16);
    close((x / 3) ** 2 + (y / 2) ** 2, 1, 1e-12);
  }
});

test('ruled surface sampling: rulings join floor (z=0) to top (z=h), curve is closed', () => {
  const cell = G.buildCell({ c: [5, 5], r: [2, 1.5], h: 6, twist: 30 }, { flare: 1.3, exp: 2.5, noise: 0.05 }, 42);
  const N = 120;
  const { rulings, closed } = G.sampleRulings(cell, N);
  assert.equal(closed, true);
  assert.equal(rulings.length, N);
  for (const r of rulings) {
    assert.equal(r.a[2], 0);
    assert.equal(r.b[2], 6);
  }
  // every point on a ruling is a straight-line blend — the defining property of a ruled surface
  const r = rulings[17];
  const mid = G.vlerp(r.a, r.b, 0.5);
  const d1 = G.norm(G.sub(mid, r.a)), d2 = G.norm(G.sub(r.b, mid));
  close(G.dot(d1, d2), 1, 1e-12);
  // closing: the floor curve returns to its start
  const f0 = cell.floorCurve(0), f1 = cell.floorCurve(1);
  close(f0[0], f1[0], 1e-9);
  close(f0[1], f1[1], 1e-9);
});

test('twist rotates the top ring about the cell centre, floor stays put', () => {
  const cell = G.buildCell({ c: [0, 0], r: [2, 2], h: 4, twist: 0 }, { flare: 1, exp: 2, noise: 0 }, 1);
  const a = G.sampleRulings(cell, 8, 0).rulings, b = G.sampleRulings(cell, 8, Math.PI / 2).rulings;
  close(a[0].a[0], b[0].a[0]); // floor unchanged
  close(b[0].b[0], 0, 1e-12);   // top point (2,0) rotated 90° → (0,2)
  close(b[0].b[1], 2, 1e-12);
  // a twisted cylinder pinches: ruling midpoint is closer to the axis than the rim (hyperboloid)
  const m = G.vlerp(b[0].a, b[0].b, 0.5);
  assert.ok(Math.hypot(m[0], m[1]) < 2);
});

test('gap produces an open ribbon with N+1 rulings', () => {
  const cell = G.buildCell({ c: [0, 0], r: [2, 2], h: 4, twist: 10, gap: [0.2, 0.3] }, { flare: 1.2, exp: 2 }, 3);
  const { rulings, closed } = G.sampleRulings(cell, 50);
  assert.equal(closed, false);
  assert.equal(rulings.length, 51);
  close(rulings[0].t, 0.3);
  close(rulings[50].t, 0.2, 1e-9);
});

test('frames are deterministic', () => {
  const data = JSON.parse(readFileSync(new URL('../data/cells.json', import.meta.url)));
  const p1 = prepare(data), p2 = prepare(data);
  assert.equal(buildFrame(p1, 200).svg, buildFrame(p2, 200).svg);
});

test('topScale scales the top ring about the cell centre, floor stays put', () => {
  const cell = G.buildCell({ c: [3, 4], r: [2, 2], h: 4, twist: 0 }, { flare: 1, exp: 2, noise: 0 }, 1);
  const a = G.sampleRulings(cell, 8, 0).rulings, b = G.sampleRulings({ ...cell, topScale: 1.5 }, 8, 0).rulings;
  close(a[0].a[0], b[0].a[0]);
  close(b[0].b[0] - 3, (a[0].b[0] - 3) * 1.5, 1e-12);
});
