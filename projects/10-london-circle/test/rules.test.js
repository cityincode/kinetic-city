// House rules: palette from shared/house-style.json, no orange anywhere, no em dashes,
// no AI attribution, no key-like strings.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PALETTE, TINTS } from '../src/palette.js';
import { prepare, buildFrame } from '../src/scene.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEXT = new Set(['.js', '.mjs', '.json', '.md', '.html', '.css', '.txt', '.svg']);
function files(dir, out = []) {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n === '.git') continue;
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) files(p, out);
    else if (TEXT.has(path.extname(n)) || n === '.gitignore') out.push(p);
  }
  return out;
}
const all = files(ROOT);
const read = (p) => readFileSync(p, 'utf8');
const isRaw = (f) => f.includes(`${path.sep}raw${path.sep}`);

// orange family: hue 3..60 degrees with saturation over 0.35 (orange, amber, rust, salmon, ochre, mustard, gold)
export function isOrange(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d < 0.12) return false;
  const l = (max + min) / 2, s = d / (1 - Math.abs(2 * l - 1));
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  return s > 0.35 && h >= 3 && h <= 60;
}

test('palette matches shared/house-style.json', () => {
  const house = path.resolve(ROOT, '../../shared/house-style.json');
  if (!existsSync(house)) return;
  const hs = JSON.parse(read(house));
  for (const [k, v] of Object.entries(PALETTE)) assert.equal(v.toUpperCase(), hs.palette[k].toUpperCase(), k);
  for (const [k, v] of Object.entries(TINTS)) assert.equal(v.toUpperCase(), hs.tints[k].toUpperCase(), k);
});

test('the orange check works and the house palette passes', () => {
  // orange, amber, deep amber, salmon, ochre, rust, mustard: written without '#' so the file scan skips them
  for (const c of ['FF8000', 'FFA500', 'FFBF00', 'FA8072', 'CC7722', 'B7410E', 'E1AD01']) assert.ok(isOrange('#' + c), c);
  for (const c of Object.values({ ...PALETTE, ...TINTS })) assert.ok(!isOrange(c), c);
  // golds and warm yellows count as orange too (hue up to 60)
  for (const c of ['FFD329', 'E9C46A', 'D4AF37']) assert.ok(isOrange('#' + c), c);
});

test('no orange hex in any file', () => {
  for (const f of all) {
    if (isRaw(f)) continue; // TfL responses carry no colours
    for (const m of read(f).matchAll(/#[0-9A-Fa-f]{6}\b/g)) assert.ok(!isOrange(m[0]), `${m[0]} in ${path.relative(ROOT, f)}`);
  }
});

test('no orange in rendered frames (every colour in the SVG)', () => {
  const prep = prepare(JSON.parse(read(path.join(ROOT, 'data/circle.json'))));
  for (const opt of [{ frame: 150 }, { mode: 'poster', minute: 510 }, { mode: 'live', minute: 600 }]) {
    const { svg } = buildFrame(prep, opt);
    for (const c of new Set(svg.match(/#[0-9A-Fa-f]{6}\b/g))) assert.ok(!isOrange(c), c);
  }
});

const EM = String.fromCharCode(0x2014);
test('no em dashes in any text file', () => {
  for (const f of all) assert.ok(!read(f).includes(EM), path.relative(ROOT, f));
});

// built from parts so this file does not match itself
const B = String.raw`\b`;
const AI = new RegExp([B + 'cl' + 'aude' + B, 'anth' + 'ropic', 'co-authored' + '-by', 'generated (by|with) (an )?ai' + B].join('|'), 'i');
test('no AI attribution', () => {
  for (const f of all) if (!isRaw(f)) assert.doesNotMatch(read(f), AI, path.relative(ROOT, f));
});

test('no key-like strings', () => {
  const pats = [/app_key\s*[=:]/i, /app_id\s*[=:]/i, /api[_-]?key\s*[=:]\s*['"]?[A-Za-z0-9]{8,}/i, /\b[0-9a-f]{32}\b/i, /\bsk-[A-Za-z0-9]{16,}/, /\bAKIA[0-9A-Z]{16}\b/, /Bearer\s+[A-Za-z0-9._-]{20,}/];
  for (const f of all) {
    const s = read(f);
    for (const p of pats) assert.doesNotMatch(s, p, `${p} in ${path.relative(ROOT, f)}`);
  }
});
