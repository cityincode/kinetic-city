#!/usr/bin/env node
// ffmpeg-preview.mjs -- AE-free "animatic": stitches the chapter mp4s listed in
// data/edit.json with xfade transitions + drawtext titles.
//
//   node tools/ffmpeg-preview.mjs [--root <repo root>] [--edit <edit.json>]
//                                 [--out renders/05-animatic.mp4] [--dry]
//
// - Missing chapters are SKIPPED (reported), the remaining ones are re-timed.
// - If no chapter footage exists at all it reports that and exits 0.
// - The end card is generated (lavfi colour source), it needs no footage.
// - --dry prints the ffmpeg command / filtergraph without rendering.
//
// AE transition -> xfade approximation:
//   fade -> fade, linear-wipe -> wipeleft, venetian-blinds -> hlslice,
//   shard -> diagtl (diagonal reveal, closest built-in to the mask shards), cut -> 1-frame fade
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PROJECT_DIR, REPO_ROOT, DEFAULT_EDIT, parseArgs, loadEdit } from "./edit-lib.mjs";

const args = parseArgs(process.argv.slice(2));
const root = path.resolve(args.root || REPO_ROOT);
const editFile = path.resolve(args.edit || DEFAULT_EDIT);
const outFile = path.resolve(args.out || path.join(PROJECT_DIR, "renders", "05-animatic.mp4"));
// house type (shared/HOUSE_STYLE.md): JetBrains Mono, shipped in shared/fonts
const FONT = path.join(REPO_ROOT, "shared", "fonts", "JetBrainsMono-VF.ttf").split(path.sep).join("/");
const FONT_FF = FONT.replace(/:/g, "\\:"); // drawtext option level: escape the drive colon -> C\:/Windows/...
const W = 1920, H = 1080, FPS = 30;
const XFADE = { fade: "fade", "linear-wipe": "wipeleft", "venetian-blinds": "hlslice", shard: "diagtl", cut: "fade" };

const ff = (s) => s.toFixed(3);
const hex = (h, a = 1) => `0x${String(h || "#EDEAE2").replace("#", "").padEnd(6, "0")}@${a}`;

// Text for drawtext inside a single-quoted filter value:
//  level 1 (filtergraph) keeps everything inside '...' literally,
//  level 2 (option parser) needs \\ and \: escaped, quotes cannot be escaped
//  inside '...' -> swap ' for a typographic apostrophe. expansion=none turns
//  off %{...} so '%' is safe.
function dtText(s) {
  return String(s).replace(/\\/g, "\\\\").replace(/'/g, "\u2019").replace(/:/g, "\\:");
}

function probeDuration(file) {
  const r = spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  const d = parseFloat(r.stdout);
  return Number.isFinite(d) ? d : null;
}

// fade-in/hold/fade-out alpha between a and b (seconds, segment-local)
function alphaExpr(a, b, f = 0.35) {
  return `if(lt(t,${ff(a)}),0,if(lt(t,${ff(a + f)}),(t-${ff(a)})/${f},if(lt(t,${ff(b - f)}),1,if(lt(t,${ff(b)}),(${ff(b)}-t)/${f},0))))`;
}

function drawtext(text, { size, color, x, y, a, b }) {
  return `drawtext=fontfile='${FONT_FF}':expansion=none:text='${dtText(text)}':fontsize=${size}:fontcolor=${hex(color)}` +
    `:x=${x}:y=${y}:alpha='${alphaExpr(a, b)}'`;
}

function overlaysFor(shot, len, type) {
  const f = [];
  const T = type || {};
  const ti = shot.title;
  if (ti && ti.text) {
    const a = ti.at, b = Math.min(ti.at + 1.0 + (ti.hold ?? 3) + (ti.outDur ?? 0.5), len);
    const [px, py] = ti.position || [W / 2, 500];
    const size = Math.round((T.titleSize || 150) * 0.9);
    f.push(drawtext(ti.text, { size, color: ti.color, x: `${px}-text_w/2`, y: `${py}-text_h`, a, b }));
    if (ti.sub) f.push(drawtext(ti.sub, { size: T.subSize || 44, color: ti.color, x: `${px}-text_w/2`, y: `${py + 110}`, a: a + 0.35, b }));
    if (shot.accent) {
      const aw = shot.accent.width || 600, s0 = shot.accent.at;
      f.push(`drawbox=x=${px - aw / 2}:y=${py + 60}:w=${aw}:h=22:color=${hex(shot.accent.color || "#E2367A")}:t=fill:enable='between(t,${ff(s0)},${ff(b - 0.2)})'`);
    }
  }
  for (const c of shot.captions || []) {
    f.push(drawtext(c.text, { size: T.captionSize || 30, color: c.color || (ti && ti.color) || "#EDEAE2", x: "120", y: `${H - 110}`, a: c.at, b: Math.min(c.at + c.dur, len) }));
  }
  return f;
}

// ---------------------------------------------------------------- main
const edit = loadEdit(editFile);
const segs = [];
const skipped = [];
for (const s of edit.shots) {
  const len = s.out - s.in;
  if (s.kind === "card") { segs.push({ shot: s, len, card: true }); continue; }
  const fp = s.footage ? path.join(root, s.footage) : null;
  if (!fp || !fs.existsSync(fp)) { skipped.push(`${s.id} ${s.chapter} (${s.footage || "no footage path"} not rendered yet)`); continue; }
  const srcDur = probeDuration(fp);
  // unreadable = still being rendered by another job (no moov atom yet) or corrupt
  if (srcDur == null) { skipped.push(`${s.id} ${s.chapter} (${s.footage} unreadable -- render in progress?)`); continue; }
  segs.push({ shot: s, len, file: fp, srcDur });
}

console.log(`animatic: ${segs.filter((s) => !s.card).length} chapter(s) found, ${skipped.length} skipped`);
for (const k of skipped) console.log(`  SKIP  ${k}`);
if (segs.filter((s) => !s.card).length === 0) {
  console.log("animatic: nothing to assemble yet (no chapter mp4s). Exiting cleanly.");
  process.exit(0);
}

const inputs = [];
const chains = [];
segs.forEach((g, i) => {
  if (g.card) {
    inputs.push("-f", "lavfi", "-i", `color=c=${hex(g.shot.background || "#EDEAE2")}:s=${W}x${H}:r=${FPS}:d=${ff(g.len)}`);
  } else {
    inputs.push("-ss", ff(g.shot.in), "-i", g.file);
    if (g.srcDur != null && g.srcDur - g.shot.in < g.len) console.log(`  NOTE  ${g.shot.id}: source ${g.srcDur.toFixed(2)}s < needed, holding last frame`);
  }
  const base = [
    `fps=${FPS}`, `scale=${W}:${H}:force_original_aspect_ratio=increase`, `crop=${W}:${H}`, "setsar=1",
    `tpad=stop_mode=clone:stop_duration=${ff(g.len)}`, `trim=duration=${ff(g.len)}`, "setpts=PTS-STARTPTS",
    ...overlaysFor(g.shot, g.len, edit.type), "format=yuv420p", "settb=AVTB",
  ];
  if (i === 0) base.push(`fade=t=in:st=0:d=${ff(Math.min(g.shot.transition?.duration || 0.5, g.len / 2))}`);
  if (i === segs.length - 1) base.push(`fade=t=out:st=${ff(g.len - 0.4)}:d=0.4`);
  chains.push(`[${i}:v]${base.join(",")}[s${i}]`);
});

// xfade chain: offset = length of everything so far minus the overlap
let acc = segs[0].len;
let last = "[s0]";
const timeline = [`  0.00 -> ${ff(acc)}  ${segs[0].shot.id} ${segs[0].shot.chapter}`];
for (let i = 1; i < segs.length; i++) {
  const tr = segs[i].shot.transition || { type: "cut", duration: 0 };
  let d = tr.type === "cut" || !(tr.duration > 0) ? 1 / FPS : tr.duration;
  d = Math.min(d, segs[i - 1].len - 0.05, segs[i].len - 0.05);
  const offset = acc - d;
  const out = i === segs.length - 1 ? "[vout]" : `[x${i}]`;
  chains.push(`${last}[s${i}]xfade=transition=${XFADE[tr.type] || "fade"}:duration=${ff(d)}:offset=${ff(offset)}${out}`);
  timeline.push(`  ${ff(offset)} -> ${ff(offset + segs[i].len)}  ${segs[i].shot.id} ${segs[i].shot.chapter}  (${tr.type} -> xfade ${XFADE[tr.type] || "fade"} ${ff(d)}s)`);
  acc = offset + segs[i].len;
  last = out;
}
if (segs.length === 1) chains[0] = chains[0].replace("[s0]", "[vout]");

const graph = chains.join(";\n");
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile.replace(/\.mp4$/i, ".filtergraph.txt"), graph + "\n");
console.log("animatic timeline:\n" + timeline.join("\n") + `\n  total ${ff(acc)} s`);

const cmd = ["-y", "-hide_banner", "-loglevel", "error", ...inputs, "-filter_complex", graph, "-map", "[vout]",
  "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", String(FPS), "-movflags", "+faststart", outFile];
if (args.dry) { console.log("ffmpeg " + cmd.map((a) => (/\s|;|'/.test(a) ? JSON.stringify(a) : a)).join(" ")); process.exit(0); }

const r = spawnSync("ffmpeg", cmd, { stdio: "inherit" });
if (r.error) { console.log(`animatic: ffmpeg not runnable (${r.error.message}) -- skipped`); process.exit(0); }
if (r.status !== 0) { console.error(`animatic: ffmpeg failed (exit ${r.status}); filtergraph saved next to the output`); process.exit(1); }
const d = probeDuration(outFile);
console.log(`animatic: wrote ${path.relative(process.cwd(), outFile)}${d ? ` (${d.toFixed(2)} s)` : ""}`);
