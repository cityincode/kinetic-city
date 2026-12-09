// node --test : the full-day clock, the soundtrack, the After Effects export, the live page's
// ODPT reader, and house rules over every file that would be committed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { prepare, minuteAt, secondsAt, FRAMES, FPS, DAY_F0, DAY_F1 } from '../src/scene.js';
import { departures, synthesize, master, encodeWav, wavInfo, degreeOf, hzOfDegree, STEPS, DURATION, PENTATONIC } from '../src/audio.js';
import { parseTrains, stationIndex, direction, trainUrl, ENDPOINTS } from '../src/odpt.js';
import { buildAeExport } from '../scripts/export-ae.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ds = JSON.parse(readFileSync(path.join(ROOT, 'data/yamanote.json'), 'utf8'));
const prep = prepare(ds);

// ------------------------------------------------------------------ 1. full day
test('clock: the clip runs from before the first train to after the last one', () => {
  const secs = FRAMES / FPS;
  assert.ok(secs >= 15 && secs <= 20, `clip is ${secs} s`);
  assert.ok(minuteAt(prep, 0) <= ds.summary.firstMin, 'starts before the first train');
  assert.ok(ds.summary.firstMin - minuteAt(prep, 0) <= 15, 'and not long before it');
  assert.ok(minuteAt(prep, FRAMES - 1) >= ds.summary.lastMin, 'ends after the last arrival');
  for (const r of ds.runs) {
    const a = secondsAt(prep, r.stops[0][2]), b = secondsAt(prep, r.stops[r.stops.length - 1][1]);
    assert.ok(a >= 0 && b <= secs, `${r.no} inside the clip`);
  }
  // inverse of minuteAt on the running part
  for (const f of [DAY_F0, 100, 250, DAY_F1]) assert.ok(Math.abs(secondsAt(prep, minuteAt(prep, f)) * FPS - f) < 1e-6);
  assert.ok(secondsAt(prep, 465) < 4, 'the 07:45 peak comes early in the clip');
});

// ------------------------------------------------------------------ 2. sound
test('audio: pentatonic pitch rises with the station height', () => {
  assert.equal(degreeOf(0), 0);
  assert.equal(degreeOf(1), STEPS - 1);
  let last = 0;
  for (let d = 0; d < STEPS; d++) {
    const hz = hzOfDegree(d);
    assert.ok(hz > last, 'monotonic');
    const semis = Math.round(12 * Math.log2(hz / hzOfDegree(0)));
    assert.ok(PENTATONIC.includes(((semis % 12) + 12) % 12), `degree ${d} on the scale`);
    last = hz;
  }
});

test('audio: one tone per departure; dense moments are louder but never clip', () => {
  const ev = departures(ds);
  assert.equal(ev.length, ds.runs.reduce((a, r) => a + r.stops.length - 1, 0));
  // synthetic: 2 s of sparse tones then 2 s of a very dense chord
  const evs = [];
  for (let k = 0; k < 8; k++) evs.push({ t: k * 0.25, s: k % 30, dir: 'inner' });
  for (let k = 0; k < 4000; k++) evs.push({ t: 2 + (k % 2000) / 1000, s: (k * 7) % 30, dir: k % 2 ? 'inner' : 'outer' });
  const mixed = synthesize(evs, { secondsOf: (m) => m, heightOf: (s) => s / 29, duration: 4, sr: 8000 });
  const out = master(mixed, { ceiling: 0.89 });
  let pk = 0, a = 0, b = 0;
  for (let n = 0; n < out.L.length; n++) {
    pk = Math.max(pk, Math.abs(out.L[n]), Math.abs(out.R[n]));
    if (n < 16000) a += out.L[n] ** 2; else b += out.L[n] ** 2;
  }
  assert.ok(pk <= 0.89 + 1e-6, `peak ${pk}`);
  assert.ok(b > a * 4, 'dense half is clearly louder');
  const wav = encodeWav(out);
  const info = wavInfo(wav);
  assert.deepEqual([info.sr, info.channels, info.bits, info.frames], [8000, 2, 16, 32000]);
});

test('audio: the rendered WAV and the MP4 soundtrack last exactly as long as the video', (t) => {
  const wavPath = path.join(ROOT, 'renders/07-yamanote.wav');
  if (!existsSync(wavPath)) return t.skip('renders/07-yamanote.wav not rendered yet (npm run audio)');
  const info = wavInfo(readFileSync(wavPath));
  assert.equal(info.channels, 2);
  assert.ok(Math.abs(info.seconds - DURATION) < 1 / 1000, `wav ${info.seconds} s vs video ${DURATION} s`);
  const mp4 = path.join(ROOT, 'renders/07-yamanote.mp4');
  let probe;
  try {
    probe = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration,nb_frames', '-of', 'json', mp4], { encoding: 'utf8' }));
  } catch {
    return t.skip('ffprobe or the MP4 not available');
  }
  const v = probe.streams.find((s) => s.codec_type === 'video'), a = probe.streams.find((s) => s.codec_type === 'audio');
  assert.ok(v && a, 'MP4 has video and audio');
  assert.equal(a.codec_name, 'aac');
  assert.equal(+v.nb_frames, FRAMES);
  assert.ok(Math.abs(+a.duration - +v.duration) < 0.05, `audio ${a.duration} s vs video ${v.duration} s`);
});

// ------------------------------------------------------------------ 3. After Effects bridge
test('ae export: geometry and aggregate counts only, inside the comp', () => {
  const ae = buildAeExport(ds);
  assert.equal(ae.stations.length, 30);
  assert.ok(!('runs' in ae) && !JSON.stringify(ae).includes('"stops"'), 'no runs');
  const inside = ([x, y]) => x > -50 && x < ae.comp.width + 50 && y > -50 && y < ae.comp.height + 50;
  for (const s of ae.stations) assert.ok(inside(s.point) && inside(s.label) && s.floor.every(inside), s.code);
  assert.equal(Math.max(...ae.buckets.total), ds.summary.peak.trains);
  assert.equal(ae.buckets.inner.length, ae.buckets.total.length);
  assert.equal(ae.dots.ranks.length, ae.dots.slots);
  // the committed file matches what the exporter makes now
  const onDisk = path.join(ROOT, 'data/ae-export.json');
  if (existsSync(onDisk)) assert.deepEqual(JSON.parse(readFileSync(onDisk, 'utf8')), JSON.parse(JSON.stringify(ae)));
});

test('ae script: parses, and stays ES3 (no let/const/arrows/templates/JSON/forEach)', () => {
  const src = readFileSync(path.join(ROOT, 'jsx/Yamanote_Build.jsx'), 'utf8');
  new vm.Script(src); // syntax
  const code = src.replace(/\/\/.*$/gm, '').replace(/"(?:[^"\\]|\\.)*"/g, '""');
  for (const [re, what] of [[/\b(let|const)\s/, 'let/const'], [/=>/, 'arrow'], [/`/, 'template'], [/\bJSON\./, 'JSON'], [/\.forEach\(/, 'forEach'], [/,\s*[\]}]/, 'trailing comma']]) {
    assert.ok(!re.test(code), `ES3: ${what}`);
  }
});

// ------------------------------------------------------------------ 4. live page
test('odpt: station ids, direction, positions', () => {
  const ids = ['Tokyo', 'Kanda', 'Akihabara', 'Okachimachi', 'Ueno', 'Uguisudani', 'Nippori', 'NishiNippori', 'Tabata', 'Komagome',
    'Sugamo', 'Otsuka', 'Ikebukuro', 'Mejiro', 'Takadanobaba', 'ShinOkubo', 'Shinjuku', 'Yoyogi', 'Harajuku', 'Shibuya',
    'Ebisu', 'Meguro', 'Gotanda', 'Osaki', 'Shinagawa', 'TakanawaGateway', 'Tamachi', 'Hamamatsucho', 'Shimbashi', 'Yurakucho'];
  ids.forEach((id, i) => assert.equal(stationIndex(`odpt.Station:JR-East.Yamanote.${id}`), i, id));
  assert.equal(stationIndex(null), -1);
  assert.equal(direction(29, 0), 'inner');
  assert.equal(direction(0, 29), 'outer');
  assert.equal(direction(5, 5, 'odpt.RailDirection:JR-East.OuterLoop'), 'outer');
  const now = Date.parse('2026-12-09T08:00:00Z');
  const seen = new Map();
  const recs = [
    { 'odpt:trainNumber': '1', 'odpt:fromStation': 'odpt.Station:JR-East.Yamanote.Shinjuku', 'odpt:toStation': 'odpt.Station:JR-East.Yamanote.ShinOkubo', 'dc:date': '2026-12-09T07:59:00Z' },
    { 'odpt:trainNumber': '2', 'odpt:fromStation': 'odpt.Station:JR-East.Yamanote.Osaki', 'odpt:toStation': null, 'dc:date': '2026-12-09T08:00:00Z' },
    { 'odpt:trainNumber': '3', 'odpt:railway': 'odpt.Railway:JR-East.ChuoRapid', 'odpt:fromStation': 'odpt.Station:JR-East.ChuoRapid.Shinjuku' },
  ];
  const tr = parseTrains(recs, { link: ds.link, now, seen });
  assert.equal(tr.length, 2);
  assert.deepEqual([tr[0].a, tr[0].b, tr[0].dir], [16, 15, 'outer']);
  assert.ok(tr[0].f > 0.3 && tr[0].f < 0.7, `one minute into a two minute link: ${tr[0].f}`);
  assert.equal(tr[1].dwell, true);
  assert.ok(trainUrl(ENDPOINTS.standard, 'k').startsWith('https://api.odpt.org/api/v4/odpt:Train?'));
});

// ------------------------------------------------------------------ house rules over what would be committed
function committable() {
  try {
    const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', '.'], { cwd: ROOT, encoding: 'utf8' });
    return out.split('\n').filter(Boolean);
  } catch {
    const files = [];
    const walk = (d) => {
      for (const e of readdirSync(path.join(ROOT, d))) {
        const rel = d ? `${d}/${e}` : e;
        if (/^(node_modules|data\/raw\/html|renders\/\.frames)$/.test(rel)) continue;
        if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel); else files.push(rel);
      }
    };
    walk('');
    return files.filter((f) => !/^(data\/raw\/jreast-timetable\.json|data\/yamanote\.json)$/.test(f));
  }
}
const TEXT = /\.(js|mjs|jsx|json|html|css|md|txt|svg)$|(^|\/)\.gitignore$/;
const files = committable();
const texts = files.filter((f) => TEXT.test(f) && !/fonts\//.test(f)).map((f) => [f, readFileSync(path.join(ROOT, f), 'utf8')]);

test('committed files: no per-train JR East timetable, and none of it in live/ jsx/ or the AE export', () => {
  assert.ok(files.length > 10);
  for (const f of ['data/raw/jreast-timetable.json', 'data/yamanote.json']) assert.ok(!files.includes(f), `${f} must stay git-ignored`);
  for (const [f, s] of texts.filter(([f]) => /^(live\/|jsx\/|data\/ae-export\.json)/.test(f))) {
    assert.ok(!/yamanote\.json['"]/.test(s.replace(/yamanote-model\.json/g, '')), `${f} does not load the timetable dataset`);
    assert.ok(!/"(runs|stops|trains)"\s*:/.test(s), `${f} carries no runs`);
    assert.ok(!/\b\d{3,4}[A-Z]\b/.test(s), `${f} carries no JR train numbers`);
  }
});

test('committed files: no API key or token strings', () => {
  const pats = [
    /consumerKey=(?!\$\{)[A-Za-z0-9_-]{12,}/, // a literal key in a URL
    /ODPT_KEY\s*[=:]\s*['"]?[A-Za-z0-9_-]{12,}/,
    /setItem\([^,]+,\s*['"][A-Za-z0-9_-]{12,}['"]/,
    /\b[a-f0-9]{48,}\b/, // long hex secrets
  ];
  for (const [f, s] of texts) for (const re of pats) assert.ok(!re.test(s), `${f} matches ${re}`);
});

const hue = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  if (d === 0) return { h: 0, s: 0 };
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s: d / mx };
};
test('committed files: no orange-family hex colour, no em dash', () => {
  const house = readFileSync(path.join(ROOT, '../../shared/house-style.json'), 'utf8');
  for (const [f, s] of [...texts.filter(([f]) => !/\.svg$/.test(f)), ['shared/house-style.json', house]]) {
    assert.ok(!s.includes(String.fromCharCode(0x2014)), `${f}: em dash`);
    for (const hex of new Set(s.match(/#[0-9a-fA-F]{6}\b/g) || [])) {
      const { h, s: sat } = hue(hex);
      assert.ok(!(sat > 0.25 && h >= 10 && h <= 65), `${f}: orange-family colour ${hex}`);
    }
  }
});
