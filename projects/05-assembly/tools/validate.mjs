#!/usr/bin/env node
// validate.mjs -- checks data/edit.json before you open After Effects.
//
//   node tools/validate.mjs [--edit path/to/edit.json] [--root repo/root]
//
// ERROR  = edit.json is malformed (exit code 1): the JSX would fail or mis-time.
// WARN   = a referenced render/manifest is missing or short (exit code 0): the
//          JSX degrades gracefully (manifest -> mp4 -> placeholder), so missing
//          renders from other projects never block the edit.
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import {
  REPO_ROOT, DEFAULT_EDIT, TRANSITIONS, KINDS, parseArgs, loadEdit, computeTimeline,
} from "./edit-lib.mjs";

const args = parseArgs(process.argv.slice(2));
const editFile = path.resolve(args.edit || DEFAULT_EDIT);
const root = path.resolve(args.root || REPO_ROOT);

const report = { error: [], warn: [], ok: [] };
const E = (m) => report.error.push(m);
const W = (m) => report.warn.push(m);
const OK = (m) => report.ok.push(m);

const isNum = (v) => typeof v === "number" && Number.isFinite(v);
const isStr = (v) => typeof v === "string" && v.length > 0;
const isHex = (v) => typeof v === "string" && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(v);

function probeDuration(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  if (r.error || r.status !== 0) return null;
  const d = parseFloat(r.stdout);
  return Number.isFinite(d) ? d : null;
}

function checkSchema(edit) {
  if (!edit || typeof edit !== "object") { E("root is not an object"); return false; }
  const c = edit.comp;
  if (!c) E("comp: missing");
  else {
    for (const k of ["width", "height", "fps", "duration"]) if (!isNum(c[k]) || c[k] <= 0) E(`comp.${k}: must be a positive number`);
    if (c.width !== 1920 || c.height !== 1080 || c.fps !== 30) W("comp: art direction expects 1920x1080 @ 30 fps");
    if (c.background && !isHex(c.background)) E("comp.background: not a #hex colour");
  }
  const cam = edit.camera;
  if (!cam) E("camera: missing");
  else {
    for (const k of ["zoom", "zFar", "zNear", "overscan", "dolly"]) if (!isNum(cam[k])) E(`camera.${k}: must be a number`);
    if (isNum(cam.zoom) && isNum(cam.zNear) && cam.zNear <= -cam.zoom) E("camera.zNear must be > -zoom (in front of the camera)");
    if (isNum(cam.zoom) && isNum(cam.zNear) && isNum(cam.dolly) && cam.zNear <= -cam.zoom + cam.dolly)
      E("camera: dolly would push the camera through the nearest layer (need zNear > dolly - zoom)");
    if (isNum(cam.overscan) && cam.overscan < 1) E("camera.overscan must be >= 1");
  }
  if (edit.render) {
    if (typeof edit.render.queue !== "boolean") E("render.queue: must be boolean");
    if (edit.render.queue && !isStr(edit.render.outputModuleTemplate)) E("render.outputModuleTemplate required when queue=true");
  }
  if (!Array.isArray(edit.shots) || edit.shots.length === 0) { E("shots: must be a non-empty array"); return false; }

  const ids = new Set();
  edit.shots.forEach((s, i) => {
    const p = `shots[${i}]${s && s.id ? ` (${s.id})` : ""}`;
    if (!isStr(s.id)) E(`${p}.id: required string`);
    else if (ids.has(s.id)) E(`${p}.id: duplicate`);
    else ids.add(s.id);
    if (!isStr(s.chapter)) E(`${p}.chapter: required string`);
    if (!KINDS.includes(s.kind)) E(`${p}.kind: must be one of ${KINDS.join(", ")}`);
    if (!isNum(s.in) || !isNum(s.out) || s.out <= s.in || s.in < 0) E(`${p}: need numeric in < out, in >= 0`);
    if (s.tail != null && !["freeze", "loop", "pingpong"].includes(s.tail)) E(`${p}.tail: freeze | loop | pingpong`);
    if (s.kind === "layers" && !isStr(s.layers)) E(`${p}.layers: manifest path required for kind "layers"`);
    if (s.kind === "footage" && !isStr(s.footage)) E(`${p}.footage: mp4 path required for kind "footage"`);
    const t = s.transition;
    if (t != null) {
      if (!TRANSITIONS.includes(t.type)) E(`${p}.transition.type: "${t.type}" not in ${TRANSITIONS.join(", ")}`);
      if (!isNum(t.duration) || t.duration < 0) E(`${p}.transition.duration: must be >= 0`);
      if (t.type === "shard" && t.params && t.params.count && (t.params.count < 4 || t.params.count > 24)) W(`${p}: shard count clamped to 4..24 in AE`);
    }
    const ti = s.title;
    if (ti != null) {
      if (!isStr(ti.text)) E(`${p}.title.text: required`);
      if (!isNum(ti.at) || ti.at < 0) E(`${p}.title.at: must be >= 0`);
      if (ti.color && !isHex(ti.color)) E(`${p}.title.color: not #hex`);
      if (ti.position && (!Array.isArray(ti.position) || ti.position.length !== 2)) E(`${p}.title.position: [x, y]`);
    }
    (s.captions || []).forEach((c, j) => {
      if (!isStr(c.text) || !isNum(c.at) || !isNum(c.dur)) E(`${p}.captions[${j}]: need text, at, dur`);
      else if (c.at + c.dur > s.out - s.in + 1e-6) W(`${p}.captions[${j}]: runs past the end of the shot`);
    });
    if (s.accent != null && (!isNum(s.accent.at) || (s.accent.color && !isHex(s.accent.color)))) E(`${p}.accent: need numeric at, #hex color`);
  });
  return report.error.length === 0;
}

function checkTiming(edit) {
  const tl = computeTimeline(edit);
  tl.forEach((s, i) => {
    if (i > 0 && s._td > tl[i - 1]._len) E(`shot ${s.id}: transition (${s._td}s) longer than previous shot`);
    if (s._td > s._len) E(`shot ${s.id}: transition longer than the shot itself`);
    if (s.title && s.title.at + 1.0 > s._len) W(`shot ${s.id}: title starts too late to finish its reveal`);
  });
  const total = tl[tl.length - 1]._end;
  if (Math.abs(total - edit.comp.duration) > 0.05) W(`timeline ends at ${total.toFixed(2)}s but comp.duration is ${edit.comp.duration}s`);
  if (total < 30 || total > 45) W(`total ${total.toFixed(2)}s outside the 30-45 s brief`);
  OK(`timeline ${total.toFixed(2)} s:`);
  for (const s of tl) OK(`   ${s.id} ${s.chapter.padEnd(10)} ${s._start.toFixed(2).padStart(6)} -> ${s._end.toFixed(2).padStart(6)}  (${s._len}s, in: ${s.transition ? s.transition.type : "cut"} ${s.transition ? s.transition.duration : 0}s${s._td ? " overlap" : ""})`);
  return tl;
}

function checkFiles(tl) {
  for (const s of tl) {
    const tag = `shot ${s.id} ${s.project || ""}`;
    if (s.kind === "card") { OK(`${tag}: end card (generated in AE)`); continue; }
    let layersOk = false;
    if (s.layers) {
      const mf = path.join(root, s.layers);
      if (!fs.existsSync(mf)) W(`${tag}: manifest missing ${s.layers}`);
      else {
        let m = null;
        try { m = JSON.parse(fs.readFileSync(mf, "utf8")); } catch (e) { W(`${tag}: manifest unreadable (${e.message})`); }
        if (m) {
          if (!Array.isArray(m.layers) || m.layers.length === 0) W(`${tag}: manifest has no layers`);
          else {
            if (m.width !== 1920 || m.height !== 1080) W(`${tag}: manifest size ${m.width}x${m.height} (AE will cover-fit)`);
            if (m.fps && m.fps !== 30) W(`${tag}: manifest fps ${m.fps} (AE conforms to it)`);
            if (m.frames && m.fps && s.out > m.frames / m.fps + 1e-6) W(`${tag}: out=${s.out}s > layer length ${(m.frames / m.fps).toFixed(2)}s (AE tail mode: ${s.tail || "freeze"})`);
            let good = 0;
            for (const L of m.layers) {
              const dir = path.join(path.dirname(mf), L.dir || L.name);
              if (typeof L.depth !== "number" || L.depth < 0 || L.depth > 1) W(`${tag}: layer ${L.name} depth ${L.depth} not in 0..1`);
              if (!fs.existsSync(dir)) { W(`${tag}: layer dir missing ${L.dir || L.name}`); continue; }
              const pngs = fs.readdirSync(dir).filter((f) => /\.png$/i.test(f));
              if (!pngs.includes("frame_00000.png")) W(`${tag}: ${L.name} has no frame_00000.png`);
              if (pngs.length === 0) continue;
              if (m.frames && pngs.length !== m.frames) W(`${tag}: ${L.name} has ${pngs.length} frames, manifest says ${m.frames}`);
              good++;
            }
            if (good > 0) { layersOk = true; OK(`${tag}: ${good}/${m.layers.length} depth layers OK`); }
          }
        }
      }
    }
    if (s.footage) {
      const fp = path.join(root, s.footage);
      if (!fs.existsSync(fp)) W(`${tag}: footage missing ${s.footage}${layersOk ? " (layers present, mp4 only needed for animatic)" : " -> AE placeholder"}`);
      else {
        const d = probeDuration(fp);
        if (d == null) W(`${tag}: ${s.footage} exists but ffprobe can't read it (still rendering? or ffprobe missing)`);
        if (d != null && d + 1e-3 < s.out) W(`${tag}: mp4 is ${d.toFixed(2)}s, shot needs ${s.out}s (AE tail mode: ${s.tail || "freeze"})`);
        OK(`${tag}: mp4 found${d != null ? ` (${d.toFixed(2)}s)` : ""}`);
      }
    }
  }
}

// ----------------------------------------------------------------- main
console.log(`validate: ${path.relative(process.cwd(), editFile) || editFile}`);
console.log(`root:     ${root}\n`);
let edit;
try { edit = loadEdit(editFile); } catch (e) { console.error(`ERROR cannot parse edit.json: ${e.message}`); process.exit(1); }

if (checkSchema(edit)) {
  const tl = checkTiming(edit);
  checkFiles(tl);
}
for (const m of report.ok) console.log(`  OK    ${m}`);
for (const m of report.warn) console.log(`  WARN  ${m}`);
for (const m of report.error) console.log(`  ERROR ${m}`);
console.log(`\n${report.error.length} error(s), ${report.warn.length} warning(s)`);
process.exit(report.error.length ? 1 : 0);
