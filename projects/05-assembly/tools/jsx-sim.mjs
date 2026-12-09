#!/usr/bin/env node
// jsx-sim.mjs -- dry-runs Superstructure_Assemble.jsx in Node against a STUBBED
// After Effects object model (and the real file system), because AE is not
// available on the build machine.
//
//   node tools/jsx-sim.mjs [--root <repo root or mock root>]
//
// What this proves:  the script's own logic runs end to end -- includes resolve,
//   edit.json parses with SSJSON (compared against native JSON.parse), timeline
//   maths, manifest -> import -> placement, fallbacks (manifest -> mp4 ->
//   placeholder), transitions, titles, track null, undo group balance; every
//   generated AE expression parses as JavaScript; shard masks tile the frame.
// What it CANNOT prove: that AE accepts each matchName / value type. The stubs
//   accept anything. Those risks are listed in README "Known risks".
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import * as acorn from "acorn";
import { PROJECT_DIR, REPO_ROOT, parseArgs } from "./edit-lib.mjs";

const args = parseArgs(process.argv.slice(2));
const ROOT = path.resolve(args.root || REPO_ROOT);
const MAIN = path.join(PROJECT_DIR, "jsx", "Superstructure_Assemble.jsx");

// ---------------------------------------------------------------- includes
function inline(file) {
  return fs.readFileSync(file, "utf8").split(/\r?\n/).map((l) => {
    const m = /^\s*#include\s+["'](.+)["']/.exec(l);
    if (m) return inline(path.resolve(path.dirname(file), m[1]));
    return /^\s*#/.test(l) ? "" : l;
  }).join("\n");
}
const source = inline(MAIN);

// ---------------------------------------------------------------- recorders
const rec = { expressions: [], alerts: [], log: [], undo: 0, comps: [], items: [] };

// generic AE property/object stub: remembers children, values, keys
let uid = 0;
function makeNode(matchName, extra = {}) {
  const node = {
    __id: ++uid, matchName, name: matchName, children: [], named: {}, keys: [], _value: undefined,
    property(k) {
      if (typeof k === "number") {
        while (node.children.length < k) node.children.push(makeNode(`${matchName}#${node.children.length + 1}`));
        return node.children[k - 1];
      }
      const hit = node.children.find((c) => c.matchName === k || c.name === k);
      if (hit) return hit;
      if (!node.named[k]) node.named[k] = makeNode(k);
      return node.named[k];
    },
    addProperty(mn) { const c = makeNode(mn); node.children.push(c); return c; },
    get numProperties() { return node.children.length; },
    setValue(v) { node._value = v; },
    get value() { if (node._value === undefined) node._value = makeNode("value"); return node._value; },
    setValueAtTime(t, v) {
      if (typeof t !== "number" || Number.isNaN(t)) throw new Error(`setValueAtTime bad time on ${matchName}`);
      node.keys = node.keys.filter((k) => Math.abs(k.t - t) > 1e-9);
      node.keys.push({ t, v }); node.keys.sort((a, b) => a.t - b.t);
    },
    get numKeys() { return node.keys.length; },
    nearestKeyIndex(t) {
      let best = 1, d = Infinity;
      node.keys.forEach((k, i) => { if (Math.abs(k.t - t) < d) { d = Math.abs(k.t - t); best = i + 1; } });
      return best;
    },
    setInterpolationTypeAtKey(i) { if (i < 1 || i > node.keys.length) throw new Error(`interp key ${i} out of range on ${matchName}`); },
    setTemporalEaseAtKey(i, a, b) {
      if (i < 1 || i > node.keys.length) throw new Error(`ease key ${i} out of range on ${matchName}`);
      if (!Array.isArray(a) || !Array.isArray(b)) throw new Error("ease arrays required");
    },
    set expression(s) { rec.expressions.push({ on: matchName, src: s }); node._expr = s; },
    get expression() { return node._expr || ""; },
    moveToEnd() {}, moveToBeginning() {}, openInViewer() {},
  };
  // copy descriptors (not values) so getters/setters in `extra` stay live
  Object.defineProperties(node, Object.getOwnPropertyDescriptors(extra));
  return node;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
function probe(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height:format=duration", "-of", "json", file], { encoding: "utf8" });
  try { const j = JSON.parse(r.stdout); return { w: j.streams[0].width, h: j.streams[0].height, d: parseFloat(j.format.duration) }; }
  catch { return { w: 1920, h: 1080, d: 10 }; }
}

function makeLayer(comp, src, kind) {
  const dur = src && src.duration ? src.duration : comp.duration;
  const L = makeNode(kind, {
    kind, source: src || null, width: src ? src.width : comp.width, height: src ? src.height : comp.height,
    _start: 0, _in: 0, _out: dur, threeDLayer: false, parent: null,
    get startTime() { return L._start; },
    set startTime(t) { const d = t - L._start; L._start = t; L._in += d; L._out += d; },
    get inPoint() { return L._in; }, set inPoint(t) { L._in = t; },
    get outPoint() { return L._out; }, set outPoint(t) { L._out = t; },
  });
  comp.layerList.unshift(L); // AE adds on top
  return L;
}

function makeComp(name, w, h, par, dur, fps) {
  if (!(dur > 0)) throw new Error(`addComp ${name}: bad duration ${dur}`);
  const C = { name, width: w, height: h, duration: dur, frameRate: fps, layerList: [], parentFolder: null, openInViewer() {} };
  C.layers = {
    add: (item) => makeLayer(C, item, item && item.layerList ? "precomp" : "footage"),
    addSolid: (col, n, sw, sh, p, d) => { const l = makeLayer(C, { width: sw, height: sh, duration: d }, "solid"); l.name = n; return l; },
    addText: (t) => { const l = makeLayer(C, null, "text"); l.text = t; return l; },
    addNull: (d) => makeLayer(C, { width: 100, height: 100, duration: d || C.duration }, "null"),
    addCamera: (n, pt) => { const l = makeLayer(C, null, "camera"); l.name = n; return l; },
    addShape: () => makeLayer(C, null, "shape"),
  };
  rec.comps.push(C);
  return C;
}

class FolderItem { constructor(n) { this.name = n; this.parentFolder = null; } }
const items = [];
const project = {
  get numItems() { return items.length; },
  item: (i) => items[i - 1],
  items: {
    addComp: (...a) => { const c = makeComp(...a); items.push(c); return c; },
    addFolder: (n) => { const f = new FolderItem(n); items.push(f); return f; },
  },
  importFile(io) {
    const f = io.file.fsName;
    if (!fs.existsSync(f)) throw new Error(`importFile: missing ${f}`);
    let it;
    if (io.sequence) {
      const dir = path.dirname(f);
      const n = fs.readdirSync(dir).filter((x) => /\.png$/i.test(x)).length;
      const { w, h } = pngSize(f);
      it = { name: path.basename(dir), width: w, height: h, duration: n / 30, frameDuration: 1 / 30, mainSource: makeNode("mainSource"), seq: true, frames: n };
      if (!io.forceAlphabetical) throw new Error("sequence imported without forceAlphabetical");
    } else {
      const p = probe(f);
      it = { name: path.basename(f), width: p.w, height: p.h, duration: p.d, frameDuration: 1 / 30, mainSource: makeNode("mainSource") };
    }
    items.push(it); rec.items.push(it);
    return it;
  },
  renderQueue: { items: { add: (c) => ({ comp: c, applyTemplate() {}, outputModule: () => ({ applyTemplate() {}, file: null }) }) } },
};

// file system (ExtendScript File/Folder semantics, subset)
class FsBase {
  constructor(p) { this.fsName = path.resolve(String(p)); this.name = path.basename(this.fsName); }
  get parent() { return new Folder(path.dirname(this.fsName)); }
}
class File extends FsBase {
  get exists() { return fs.existsSync(this.fsName) && fs.statSync(this.fsName).isFile(); }
  open() { if (!this.exists) return false; this._buf = fs.readFileSync(this.fsName, "utf8"); return true; }
  read() { return this._buf; }
  close() {}
}
class Folder extends FsBase {
  get exists() { return fs.existsSync(this.fsName) && fs.statSync(this.fsName).isDirectory(); }
  getFiles(filter) {
    const all = fs.readdirSync(this.fsName).map((n) => {
      const p = path.join(this.fsName, n);
      return fs.statSync(p).isDirectory() ? new Folder(p) : new File(p);
    });
    return typeof filter === "function" ? all.filter(filter) : all;
  }
  create() { fs.mkdirSync(this.fsName, { recursive: true }); return true; }
  static selectDialog() { return null; }
}

// ScriptUI subset
const controls = [];
function control(type, text) {
  const c = { type, text: text || "", value: false, add: (t, b, tx) => control(t, tx), layout: { layout() {}, resize() {} } };
  controls.push(c);
  return c;
}
class Panel {}
class Window { constructor(t, title) { Object.assign(this, control("window", title)); } center() {} show() {} }

const enumProxy = (n) => new Proxy({}, { get: (_, k) => `${n}.${String(k)}` });
const ctx = {
  $: { fileName: MAIN, writeln: (s) => rec.log.push(String(s)) },
  app: {
    project, newProject() {},
    beginUndoGroup: () => { rec.undo++; }, endUndoGroup: () => { rec.undo--; },
    settings: { haveSetting: () => true, getSetting: () => ROOT, saveSetting() {} },
  },
  File, Folder, FolderItem, Panel, Window,
  ImportOptions: class { constructor(f) { this.file = f; this.sequence = false; this.forceAlphabetical = false; } canImportAs() { return true; } },
  KeyframeEase: class { constructor(s, i) { if (i < 0.1 || i > 100) throw new Error(`KeyframeEase influence ${i} out of 0.1..100`); this.speed = s; this.influence = i; } },
  Shape: class { constructor() { this.vertices = []; this.closed = false; } },
  MarkerValue: class { constructor(c) { this.comment = c; } },
  alert: (m) => rec.alerts.push(String(m)),
  PropertyValueType: enumProxy("PVT"), KeyframeInterpolationType: enumProxy("KIT"), AutoOrientType: enumProxy("AOT"),
  MaskMode: enumProxy("MaskMode"), ParagraphJustification: enumProxy("PJ"), ImportAsType: enumProxy("IAT"), AlphaMode: enumProxy("AM"),
};
vm.createContext(ctx);

// ---------------------------------------------------------------- run
let fail = 0;
const check = (ok, msg) => { console.log(`  ${ok ? "PASS" : "FAIL"}  ${msg}`); if (!ok) fail++; };

console.log(`jsx-sim: ${path.relative(process.cwd(), MAIN)}\nroot:    ${ROOT}\n`);
vm.runInContext(source, ctx, { filename: "Superstructure_Assemble.jsx (inlined)" });

// SSJSON must agree with native JSON on the real edit.json
const editTxt = fs.readFileSync(path.join(PROJECT_DIR, "data", "edit.json"), "utf8");
const viaSS = vm.runInContext(`SSJSON.stringify(SSJSON.parse(${JSON.stringify(editTxt)}))`, ctx);
check(JSON.stringify(JSON.parse(viaSS)) === JSON.stringify(JSON.parse(editTxt)), "SSJSON.parse == JSON.parse on edit.json (round-trip)");
let threw = false;
try { vm.runInContext(`SSJSON.parse('{"a":1,}')`, ctx); } catch { threw = true; }
check(threw, "SSJSON rejects trailing comma");

const btn = controls.find((c) => c.type === "button" && /Assemble/.test(c.text));
check(!!btn && typeof btn.onClick === "function", "panel built with Assemble button");
const titlesChk = controls.find((c) => c.type === "checkbox" && /titles/.test(c.text));
titlesChk.value = true;
btn.onClick();

check(rec.undo === 0, "beginUndoGroup / endUndoGroup balanced");
const built = rec.alerts.find((a) => /^Built /.test(a));
check(!!built, built ? "assembly completed without exception" : `assembly did not complete: ${rec.alerts.join(" / ")}`);
console.log("\n  --- script log ---\n" + (rec.alerts[0] || "").split("\n").map((l) => "  | " + l).join("\n") + "\n");

const master = rec.comps.find((c) => c.name === "SS_Master");
check(!!master && master.width === 1920 && master.height === 1080 && master.frameRate === 30, "master comp 1920x1080 @30");
if (master) {
  check(Math.abs(master.duration - 40) < 1e-6, `master duration ${master.duration}s`);
  const chapters = master.layerList.filter((l) => l.kind === "precomp");
  check(chapters.length === 5, `5 chapter precomps in master (got ${chapters.length})`);
  const starts = chapters.map((l) => l.startTime).sort((a, b) => a - b);
  check(JSON.stringify(starts.map((s) => +s.toFixed(2))) === JSON.stringify([0, 8.2, 17.2, 26.4, 35.8]), `chapter starts ${starts.map((s) => s.toFixed(2)).join(", ")}`);
  const texts = master.layerList.filter((l) => l.kind === "text");
  check(texts.length >= 8, `${texts.length} kinetic text layers`);
  check(texts.every((t) => t.inPoint < t.outPoint && t.outPoint <= master.duration + 1e-6), "text layers have valid in/out inside the comp");
  check(master.layerList.some((l) => l.kind === "null" && /Track Null/.test(l.name)), "Track Null created");
  check(master.layerList.filter((l) => l.kind === "shape").length === 4, "4 coral slams");

  // shard masks tile the frame at their landed key
  const shardLayer = chapters.find((l) => l.property("ADBE Mask Parade").children.length > 0);
  if (shardLayer) {
    const masks = shardLayer.property("ADBE Mask Parade").children;
    let area = 0;
    for (const m of masks) {
      const k = m.property("ADBE Mask Shape").keys;
      const v = k[k.length - 1].v.vertices;
      area += Math.abs((v[1][0] - v[0][0]) * (v[2][1] - v[0][1]) - (v[2][0] - v[0][0]) * (v[1][1] - v[0][1])) / 2;
    }
    check(Math.abs(area - 1920 * 1080) < 1, `shard fan: ${masks.length} masks, landed area ${area.toFixed(1)} = 1920x1080`);
    const t0 = shardLayer.inPoint;
    check(masks.every((m) => m.property("ADBE Mask Shape").keys.every((k) => k.t >= t0 - 1e-6 && k.t <= t0 + 1.0 + 1e-6)), "shard keys inside transition window");
  } else check(false, "no shard layer found");
}

// depth layers: scale compensation
for (const c of rec.comps) {
  const depthLayers = c.layerList.filter((l) => l.kind === "footage" && l.threeDLayer);
  if (!depthLayers.length) continue;
  const lines = depthLayers.map((l) => {
    const pos = l.property("ADBE Transform Group").property("ADBE Position")._value;
    const s = l.property("ADBE Transform Group").property("ADBE Scale")._value[0];
    const fit = Math.max(1920 / l.width, 1080 / l.height);
    const apparent = (s / fit / 1.08) * 2666.67 / (2666.67 + pos[2]); // should be 100
    return { n: l.name, z: pos[2], s, apparent };
  });
  check(lines.every((x) => Math.abs(x.apparent - 100) < 0.01), `${c.name}: ${lines.length} depth layers render at 100% at frame 0 (z: ${lines.map((x) => Math.round(x.z)).join(", ")})`);
  check(c.layerList.some((l) => l.kind === "camera" && l.parent && l.parent.name === "Camera Rig"), `${c.name}: camera parented to Camera Rig`);
}

// every expression must at least parse as JavaScript
let exprBad = 0;
for (const e of rec.expressions) {
  try { acorn.parse(e.src, { ecmaVersion: 2020, sourceType: "script" }); }
  catch (err) { exprBad++; console.log(`    expression on ${e.on} does not parse: ${err.message}\n${e.src}`); }
}
check(exprBad === 0, `${rec.expressions.length} generated expressions parse`);

// time-remap tail expressions: evaluate over 0..12 s, result must stay inside the source
const tails = rec.expressions.filter((e) => e.on === "ADBE Time Remapping");
for (const e of tails) {
  const mode = /tail: (\w+)/.exec(e.src)[1];
  const lastT = parseFloat(/([0-9.]+)\);?\s*$/.exec(e.src)?.[1] ?? /var D = ([0-9.]+)/.exec(e.src)[1]);
  const fn = new Function("time", "thisLayer", `return eval(${JSON.stringify(e.src)});`);
  let ok = true, prev = null, maxJump = 0;
  for (let t = 0; t <= 12; t += 1 / 30) {
    const v = fn(t, { startTime: 0 });
    if (!(v >= -1e-9 && v <= lastT + 1 / 30 + 1e-6)) ok = false;
    if (prev !== null) maxJump = Math.max(maxJump, Math.abs(v - prev));
    prev = v;
  }
  // pingpong must be continuous (no jumps bigger than one frame step)
  if (mode === "pingpong" && maxJump > 1 / 30 + 1e-6) ok = false;
  check(ok, `time-remap tail "${mode}" stays within source (max step ${maxJump.toFixed(4)} s)`);
}

// expression presets too
const exprDir = path.join(PROJECT_DIR, "expressions");
for (const f of fs.readdirSync(exprDir).filter((x) => x.endsWith(".txt"))) {
  let ok = true;
  try { acorn.parse(fs.readFileSync(path.join(exprDir, f), "utf8"), { ecmaVersion: 2020, sourceType: "script" }); } catch (err) { ok = false; console.log("    " + err.message); }
  check(ok, `preset ${f} parses`);
}

console.log(`\njsx-sim: ${fail ? `${fail} FAILED` : "all checks passed"}`);
process.exit(fail ? 1 : 0);
