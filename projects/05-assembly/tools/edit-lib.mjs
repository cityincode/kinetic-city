// Shared helpers for the node tools: paths, arg parsing, and the SAME timeline
// rule the JSX uses (computeTimeline in Superstructure_Assemble.jsx):
//   shot[0].start = 0
//   shot[i].start = shot[i-1].end - shot[i].transition.duration
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJECT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = path.resolve(PROJECT_DIR, "..", "..");
export const DEFAULT_EDIT = path.join(PROJECT_DIR, "data", "edit.json");

export const TRANSITIONS = ["cut", "fade", "linear-wipe", "venetian-blinds", "shard"];
export const KINDS = ["footage", "layers", "card"];

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith("--")) out[key] = true;
    else { out[key] = next; i++; }
  }
  return out;
}

export function loadEdit(file) {
  return JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, ""));
}

export function computeTimeline(edit) {
  let t = 0;
  return edit.shots.map((s, i) => {
    const len = (s.out ?? 0) - (s.in ?? 0);
    const td = s.transition && s.transition.duration > 0 ? s.transition.duration : 0;
    const start = i === 0 ? 0 : t - td;
    const end = start + len;
    t = end;
    return { ...s, _len: len, _start: start, _end: end, _td: i === 0 ? 0 : td };
  });
}
