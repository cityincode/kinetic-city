// audio.js: the soundtrack, synthesised from the same day the video draws. Pure functions,
// no I/O, no samples, no audio libraries: Float32 arrays in, a 16-bit PCM WAV buffer out.
//
// Every departure of every run is one soft, short tone. Its pitch is the departing station's
// height on the spiral (src/scene.js stationU): JY01 Tokyo at the foot is the lowest note,
// JY30 Yurakucho at the crown the highest, on a major pentatonic scale over three octaves, so
// any number of departures at once stays consonant. A single train climbing the ramp is a
// rising arpeggio; the morning peak is a dense shimmering chord; after the last train the
// tower goes quiet. Inner-loop departures sit a little left, outer-loop a little right; the
// magenta train set adds a quiet octave above its own notes.
//
// The tones are plain sine partials with a short attack and an exponential decay. They are
// not, and do not imitate, any JR station departure melody (発車メロディ).

import { stationU, secondsAt, FRAMES, FPS } from './scene.js';
import { hash01 } from './geometry.js';

export const SR = 48000;
export const DURATION = FRAMES / FPS; // seconds, exactly the video
export const PENTATONIC = [0, 2, 4, 7, 9]; // major pentatonic, semitones
export const BASE_HZ = 146.83; // D3
export const STEPS = 16; // scale degrees used: D3 ... D6

// scale degree (0 = foot, STEPS - 1 = crown) and frequency for a height u in [0, 1]
export const degreeOf = (u) => Math.round(Math.min(1, Math.max(0, u)) * (STEPS - 1));
export function hzOfDegree(d) {
  const semis = 12 * Math.floor(d / 5) + PENTATONIC[d % 5];
  return BASE_HZ * Math.pow(2, semis / 12);
}

// All departures in the dataset as { t (minute of the service day), s (station), dir, hero }.
// A departure is every stop of a run except its last (where the run ends).
export function departures(ds, isHero = []) {
  const out = [];
  ds.runs.forEach((r, i) => {
    for (let k = 0; k < r.stops.length - 1; k++) out.push({ t: r.stops[k][2], s: r.stops[k][0], dir: r.dir, hero: !!isHero[i] });
  });
  return out.sort((a, b) => a.t - b.t || a.s - b.s);
}

// One tone, mono, envelope included: soft sine with a quiet second and third partial.
// Lower notes ring a little longer and a little louder (rough equal-loudness balance).
function toneTable(hz, sr) {
  const tau = 0.16 * Math.pow(220 / hz, 0.35); // decay time constant, s
  const len = Math.ceil((tau * 6 + 0.01) * sr);
  const att = Math.round(0.006 * sr);
  const amp = Math.pow(300 / hz, 0.3);
  const out = new Float32Array(len);
  const w = (2 * Math.PI * hz) / sr;
  for (let n = 0; n < len; n++) {
    const env = (n < att ? n / att : 1) * Math.exp(-n / (tau * sr));
    const ph = w * n;
    out[n] = amp * env * (Math.sin(ph) + 0.22 * Math.sin(2 * ph) * Math.exp(-n / (0.05 * sr)) + 0.06 * Math.sin(3 * ph));
  }
  return out;
}

// Mix the departures into a stereo buffer of `duration` seconds.
//   secondsOf(minute) places a departure on the clip's clock (the video's linear day clock).
//   heightOf(station) is the station's spiral height in [0, 1].
//   gainOf(minute) (optional) scales each tone, e.g. by how busy the loop is at that minute.
export function synthesize(events, { secondsOf, heightOf, gainOf = () => 1, duration = DURATION, sr = SR, minuteSpan = 0 }) {
  const N = Math.round(duration * sr);
  const L = new Float32Array(N), R = new Float32Array(N);
  const tables = new Map();
  const table = (d) => {
    if (!tables.has(d)) tables.set(d, toneTable(hzOfDegree(d), sr));
    return tables.get(d);
  };
  const pan = { inner: -0.32, outer: 0.32 };
  events.forEach((e, j) => {
    // the timetable gives whole minutes: spread onsets inside their minute (deterministic) so
    // simultaneous departures on the same note do not stack in phase
    const t = secondsOf(e.t + (minuteSpan ? hash01(j * 7919 + e.s) * minuteSpan : 0));
    const n0 = Math.round(t * sr);
    if (n0 >= N || n0 < -sr) return;
    const d = degreeOf(heightOf(e.s));
    const p = pan[e.dir] ?? 0;
    const ge = gainOf(e.t);
    const gl = Math.cos(((p + 1) * Math.PI) / 4), gr = Math.sin(((p + 1) * Math.PI) / 4);
    const voices = [[table(d), 1]];
    if (e.hero) voices.push([table(d + 5), 0.45]); // an octave up
    for (const [tb, g] of voices) {
      const a = Math.max(0, -n0), b = Math.min(tb.length, N - n0);
      for (let n = a; n < b; n++) {
        const v = tb[n] * g * ge;
        L[n0 + n] += v * gl;
        R[n0 + n] += v * gr;
      }
    }
  });
  return { L, R, sr };
}

// Loudness and safety: set the loudest 400 ms window to `targetRms`, then a look-ahead peak
// limiter (instant gain reduction prepared 5 ms ahead, 180 ms release) to `ceiling`, then short
// fades at both ends. Dense moments get louder than sparse ones, but never clip.
export function master({ L, R, sr }, { targetRms = 0.2, ceiling = 0.89 } = {}) {
  const N = L.length;
  const win = Math.round(0.4 * sr);
  let maxRms = 0;
  for (let s = 0; s < N; s += win / 2) {
    let acc = 0;
    const e = Math.min(N, s + win);
    for (let n = s; n < e; n++) acc += L[n] * L[n] + R[n] * R[n];
    maxRms = Math.max(maxRms, Math.sqrt(acc / (2 * Math.max(1, e - s))));
  }
  const pre = maxRms > 0 ? targetRms / maxRms : 1;
  const g = new Float32Array(N);
  for (let n = 0; n < N; n++) {
    const pk = Math.max(Math.abs(L[n]), Math.abs(R[n])) * pre;
    g[n] = pk > ceiling ? ceiling / pk : 1;
  }
  // look-ahead: a gain dip starts `ahead` samples before the peak and ramps down linearly
  const ahead = Math.round(0.005 * sr);
  for (let n = N - 2; n >= 0; n--) g[n] = Math.min(g[n], g[n + 1] + (1 - g[n + 1]) / ahead);
  // release: recover slowly after the peak
  const rel = 1 - Math.exp(-1 / (0.18 * sr));
  for (let n = 1; n < N; n++) g[n] = Math.min(g[n], g[n - 1] + (1 - g[n - 1]) * rel);
  const fade = Math.round(0.02 * sr), fadeOut = Math.round(0.4 * sr);
  for (let n = 0; n < N; n++) {
    let f = g[n] * pre;
    if (n < fade) f *= n / fade;
    if (n > N - fadeOut) f *= (N - n) / fadeOut;
    L[n] = Math.max(-ceiling, Math.min(ceiling, L[n] * f));
    R[n] = Math.max(-ceiling, Math.min(ceiling, R[n] * f));
  }
  return { L, R, sr, pre };
}

// 16-bit PCM stereo WAV (RIFF), little endian.
export function encodeWav({ L, R, sr }) {
  const N = L.length, bytes = N * 4;
  const buf = new Uint8Array(44 + bytes);
  const dv = new DataView(buf.buffer);
  const str = (o, s) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
  str(0, 'RIFF'); dv.setUint32(4, 36 + bytes, true); str(8, 'WAVE');
  str(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 2, true);
  dv.setUint32(24, sr, true); dv.setUint32(28, sr * 4, true); dv.setUint16(32, 4, true); dv.setUint16(34, 16, true);
  str(36, 'data'); dv.setUint32(40, bytes, true);
  for (let n = 0, o = 44; n < N; n++, o += 4) {
    dv.setInt16(o, Math.round(Math.max(-1, Math.min(1, L[n])) * 32767), true);
    dv.setInt16(o + 2, Math.round(Math.max(-1, Math.min(1, R[n])) * 32767), true);
  }
  return buf;
}

// Read the header of a WAV buffer: { sr, channels, bits, frames, seconds }
export function wavInfo(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const tag = (o) => String.fromCharCode(buf[o], buf[o + 1], buf[o + 2], buf[o + 3]);
  if (tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file');
  let o = 12, fmt = null;
  while (o + 8 <= buf.length) {
    const id = tag(o), size = dv.getUint32(o + 4, true);
    if (id === 'fmt ') fmt = { channels: dv.getUint16(o + 10, true), sr: dv.getUint32(o + 12, true), bits: dv.getUint16(o + 22, true) };
    if (id === 'data') {
      const frames = size / (fmt.channels * (fmt.bits / 8));
      return { ...fmt, frames, seconds: frames / fmt.sr };
    }
    o += 8 + size + (size & 1);
  }
  throw new Error('no data chunk');
}

// The whole soundtrack for a prepared scene: departures -> tones -> master -> stereo buffers.
export function soundtrack(prep, opt = {}) {
  const { u } = stationU(prep.ds);
  const events = departures(prep.ds, prep.isHero);
  // a gentle expander: each tone is scaled by trains on the loop at its minute / the peak, so the
  // rush hours stand out from the midday plateau and the first and last trains are hushed
  const prof = prep.ds.profile, pmax = Math.max(...prof.map((q) => q[1]));
  const busy = (m) => {
    const i = Math.max(0, Math.min(prof.length - 2, Math.floor((m - prof[0][0]) / 5)));
    const f = Math.max(0, Math.min(1, (m - prof[i][0]) / 5));
    return (prof[i][1] + (prof[i + 1][1] - prof[i][1]) * f) / pmax;
  };
  const mixed = synthesize(events, {
    secondsOf: (m) => secondsAt(prep, m),
    heightOf: (s) => u[s],
    gainOf: (m) => 0.15 + 0.85 * busy(m),
    minuteSpan: 1,
    ...opt,
  });
  return { ...master(mixed, opt), events: events.length };
}
