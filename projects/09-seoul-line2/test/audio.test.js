// node --test : the sound layer (tones from departures, length equal to the video)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { events, pitchFor, wav, wavInfo, SR, SAMPLES } from '../src/audio.js';
import { departures } from '../src/schedule.js';
import { FRAMES, FPS, DURATION } from '../src/timeline.js';

const ds = JSON.parse(readFileSync(new URL('../data/line2.json', import.meta.url), 'utf8'));
const WAV = new URL('../renders/09-seoul-line2.wav', import.meta.url);
const MP4 = new URL('../renders/09-seoul-line2.mp4', import.meta.url);

test('audio length is the video length, to the sample', () => {
  assert.equal(DURATION, FRAMES / FPS);
  assert.equal(SAMPLES, Math.round((FRAMES / FPS) * SR));
});

test('one tone per departure; pitch rises with station height', () => {
  const ev = events(ds);
  const deps = departures(ds.runs).length;
  const main = ev.filter((e) => e[5] !== 'river');
  assert.equal(main.length, deps, 'every departure in the day is inside the clip');
  assert.ok(ev.some((e) => e[5] === 'hero') && ev.some((e) => e[5] === 'river'));
  for (const e of ev) {
    assert.ok(e[0] >= 0 && e[0] < DURATION);
    assert.ok(e[1] >= 90 && e[1] <= 196 * 8 + 1);
  }
  for (let h = 0; h < 1; h += 0.05) assert.ok(pitchFor(h + 0.05) >= pitchFor(h));
  assert.ok(pitchFor(1) > pitchFor(0) * 7.9);
});

test('wav writer round-trips its header', () => {
  const pcm = new Float32Array(2 * 480).map((_, i) => Math.sin(i / 10) * 0.5);
  const info = wavInfo(wav(pcm));
  assert.deepEqual([info.sr, info.channels, info.frames], [SR, 2, 480]);
});

test('the rendered WAV is exactly 15 s', { skip: !existsSync(WAV) && 'run npm run audio first' }, () => {
  const info = wavInfo(readFileSync(WAV));
  assert.equal(info.frames, SAMPLES);
  assert.equal(info.seconds, DURATION);
});

test('the MP4 carries a sound track as long as its picture', { skip: !existsSync(MP4) && 'run npm run render first' }, () => {
  const probe = (sel) => +execFileSync('ffprobe', ['-v', 'error', '-select_streams', sel, '-show_entries', 'stream=duration', '-of', 'csv=p=0', fileURLToPath(MP4)]).toString().trim();
  const v = probe('v:0'), a = probe('a:0');
  assert.ok(Math.abs(v - DURATION) < 0.05, `video ${v}`);
  assert.ok(Math.abs(a - DURATION) < 0.1, `audio ${a}`);
});
