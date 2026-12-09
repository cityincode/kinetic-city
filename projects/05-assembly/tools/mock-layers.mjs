#!/usr/bin/env node
// mock-layers.mjs -- builds a fake repo root in a temp dir that follows the
// LAYER EXPORT CONTRACT (ART_DIRECTION.md), so validate.mjs / ffmpeg-preview.mjs
// / the AE script can be tested before projects 02-04 have rendered anything.
//
//   node tools/mock-layers.mjs [--out <dir>] [--frames 300] [--with-video]
//
//   02-crowd, 03-shards : complete, valid layer sets (tiny 32x18 RGBA PNGs,
//                         deliberately NOT 1920x1080 so the size WARN fires)
//   04-trusswall        : deliberately broken (a missing layer folder and an
//                         out-of-range depth) to exercise the WARN paths
//   --with-video        : also writes 12 s colour-bar mp4s for 01-04 with ffmpeg
//                         (needed to test the animatic end-to-end)
// Prints the mock root on the last line.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawnSync } from "node:child_process";
import { parseArgs, PROJECT_DIR } from "./edit-lib.mjs";

const args = parseArgs(process.argv.slice(2));
const outRoot = path.resolve(args.out || path.join(os.tmpdir(), "superstructure-mock"));
const FRAMES = parseInt(args.frames || "300", 10);
const W = 32, H = 18;

// --- minimal PNG encoder (RGBA8, no interlace) -------------------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, pixel) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0; // 8-bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0; // filter: none
    for (let x = 0; x < w; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (w * 4 + 1) + 1 + x * 4;
      raw[o] = r; raw[o + 1] = g; raw[o + 2] = b; raw[o + 3] = a;
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]);
}
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

// --- layer sets ---------------------------------------------------------------
const SETS = {
  "02-crowd": [["L0_sky", 0.0, "#F4F1EA"], ["L1_far", 0.25, "#F28C98"], ["L2_mid", 0.5, "#E8546A"], ["L3_near", 0.75, "#111111"], ["L4_fg", 1.0, "#7FD3D0"]],
  "03-shards": [["L0_sky", 0.0, "#2B4FB8"], ["L1_far", 0.3, "#5B7A93"], ["L2_mid", 0.6, "#D6E4EC"], ["L3_near", 1.0, "#C8102E"]],
  "04-trusswall": [["L0_sky", 0.0, "#F4F1EA"], ["L1_grid", 0.3, "#B9B9B9"], ["L2_ribbon", 0.6, "#E7A1C3"], ["L3_near", 1.4, "#6FD3F0"]],
};

fs.rmSync(outRoot, { recursive: true, force: true });
let files = 0;
for (const [proj, layers] of Object.entries(SETS)) {
  const base = path.join(outRoot, "projects", proj, "renders", "layers");
  const manifest = { project: proj, width: W, height: H, fps: 30, frames: FRAMES, layers: [] };
  layers.forEach(([name, depth, col], li) => {
    manifest.layers.push({ name, depth, dir: name });
    const broken = proj === "04-trusswall" && name === "L3_near";
    if (broken) return; // folder intentionally missing
    const dir = path.join(base, name);
    fs.mkdirSync(dir, { recursive: true });
    const [r, g, b] = hex(col);
    for (let f = 0; f < FRAMES; f++) {
      // a band that slides with the frame index; far layer opaque, others alpha
      const band = (f + li * 5) % W;
      const buf = png(W, H, (x, y) => {
        if (li === 0) return [r, g, b, 255];
        const on = Math.abs(x - band) < 4 || y > H - 2 - li * 2;
        return on ? [r, g, b, 255] : [0, 0, 0, 0];
      });
      fs.writeFileSync(path.join(dir, `frame_${String(f).padStart(5, "0")}.png`), buf);
      files++;
    }
  });
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, "manifest.json"), JSON.stringify(manifest, null, 2));
}
console.log(`mock: wrote ${files} PNGs + 3 manifests`);

if (args["with-video"]) {
  const vids = { "01-plug-in": "0x111111", "02-crowd": "0xE8546A", "03-shards": "0x2B4FB8", "04-trusswall": "0xE7A1C3" };
  for (const [proj, col] of Object.entries(vids)) {
    const dir = path.join(outRoot, "projects", proj, "renders");
    fs.mkdirSync(dir, { recursive: true });
    const out = path.join(dir, `${proj}.mp4`);
    const r = spawnSync("ffmpeg", ["-y", "-v", "error",
      "-f", "lavfi", "-i", `color=c=${col}:s=640x360:r=30:d=12`,
      "-f", "lavfi", "-i", "testsrc2=s=320x180:r=30:d=12",
      "-filter_complex", "[0][1]overlay=(W-w)/2:(H-h)/2,format=yuv420p",
      "-c:v", "libx264", "-preset", "ultrafast", out], { stdio: "inherit" });
    console.log(r.status === 0 ? `mock: video ${proj}.mp4` : `mock: ffmpeg failed for ${proj}`);
  }
}
// the AE script expects <root>/projects/05-assembly/data/edit.json -> copy it in
const editDst = path.join(outRoot, "projects", "05-assembly", "data", "edit.json");
fs.mkdirSync(path.dirname(editDst), { recursive: true });
fs.copyFileSync(path.join(PROJECT_DIR, "data", "edit.json"), editDst);
console.log("mock: copied data/edit.json");
console.log(outRoot);
