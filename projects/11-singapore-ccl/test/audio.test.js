// node --test : the sound layer is exactly as long as the video
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { RATE, SAMPLES, DURATION, wav, wavSeconds, pitchForZ } from '../src/audio.js';
import { FRAMES, FPS } from '../src/scene.js';

test('audio length matches the video length', () => {
  assert.equal(DURATION, FRAMES / FPS);
  assert.equal(SAMPLES, Math.round((FRAMES / FPS) * RATE));
  const buf = wav({ left: new Float32Array(SAMPLES), right: new Float32Array(SAMPLES) });
  assert.equal(wavSeconds(buf), FRAMES / FPS);
});

test('higher stations sound higher', () => {
  assert.ok(pitchForZ(20, -25, 28) > pitchForZ(-20, -25, 28));
});

const mp4 = new URL('../renders/11-singapore-ccl.mp4', import.meta.url);
test('rendered MP4: audio and video streams the same length (if rendered)', { skip: !existsSync(mp4) }, () => {
  const probe = (sel) => +execFileSync('ffprobe', ['-v', 'error', '-select_streams', sel, '-show_entries', 'stream=duration', '-of', 'csv=p=0', fileURLToPath(mp4)]).toString().trim();
  const v = probe('v:0'), a = probe('a:0');
  assert.ok(Math.abs(v - FRAMES / FPS) < 0.05, `video ${v}`);
  assert.ok(Math.abs(a - v) < 0.1, `audio ${a} vs video ${v}`);
});
