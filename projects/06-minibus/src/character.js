// The CH. 06 minibus: one chubby, rounded green-minibus character of our own design.
// One spec, two emitters: toLottie() for assets/minibus.json (lottie-web) and toJSX() for
// jsx/Minibus_Build.jsx (After Effects shape layers, re-export with Bodymovin).
//
// Canvas 400 x 300, 30 fps, 120 frames, two segments (comp markers):
//   drive  0..59   bob x4, wheels turn x2, blink at 40, two little puffs
//   sleep 60..119  eyes shut, slow breath, wheels still
// The roof is cyan (house accent) instead of real-life green; no orange anywhere.

export const W = 400, H = 300, FPS = 30, FRAMES = 120, LOOP = 60;

const isKeyed = (v) => v != null && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.keys);
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
export const COL = {
  night: '#0E1A2B',
  body: '#FBFAF6',      // a touch lighter than the paper ground so the body reads as a shape
  cyan: '#29C4D6',
  glass: '#CDEFF3',     // cyan pastel
  magenta: '#E2367A',
  blush: '#F6C3D7',     // magenta pastel
  puff: '#CFBDFF',      // violet pastel
  shade: '#0E1A2B',
};

// ---------------------------------------------------------------- shapes
// group: { name, items: [{rect|ellipse|path}], fill, stroke, sw, opacity, tr: {a, p, s, o} (static or keyed) }
// keyed value: { keys: [[frame, value, 'hold'?], ...] }
const g = (name, items, style = {}, tr = {}) => ({ name, items, ...style, tr });
const rect = (cx, cy, w, h, r) => ({ type: 'rect', p: [cx, cy], s: [w, h], r });
const ellipse = (cx, cy, w, h) => ({ type: 'ellipse', p: [cx, cy], s: [w, h] });
const path = (v, i, o, closed = false) => ({ type: 'path', v, i: i || v.map(() => [0, 0]), o: o || v.map(() => [0, 0]), closed });

const BODY_CX = 200, BODY_CY = 160, BODY_W = 290, BODY_H = 150, BODY_R = 60;
const BASE_Y = BODY_CY + BODY_H / 2; // 235, the body's bottom, used as the breathing anchor
const WHEELS = [[126, 240], [274, 240]];
const EYES = [[268, 192], [312, 192]];

// keyframe helpers
const bob = () => {
  const k = [];
  for (let t = 0; t < LOOP; t += 15) k.push([t, [0, 0]], [t + 7.5, [0, -5]]);
  k.push([LOOP, [0, 0], 'hold']);
  return { keys: k };
};
const breath = { keys: [[0, [100, 100], 'hold'], [LOOP, [100, 100]], [LOOP + 30, [101.5, 97]], [FRAMES - 1, [100, 100]]] };
const blink = { keys: [[0, [100, 100]], [38, [100, 100]], [41, [100, 8]], [44, [100, 100]], [LOOP - 1, [100, 100], 'hold'], [LOOP, [110, 8], 'hold']] };
const spin = { keys: [[0, 0], [LOOP, 720, 'hold'], [FRAMES - 1, 720]] };
const puffKeys = (t0) => ({
  p: { keys: [[0, [62, 226], 'hold'], [t0, [62, 226]], [t0 + 26, [30, 196], 'hold']] },
  s: { keys: [[0, [30, 30], 'hold'], [t0, [30, 30]], [t0 + 26, [110, 110], 'hold']] },
  o: { keys: [[0, 0, 'hold'], [t0, 85], [t0 + 26, 0, 'hold']] },
});

export function spec() {
  const layers = [];
  // topmost first (Lottie and AE both list the top layer first)
  layers.push({
    name: 'face', parent: 'body',
    groups: [
      ...EYES.map(([x, y], k) => g(`eye ${k + 1}`, [ellipse(x - 3, y - 6, 6, 6), ellipse(x, y, 17, 23)],
        { fill: COL.night, glint: COL.body }, { a: [x, y], p: [x, y], s: blink })),
      g('smile', [path([[283, 209], [297, 209]], [[0, 0], [-5, 7]], [[5, 7], [0, 0]])], { stroke: COL.night, sw: 4 }),
      g('blush', [ellipse(250, 214, 20, 10), ellipse(330, 214, 16, 10)], { fill: COL.blush }),
    ],
  });
  layers.push({
    name: 'wheel front', anchor: WHEELS[1], r: spin,
    groups: [wheel(...WHEELS[1])],
  });
  layers.push({
    name: 'wheel back', anchor: WHEELS[0], r: spin,
    groups: [wheel(...WHEELS[0])],
  });
  layers.push({
    name: 'body', p: bob(), anchor: [BODY_CX, BASE_Y], s: breath,
    groups: [
      g('route 1', [path([[293, 94], [301, 89], [301, 108]])], { stroke: COL.night, sw: 5 }),
      g('outline', [rect(BODY_CX, BODY_CY, BODY_W, BODY_H, BODY_R)], { stroke: COL.night, sw: 6 }),
      g('windows', [rect(120, 138, 62, 38, 14), rect(192, 138, 62, 38, 14), rect(262, 138, 56, 38, 16)], { fill: COL.glass, stroke: COL.night, sw: 4 }),
      g('tail light', [rect(67, 172, 8, 24, 4)], { fill: COL.magenta }),
      g('roof', [capPath(112)], { fill: COL.cyan }),
      g('body', [rect(BODY_CX, BODY_CY, BODY_W, BODY_H, BODY_R)], { fill: COL.body }),
    ],
  });
  for (const [k, t0] of [[1, 2], [2, 32]]) {
    const pk = puffKeys(t0);
    layers.push({ name: `puff ${k}`, groups: [g('puff', [ellipse(0, 0, 30, 26)], { fill: COL.puff }, { p: pk.p, s: pk.s, o: pk.o })] });
  }
  layers.push({ name: 'shadow', groups: [g('shadow', [ellipse(BODY_CX, 268, 250, 14)], { fill: COL.shade, opacity: 10 })] });
  return layers;
}

// The part of the body's rounded rectangle above y = yCut, as a closed bezier path
// (cubic arcs, k = 4/3 tan(d/4)), so the cyan roof follows the body's corners exactly.
function capPath(yCut) {
  const x0 = BODY_CX - BODY_W / 2, x1 = BODY_CX + BODY_W / 2, top = BODY_CY - BODY_H / 2, R = BODY_R;
  const cy = top + R, dy = yCut - cy;
  const d = Math.PI / 2 - Math.asin(Math.min(1, Math.abs(dy) / R)); // sweep of each arc
  const k = (4 / 3) * Math.tan(d / 4) * R;
  const lc = [x0 + R, cy], rc = [x1 - R, cy];
  const pl = [lc[0] - Math.sqrt(R * R - dy * dy), yCut];
  const pr = [rc[0] + Math.sqrt(R * R - dy * dy), yCut];
  const tl = [lc[0], top], tr = [rc[0], top];
  // tangent directions: at pl moving up/right along the circle = perpendicular to radius
  const rl = [pl[0] - lc[0], pl[1] - lc[1]].map((x) => x / R);
  const outL = [-rl[1] * k, rl[0] * k];   // radius turned 90 deg: up and to the right
  const rr = [pr[0] - rc[0], pr[1] - rc[1]].map((x) => x / R);
  const inR = [rr[1] * k, -rr[0] * k];    // back along the arc: up and to the left
  const r2 = (v) => v.map((x) => +x.toFixed(2));
  return path(
    [pl, tl, tr, pr].map(r2),
    [[0, 0], [-k, 0], [0, 0], inR].map(r2),
    [outL, [0, 0], [k, 0], [0, 0]].map(r2),
    true,
  );
}

function wheel(x, y) {
  return g('wheel', [ellipse(x + 13, y, 7, 7), ellipse(x, y, 16, 16), ellipse(x, y, 48, 48)], { fill: COL.night, hub: COL.body, spoke: COL.cyan });
}

// per-item fills for groups with mixed colours (eyes: glint; wheels: hub + spoke dot)
function itemFill(group, idx) {
  if (group.glint && idx === 0) return group.glint;
  if (group.hub && idx === 1) return group.hub;
  if (group.spoke && idx === 0) return group.spoke;
  return null;
}

// ---------------------------------------------------------------- Lottie
const EASE = { i: { x: [0.45], y: [1] }, o: { x: [0.55], y: [0] } };
const LIN = { i: { x: [1], y: [1] }, o: { x: [0], y: [0] } };
function lprop(v, dims, linear = false) {
  if (isKeyed(v)) {
    return {
      a: 1,
      k: v.keys.map(([t, val, hold], j) => {
        const s = Array.isArray(val) ? val.slice(0, dims) : [val];
        const k = { t, s };
        if (j === v.keys.length - 1) return k;
        if (hold) k.h = 1; else Object.assign(k, linear ? LIN : EASE);
        return k;
      }),
    };
  }
  return { a: 0, k: v };
}
const pad3 = (v) => (v && v.keys ? { keys: v.keys.map(([t, x, h]) => [t, [...x, 0], h]) } : [...v, 0]);
const pad3s = (v) => (v && v.keys ? { keys: v.keys.map(([t, x, h]) => [t, [...x, 100], h]) } : [...v, 100]);

function lshape(it) {
  if (it.type === 'rect') return { ty: 'rc', d: 1, p: { a: 0, k: it.p }, s: { a: 0, k: it.s }, r: { a: 0, k: it.r }, nm: 'rect' };
  if (it.type === 'ellipse') return { ty: 'el', d: 1, p: { a: 0, k: it.p }, s: { a: 0, k: it.s }, nm: 'ellipse' };
  return { ty: 'sh', d: 1, ks: { a: 0, k: { i: it.i, o: it.o, v: it.v, c: it.closed } }, nm: 'path' };
}
const lfill = (c, o = 100) => ({ ty: 'fl', c: { a: 0, k: [...hex(c), 1] }, o: { a: 0, k: o }, r: 1, nm: 'fill' });
const lstroke = (c, w) => ({ ty: 'st', c: { a: 0, k: [...hex(c), 1] }, o: { a: 0, k: 100 }, w: { a: 0, k: w }, lc: 2, lj: 2, nm: 'stroke' });
const ltr = (tr = {}) => ({
  ty: 'tr',
  p: lprop(tr.p || [0, 0], 2), a: lprop(tr.a || [0, 0], 2), s: lprop(tr.s || [100, 100], 2),
  r: { a: 0, k: 0 }, o: lprop(tr.o ?? 100, 1), sk: { a: 0, k: 0 }, sa: { a: 0, k: 0 }, nm: 'transform',
});

function lgroup(grp) {
  // items with their own colour become sub-groups so one group can mix colours
  const it = [];
  grp.items.forEach((item, idx) => {
    const own = itemFill(grp, idx);
    if (own) it.push({ ty: 'gr', nm: `${grp.name} detail`, it: [lshape(item), lfill(own), ltr()] });
  });
  const plain = grp.items.filter((_, idx) => !itemFill(grp, idx)).map(lshape);
  it.push(...plain);
  if (grp.stroke) it.push(lstroke(grp.stroke, grp.sw));
  if (grp.fill) it.push(lfill(grp.fill, grp.opacity ?? 100));
  it.push(ltr(grp.tr));
  return { ty: 'gr', nm: grp.name, it };
}

export function toLottie() {
  const layers = spec();
  const index = Object.fromEntries(layers.map((l, i) => [l.name, i + 1]));
  return {
    v: '5.7.4', fr: FPS, ip: 0, op: FRAMES, w: W, h: H, nm: 'kinetic-city minibus', ddd: 0, assets: [],
    markers: [{ tm: 0, cm: 'drive', dr: LOOP }, { tm: LOOP, cm: 'sleep', dr: FRAMES - LOOP }],
    layers: layers.map((l, i) => {
      const a = l.anchor || [0, 0];
      const out = {
        ddd: 0, ind: i + 1, ty: 4, nm: l.name, sr: 1, ao: 0, ip: 0, op: FRAMES, st: 0, bm: 0,
        ks: {
          o: { a: 0, k: 100 },
          r: lprop(l.r ?? 0, 1, true),
          p: l.p ? lprop(addOffset(l.p, a), 3) : { a: 0, k: [...a, 0] },
          a: { a: 0, k: [...a, 0] },
          s: lprop(l.s ? pad3s(l.s) : [100, 100, 100], 3),
        },
        shapes: l.groups.map(lgroup),
      };
      if (l.parent) out.parent = index[l.parent];
      return out;
    }),
  };
}
// a layer's animated "p" is an offset from its anchor; Lottie wants absolute positions
function addOffset(v, a) {
  return { keys: v.keys.map(([t, x, h]) => [t, [a[0] + x[0], a[1] + x[1], 0], h]) };
}

// ---------------------------------------------------------------- After Effects
// Plain ExtendScript (ES3): no let/const/arrow functions. Keys are linear or hold; ease in AE.
export function toJSX() {
  const layers = spec();
  const L = [];
  const q = (v) => JSON.stringify(v);
  const rgb = (c) => q(hex(c).map((x) => +x.toFixed(4)));
  L.push(`// Minibus_Build.jsx: KINETIC CITY CH. 06 / MINIBUS
// Builds the minibus character as native shape layers in a new comp, so it can be polished
// by hand in After Effects and re-exported to Lottie with Bodymovin.
// GENERATED by scripts/build-lottie.mjs from src/character.js (the same spec as
// assets/minibus.json). Edit the spec and rebuild rather than this file.
// Written without access to After Effects: plain ExtendScript, linear and hold keys only.
// Run: File > Scripts > Run Script File... (AE 2020 or later).
(function () {
  app.beginUndoGroup("Build KINETIC CITY minibus");
  var FPS = ${FPS};
  var comp = app.project.items.addComp("MINIBUS_char", ${W}, ${H}, 1, ${FRAMES} / FPS, FPS);
  comp.bgColor = ${rgb('#EDEAE2')};
  try {
    comp.markerProperty.setValueAtTime(0, new MarkerValue("drive"));
    comp.markerProperty.setValueAtTime(${LOOP} / FPS, new MarkerValue("sleep"));
  } catch (e) {}

  function vec(group) { return group.property("ADBE Vectors Group"); }
  function addGroup(contents, name) {
    var grp = contents.addProperty("ADBE Vector Group");
    grp.name = name;
    return grp;
  }
  function addRect(c, p, s, r) {
    var it = c.addProperty("ADBE Vector Shape - Rect");
    it.property("ADBE Vector Rect Position").setValue(p);
    it.property("ADBE Vector Rect Size").setValue(s);
    it.property("ADBE Vector Rect Roundness").setValue(r);
  }
  function addEllipse(c, p, s) {
    var it = c.addProperty("ADBE Vector Shape - Ellipse");
    it.property("ADBE Vector Ellipse Position").setValue(p);
    it.property("ADBE Vector Ellipse Size").setValue(s);
  }
  function addPath(c, v, inT, outT, closed) {
    var it = c.addProperty("ADBE Vector Shape - Group");
    var sh = new Shape();
    sh.vertices = v; sh.inTangents = inT; sh.outTangents = outT; sh.closed = closed;
    it.property("ADBE Vector Shape").setValue(sh);
  }
  function addFill(c, rgb, opacity) {
    var f = c.addProperty("ADBE Vector Graphic - Fill");
    f.property("ADBE Vector Fill Color").setValue(rgb);
    f.property("ADBE Vector Fill Opacity").setValue(opacity);
  }
  function addStroke(c, rgb, w) {
    var s = c.addProperty("ADBE Vector Graphic - Stroke");
    s.property("ADBE Vector Stroke Color").setValue(rgb);
    s.property("ADBE Vector Stroke Width").setValue(w);
    s.property("ADBE Vector Stroke Line Cap").setValue(2);  // round
    s.property("ADBE Vector Stroke Line Join").setValue(2); // round
  }
  // keys: [[frame, value, hold], ...]
  function keyed(prop, keys) {
    for (var i = 0; i < keys.length; i++) prop.setValueAtTime(keys[i][0] / FPS, keys[i][1]);
    for (var j = 0; j < keys.length; j++) {
      if (keys[j][2]) prop.setInterpolationTypeAtKey(j + 1, KeyframeInterpolationType.HOLD);
    }
  }
  var byName = {};
`);
  // AE adds each new layer on top, so build bottom-up
  for (const l of [...layers].reverse()) {
    const a = l.anchor || [0, 0];
    const v = varName(l.name);
    L.push(`  // ---- ${l.name}`);
    L.push(`  var ${v} = comp.layers.addShape();`);
    L.push(`  ${v}.name = ${q(l.name)};`);
    L.push(`  byName[${q(l.name)}] = ${v};`);
    L.push(`  ${v}.property("ADBE Transform Group").property("ADBE Anchor Point").setValue(${q(a)});`);
    if (l.p) L.push(`  keyed(${v}.property("ADBE Transform Group").property("ADBE Position"), ${q(l.p.keys.map(([t, x, h]) => [t, [a[0] + x[0], a[1] + x[1]], h ? 1 : 0]))});`);
    else L.push(`  ${v}.property("ADBE Transform Group").property("ADBE Position").setValue(${q(a)});`);
    if (l.s) L.push(`  keyed(${v}.property("ADBE Transform Group").property("ADBE Scale"), ${q(l.s.keys.map(([t, x, h]) => [t, x, h ? 1 : 0]))});`);
    if (l.r) L.push(`  keyed(${v}.property("ADBE Transform Group").property("ADBE Rotate Z"), ${q(l.r.keys.map(([t, x, h]) => [t, x, h ? 1 : 0]))});`);
    L.push(`  (function (contents) {`);
    // AE also stacks new groups on top: add in reverse so the first group ends on top
    for (const grp of [...l.groups].reverse()) {
      L.push(`    var g = addGroup(contents, ${q(grp.name)});`);
      // detail items with their own colour: nested groups
      grp.items.forEach((item, idx) => {
        const own = itemFill(grp, idx);
        if (!own) return;
        L.push(`    (function () { var d = addGroup(vec(g), ${q(grp.name + ' detail')}); ${jsxShape('vec(d)', item)} addFill(vec(d), ${rgb(own)}, 100); })();`);
      });
      grp.items.forEach((item, idx) => { if (!itemFill(grp, idx)) L.push(`    ${jsxShape('vec(g)', item)}`); });
      if (grp.stroke) L.push(`    addStroke(vec(g), ${rgb(grp.stroke)}, ${grp.sw});`);
      if (grp.fill) L.push(`    addFill(vec(g), ${rgb(grp.fill)}, ${grp.opacity ?? 100});`);
      const tr = grp.tr || {};
      const T = 'g.property("ADBE Vector Transform Group")';
      if (tr.a) L.push(`    ${T}.property("ADBE Vector Anchor").setValue(${q(tr.a)});`);
      for (const [k, name] of [['p', 'ADBE Vector Position'], ['s', 'ADBE Vector Scale'], ['o', 'ADBE Vector Group Opacity']]) {
        if (tr[k] == null) continue;
        if (isKeyed(tr[k])) L.push(`    keyed(${T}.property("${name}"), ${q(tr[k].keys.map(([t, x, h]) => [t, x, h ? 1 : 0]))});`);
        else L.push(`    ${T}.property("${name}").setValue(${q(tr[k])});`);
      }
    }
    L.push(`  })(${v}.property("ADBE Root Vectors Group"));`);
  }
  for (const l of layers) if (l.parent) L.push(`  byName[${q(l.name)}].parent = byName[${q(l.parent)}];`);
  L.push(`  comp.openInViewer();
  app.endUndoGroup();
})();
`);
  return L.join('\n');
}
const varName = (n) => 'L_' + n.replace(/\W+/g, '_');
function jsxShape(c, it) {
  const q = (v) => JSON.stringify(v);
  if (it.type === 'rect') return `addRect(${c}, ${q(it.p)}, ${q(it.s)}, ${it.r});`;
  if (it.type === 'ellipse') return `addEllipse(${c}, ${q(it.p)}, ${q(it.s)});`;
  return `addPath(${c}, ${q(it.v)}, ${q(it.i)}, ${q(it.o)}, ${it.closed});`;
}
