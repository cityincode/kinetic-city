// The sound layer: one tone per departure, and exactly as long as the video.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { prepare, FRAMES, FPS } from '../src/scene.js';
import { synth, wav, wavDuration, departures, pitchOf, DURATION, RATE } from '../src/audio.js';

const url = (p) => new URL(p, import.meta.url);
const ds = JSON.parse(readFileSync(url('../data/circle.json'), 'utf8'));
const prep = prepare(ds);

test('pitch rises with station height', () => {
  assert.ok(pitchOf(0) < pitchOf(0.5) && pitchOf(0.5) < pitchOf(1));
  assert.ok(pitchOf(0) > 100 && pitchOf(1) < 1200);
});

test('every departure is one event, inside the clip', () => {
  const ev = departures(prep);
  assert.equal(ev.length, ds.summary.departures);
  for (const e of ev) assert.ok(e.t >= 0 && e.t < DURATION);
});

test('audio length matches the video length', () => {
  assert.equal(DURATION, FRAMES / FPS);
  const a = synth(prep);
  assert.equal(a.L.length, Math.round((FRAMES / FPS) * RATE));
  assert.ok(a.peak > 0.05 && a.peak <= 0.9);
  assert.ok(Math.abs(wavDuration(wav(a)) - FRAMES / FPS) < 1e-6);
});

const mp4 = fileURLToPath(url('../renders/10-london-circle.mp4'));
test('rendered mp4: audio and video streams both 15 s', { skip: !existsSync(mp4) && 'no render yet' }, () => {
  const probe = (sel) => +execFileSync('ffprobe', ['-v', 'error', '-select_streams', sel, '-show_entries', 'stream=duration', '-of', 'csv=p=0', mp4]).toString().trim();
  const v = probe('v:0'), a = probe('a:0');
  assert.ok(Math.abs(v - 15) < 0.05, `video ${v}`);
  assert.ok(Math.abs(a - v) < 0.05, `audio ${a} vs video ${v}`);
});
