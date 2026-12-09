// audio.js - the sound layer, generated (no samples). Pure: returns PCM; scripts/audio.mjs and
// scripts/render.mjs write it.
//
// Every scheduled departure in the dataset is one soft tone at the moment it happens in the
// video. Its pitch is the height of the station on the structure (Hammersmith lowest, the top
// of the loop highest), quantised to a major pentatonic scale; its loudness follows the size of
// the station; it is panned by where the station sits across the frame. The signature set's
// departures ring a little longer and louder. When the last train is in, the sound stops.

import { FRAMES, FPS, secondsAt, camera, azimuthAt } from './scene.js';

export const RATE = 48000;
export const DURATION = FRAMES / FPS; // seconds, exactly the video's length

const PENTA = [0, 2, 4, 7, 9];
const BASE = 146.83; // D3
export function pitchOf(u) {
  const steps = Math.round(u * 13); // 13 scale steps, D3 up to about B5
  const oct = Math.floor(steps / 5), deg = steps % 5;
  return BASE * Math.pow(2, oct + PENTA[deg] / 12);
}

export function departures(prep) {
  const Wd = prep.world, ds = prep.ds;
  const P = camera(prep, azimuthAt(FRAMES / 2), 1080, 1920);
  const out = [];
  ds.runs.forEach((run, i) => {
    const sig = prep.sigSet.has(i);
    for (let j = 0; j < run.stops.length - 1; j++) {
      const [node, , dep] = run.stops[j];
      const x = P([...Wd.plan[node], Wd.z[node]])[0];
      out.push({ t: secondsAt(prep, dep), node, u: Wd.u[node], q: Wd.rooms[node].q, pan: Math.max(-0.85, Math.min(0.85, (x - 540) / 470)), sig });
    }
  });
  return out.sort((a, b) => a.t - b.t);
}

export function synth(prep) {
  const n = Math.round(DURATION * RATE);
  const L = new Float32Array(n), R = new Float32Array(n);
  const evs = departures(prep);
  for (const e of evs) {
    const f = pitchOf(e.u);
    const amp = (e.sig ? 0.09 : 0.013) * (0.55 + 0.45 * e.q);
    const tau = e.sig ? 0.55 : 0.2;
    const len = Math.min(n, Math.round(tau * 5 * RATE));
    const s0 = Math.round(e.t * RATE);
    const gl = Math.cos(((e.pan + 1) * Math.PI) / 4), gr = Math.sin(((e.pan + 1) * Math.PI) / 4);
    const w = (2 * Math.PI * f) / RATE;
    const att = 0.004 * RATE;
    for (let i = 0; i < len; i++) {
      const idx = s0 + i;
      if (idx < 0) continue;
      if (idx >= n) break;
      const env = Math.min(1, i / att) * Math.exp(-i / (tau * RATE));
      const ph = w * i;
      const v = amp * env * (Math.sin(ph) + 0.22 * Math.sin(2 * ph) + (e.sig ? 0.12 * Math.sin(3.01 * ph) : 0));
      L[idx] += v * gl;
      R[idx] += v * gr;
    }
  }
  // gentle ceiling: scale to -1 dBFS if needed, then 10 ms fades at the ends
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  const g = peak > 0.89 ? 0.89 / peak : 1;
  const fade = Math.round(0.01 * RATE);
  for (let i = 0; i < n; i++) {
    const fd = Math.min(1, i / fade, (n - 1 - i) / fade);
    L[i] *= g * fd; R[i] *= g * fd;
  }
  return { L, R, rate: RATE, events: evs.length, peak: peak * g };
}

export function wav({ L, R, rate }) {
  const n = L.length, bytes = n * 4;
  const b = Buffer.alloc(44 + bytes);
  b.write('RIFF', 0); b.writeUInt32LE(36 + bytes, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(2, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 4, 28); b.writeUInt16LE(4, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(bytes, 40);
  for (let i = 0; i < n; i++) {
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i])) * 32767), 44 + i * 4);
    b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i])) * 32767), 46 + i * 4);
  }
  return b;
}

// duration in seconds of a PCM WAV buffer (used by the tests)
export function wavDuration(buf) {
  const rate = buf.readUInt32LE(24), block = buf.readUInt16LE(32);
  let p = 12;
  while (p < buf.length - 8) {
    const id = buf.toString('ascii', p, p + 4), size = buf.readUInt32LE(p + 4);
    if (id === 'data') return size / block / rate;
    p += 8 + size;
  }
  return 0;
}
