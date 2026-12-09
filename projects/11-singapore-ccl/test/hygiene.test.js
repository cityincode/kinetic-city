// node --test : house rules over every file of the project, and over a rendered frame
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { prepare, buildFrame } from '../src/scene.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT = /\.(m?js|json|md|txt|csv|geojson|html|svg)$|^\.gitignore$/;
function* files(dir) {
  for (const e of readdirSync(dir)) {
    if (e === 'node_modules' || e === 'fonts') continue;
    const p = path.join(dir, e);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (TEXT.test(e)) yield p;
  }
}
const all = [...files(ROOT)].map((p) => [path.relative(ROOT, p), readFileSync(p, 'utf8')]);

// hue in degrees, saturation, lightness of a hex colour
function hsl(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
// orange family: orange, amber, rust, salmon, ochre, mustard: hue 5 to 58 degrees with real
// colour in it (chroma above 0.1, so warm greys such as paper #EDEAE2 do not count)
const chroma = (hex) => { const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255); return Math.max(...v) - Math.min(...v); };
const orangey = (hex) => { const [h] = hsl(hex); return chroma(hex) > 0.1 && h >= 5 && h <= 58; };

test('the orange test itself catches the orange family', () => {
  // written without the '#' so the file scan below does not trip on its own fixtures
  for (const h of ['FF8800', 'F5A623', 'B7410E', 'FA8072', 'CC7722', 'E1AD01', 'FF9F1C'].map((x) => '#' + x)) assert.ok(orangey(h), h);
  for (const h of ['#0E1A2B', '#EDEAE2', '#6C7480', '#E2367A', '#29C4D6', '#9B6BFF']) assert.ok(!orangey(h), h);
});

test('no orange hex in any project file', () => {
  for (const [f, s] of all) {
    if (f.startsWith(path.join('data', 'raw', 'html'))) continue; // third-party page cache, git-ignored
    for (const m of s.matchAll(/#[0-9a-fA-F]{6}\b/g)) assert.ok(!orangey(m[0]), `${f}: ${m[0]}`);
  }
});

test('no orange in rendered frames (every colour in the SVG)', () => {
  const ds = JSON.parse(readFileSync(path.join(ROOT, 'data/ccl.json'), 'utf8'));
  const prep = prepare(ds);
  for (const fr of [10, 60, 150, 300, 440]) {
    const { svg } = buildFrame(prep, fr);
    const cols = new Set(svg.match(/#[0-9a-fA-F]{6}\b/g));
    for (const c of cols) assert.ok(!orangey(c), `frame ${fr}: ${c}`);
  }
});

test('no em dash characters in any file', () => {
  const EM = String.fromCharCode(0x2014);
  for (const [f, s] of all) assert.ok(!s.includes(EM), f);
});

test('no key-like strings', () => {
  const pats = [
    /AccountKey["'\s:=]+[A-Za-z0-9+/=]{12,}/i, /X-Amz-(Signature|Security-Token|Credential)=/, /AKIA[0-9A-Z]{16}/,
    /\b(sk|pk|rk)_(live|test)_[A-Za-z0-9]{12,}/, /ghp_[A-Za-z0-9]{30,}/, /Bearer\s+[A-Za-z0-9._-]{20,}/, /api[_-]?key=[A-Za-z0-9]{12,}/i,
  ];
  for (const [f, s] of all) for (const p of pats) assert.ok(!p.test(s), `${f}: ${p}`);
});

test('no AI attribution', () => {
  const words = [['Cla', 'ude'], ['Anth', 'ropic'], ['generated ', 'by AI'], ['Co-Authored', '-By']].map((w) => new RegExp(w.join(''), 'i'));
  for (const [f, s] of all) {
    if (f.startsWith(path.join('data', 'raw'))) continue; // third-party data
    for (const w of words) assert.ok(!w.test(s), `${f}: ${w}`);
  }
});
