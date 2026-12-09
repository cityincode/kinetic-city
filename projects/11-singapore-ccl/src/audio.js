// audio.js - the sound layer, synthesised in Node (no samples).
//
// Every departure of every modelled run in the day is one soft tone: pitch by the height of the
// station in the drawing (low in the deep Stage 6 boxes, high at the top corridor), on a
// pentatonic ladder; pan by its position along the block. Rush hour is a dense shimmer, midday
// thins out, the line falls quiet after the last train. The magenta train's departures ring a
// little louder. The intro is a low held tone under the gap; the closing is a rising figure
// through the three new stations' pitches.

import { buildService, departures } from './schedule.js';
import { layout, TL, FRAMES, FPS, ROOF } from './scene.js';

export const RATE = 48000;
export const DURATION = FRAMES / FPS; // seconds, exactly the video's length
export const SAMPLES = Math.round(DURATION * RATE);

const PENTA = [0, 2, 4, 7, 9];
// height (world z) -> frequency, 3 octaves of minor-pentatonic-ish ladder from A2
export function pitchForZ(z, zMin, zMax) {
  const u = Math.min(1, Math.max(0, (z - zMin) / (zMax - zMin)));
  const steps = Math.round(u * 15); // 16 rungs
  const semis = 12 * Math.floor(steps / 5) + PENTA[steps % 5];
  return 110 * Math.pow(2, semis / 12);
}

// minute of the day -> seconds into the video
export const videoTimeOf = (m) => (TL.closeEnd + ((m - TL.t0) / (TL.t1 - TL.t0)) * (TL.dayEnd - TL.closeEnd)) / FPS;

export function synth(ds) {
  const L = layout(ds);
  const zs = Object.values(L).map((a) => a.z);
  const zMin = Math.min(...zs), zMax = Math.max(...zs, ROOF);
  const xs = Object.values(L).map((a) => a.x);
  const xMin = Math.min(...xs), xMax = Math.max(...xs);
  const left = new Float32Array(SAMPLES), right = new Float32Array(SAMPLES);

  function tone(t0, f, amp, pan, decay = 0.32, len = 1.2, bright = 0) {
    const i0 = Math.round(t0 * RATE);
    const n = Math.round(len * RATE);
    const gl = Math.cos((pan * Math.PI) / 2), gr = Math.sin((pan * Math.PI) / 2);
    const w = (2 * Math.PI * f) / RATE;
    for (let i = 0; i < n; i++) {
      const k = i0 + i;
      if (k < 0) continue;
      if (k >= SAMPLES) break;
      const tt = i / RATE;
      const env = Math.min(1, tt / 0.012) * Math.exp(-tt / decay);
      if (env < 1e-4 && tt > 0.05) break;
      const v = amp * env * (Math.sin(w * i) + bright * 0.35 * Math.sin(2 * w * i) + 0.12 * Math.sin(3 * w * i));
      left[k] += v * gl;
      right[k] += v * gr;
    }
  }

  // intro: a low held tone under the gap, and the closing figure (the three new stations)
  {
    const f = 55;
    const n = Math.round((TL.closeEnd / FPS + 0.6) * RATE);
    for (let i = 0; i < n && i < SAMPLES; i++) {
      const tt = i / RATE;
      const env = Math.min(1, tt / 0.4) * Math.min(1, Math.max(0, (n / RATE - tt) / 0.8));
      const v = 0.05 * env * (Math.sin(2 * Math.PI * f * tt) + 0.5 * Math.sin(2 * Math.PI * f * 1.5 * tt));
      left[i] += v; right[i] += v;
    }
    const tc = TL.gapEnd / FPS, span = (TL.closeEnd - TL.gapEnd) / FPS;
    ['CC29', 'CC30', 'CC31', 'CC32', 'CC33'].forEach((c, j) => {
      const a = L[c];
      tone(tc + (j / 5) * span, pitchForZ(a.z, zMin, zMax) * 2, 0.16, (a.x - xMin) / (xMax - xMin), 0.6, 2.4, 1);
    });
  }

  // the day: one tone per departure
  const runs = buildService(ds);
  const deps = departures(runs);
  const tEnd = TL.dayEnd / FPS;
  for (const [m, code, , hero] of deps) {
    if (m < TL.t0 || m > TL.t1) continue;
    const ts = videoTimeOf(m);
    if (ts >= tEnd) continue;
    const a = L[code];
    const f = pitchForZ(a.z, zMin, zMax);
    const pan = 0.15 + 0.7 * (a.x - xMin) / (xMax - xMin);
    if (hero) tone(ts, f * 2, 0.13, pan, 0.45, 1.6, 1);
    else tone(ts, f, 0.014, pan, 0.14, 0.7);
  }

  // soft limiter and normalise to -3 dBFS, fade the tail
  let peak = 0;
  for (let i = 0; i < SAMPLES; i++) {
    left[i] = Math.tanh(left[i] * 1.2);
    right[i] = Math.tanh(right[i] * 1.2);
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
  }
  const g = peak > 0 ? 0.708 / peak : 1;
  const fadeN = Math.round(0.5 * RATE);
  for (let i = 0; i < SAMPLES; i++) {
    const fade = Math.min(1, (SAMPLES - i) / fadeN);
    left[i] *= g * fade;
    right[i] *= g * fade;
  }
  return { left, right, departures: deps.length };
}

// 16-bit PCM stereo WAV
export function wav({ left, right }) {
  const n = left.length;
  const buf = Buffer.alloc(44 + n * 4);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(RATE, 24); buf.writeUInt32LE(RATE * 4, 28); buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, left[i])) * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, right[i])) * 32767), 46 + i * 4);
  }
  return buf;
}
export const wavSeconds = (buf) => buf.readUInt32LE(40) / (buf.readUInt16LE(22) * 2) / buf.readUInt32LE(24);
