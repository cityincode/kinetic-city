// audio.js - the sound layer, generated: every scheduled departure in the day is one soft tone,
// pitched by the height of its station on the spiral (Hapjeong at the foot is lowest, Dangsan at
// the crown highest), panned by where the station sits in plan. No samples: sines, envelopes and
// a WAV writer. Pure functions: same dataset in, same bytes out.
//
// Layers
//   departures  one grain per departure (about 22,000 in the weekday), on a pentatonic scale
//               (sol la do re mi, the 평조 / major pentatonic set) over three octaves
//   the hero    the magenta train set's departures ring louder and longer, with an octave partial
//   crossings   departures onto either Han crossing add a quiet sub-octave, the river under it
//   the city    a low fifth whose level follows the line's real boardings in that hour

import { prepare, ring } from './scene.js';
import { departures } from './schedule.js';
import { FPS, FRAMES, DURATION, secondAt, minuteAt } from './timeline.js';

export const SR = 48000;
export const CHANNELS = 2;
export const SAMPLES = Math.round(DURATION * SR); // = FRAMES / FPS seconds, exactly

const PENTA = [0, 2, 4, 7, 9]; // semitones within the octave
const BASE = 196; // G3
export function pitchFor(h) {
  const steps = PENTA.length * 3; // three octaves
  const j = Math.round(Math.min(1, Math.max(0, h)) * steps);
  const oct = Math.floor(j / PENTA.length), deg = j % PENTA.length;
  return BASE * Math.pow(2, (oct * 12 + PENTA[deg]) / 12);
}

// The list of tones, before synthesis: [seconds, freq, gain, pan (-1..1), decay (s), kind]
export function events(ds, prep = prepare(ds)) {
  const n = prep.n;
  const zMin = prep.zOf(0), zMax = prep.zOf(prep.Stot);
  const crossFrom = new Set(ds.crossings.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
  const out = [];
  for (const [minute, i, dir, ri] of departures(ds.runs)) {
    const sec = secondAt(prep.win, minute);
    if (sec < 0 || sec >= DURATION) continue;
    const p = prep.pos[i], x = prep.s[p];
    const h = (prep.zOf(x) - zMin) / (zMax - zMin);
    const pan = Math.max(-1, Math.min(1, ring(prep.phiOf(x)).p[0] / 9.4)) * 0.7;
    const hero = prep.isHero[ri];
    const run = ds.runs[ri];
    const k = run.stops.findIndex((st) => st[2] === minute && st[0] === i);
    const next = run.stops[k + 1]?.[0];
    const crossing = next !== undefined && crossFrom.has(`${i}>${next}`);
    const f = pitchFor(h);
    out.push([sec, f, hero ? 0.11 : 0.016, pan, hero ? 0.16 : 0.09, hero ? 'hero' : 'dep']);
    if (crossing) out.push([sec, f / 2, 0.02, pan * 0.5, 0.35, 'river']);
    void dir; void n;
  }
  return out.sort((a, b) => a[0] - b[0]);
}

// Synthesis -> interleaved Float32Array [L, R, L, R, ...] of SAMPLES frames.
export function synth(ds, prep = prepare(ds)) {
  const L = new Float32Array(SAMPLES), R = new Float32Array(SAMPLES);
  const ev = events(ds, prep);
  for (const [sec, f, g, pan, decay, kind] of ev) {
    const s0 = Math.round(sec * SR);
    const len = Math.min(SAMPLES - s0, Math.round(decay * 6 * SR));
    const gl = g * Math.sqrt(0.5 * (1 - pan)), gr = g * Math.sqrt(0.5 * (1 + pan));
    // rotating phasors: fundamental, plus an octave (hero) or a soft third partial
    const w1 = (2 * Math.PI * f) / SR, w2 = (2 * Math.PI * f * (kind === 'hero' ? 2 : 3)) / SR;
    const p2 = kind === 'hero' ? 0.35 : 0.06;
    let c1 = 1, s1 = 0, c2 = 1, s2 = 0;
    const cw1 = Math.cos(w1), sw1 = Math.sin(w1), cw2 = Math.cos(w2), sw2 = Math.sin(w2);
    const att = Math.round(0.004 * SR), dk = Math.exp(-1 / (decay * SR));
    let env = 1;
    for (let j = 0; j < len; j++) {
      const a = j < att ? j / att : (env *= dk);
      const v = (s1 + p2 * s2) * a;
      L[s0 + j] += v * gl;
      R[s0 + j] += v * gr;
      let t = c1 * cw1 - s1 * sw1; s1 = s1 * cw1 + c1 * sw1; c1 = t;
      t = c2 * cw2 - s2 * sw2; s2 = s2 * cw2 + c2 * sw2; c2 = t;
    }
  }
  // the city: a low fifth following the line's boardings per hour (real), smoothed
  {
    const hourMax = Math.max(...ds.hourly.map((x) => x[1]));
    const level = (minute) => {
      const hb = minute < 360 ? 0 : minute >= 1440 ? ds.hourly.length - 1 : Math.floor(minute / 60) - 5;
      return ds.hourly[Math.max(0, Math.min(ds.hourly.length - 1, hb))][1] / hourMax;
    };
    const f1 = BASE / 4, f2 = (BASE / 4) * 1.5;
    let sm = 0;
    for (let j = 0; j < SAMPLES; j++) {
      const sec = j / SR;
      const minute = minuteAt(prep.win, sec * FPS);
      const inDay = minute >= ds.summary.firstMin && minute <= ds.summary.lastMin;
      const target = inDay ? 0.008 + 0.03 * level(minute) : 0;
      sm += (target - sm) * 0.00005;
      const v = sm * (Math.sin(2 * Math.PI * f1 * sec) + 0.6 * Math.sin(2 * Math.PI * f2 * sec + 0.7));
      L[j] += v; R[j] += v;
    }
  }
  // no compression: the day's real shape (quiet at dawn, dense at the peaks) is the dynamics.
  // Normalise the peak to -3 dBFS, with 10 ms fades at both ends.
  let peak = 0;
  for (let j = 0; j < SAMPLES; j++) peak = Math.max(peak, Math.abs(L[j]), Math.abs(R[j]));
  const gN = peak > 0 ? 0.708 / peak : 1;
  const fade = Math.round(0.01 * SR);
  const out = new Float32Array(SAMPLES * 2);
  for (let j = 0; j < SAMPLES; j++) {
    const fd = Math.min(1, j / fade, (SAMPLES - 1 - j) / fade);
    out[2 * j] = L[j] * gN * fd;
    out[2 * j + 1] = R[j] * gN * fd;
  }
  return { pcm: out, events: ev.length };
}

// 16-bit PCM WAV
export function wav(pcm, sr = SR, channels = CHANNELS) {
  const n = pcm.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * channels * 2, 28); buf.writeUInt16LE(channels * 2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(pcm[i] * 32767))), 44 + i * 2);
  return buf;
}

// Read back a WAV header: { sr, channels, frames, seconds }
export function wavInfo(buf) {
  const sr = buf.readUInt32LE(24), channels = buf.readUInt16LE(22), bits = buf.readUInt16LE(34);
  let off = 12;
  while (off < buf.length - 8) {
    const id = buf.toString('ascii', off, off + 4), size = buf.readUInt32LE(off + 4);
    if (id === 'data') { const frames = size / (channels * bits / 8); return { sr, channels, frames, seconds: frames / sr }; }
    off += 8 + size;
  }
  throw new Error('no data chunk');
}
export { FRAMES, FPS };
