// Copy lottie-web's light SVG player (MIT) next to the live page, with its licence.
//   npm install && node scripts/vendor.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = path.join(PROJ, 'node_modules', 'lottie-web');
const version = JSON.parse(fs.readFileSync(path.join(pkg, 'package.json'), 'utf8')).version;
const dest = path.join(PROJ, 'live', 'vendor');
fs.mkdirSync(dest, { recursive: true });
fs.copyFileSync(path.join(pkg, 'build', 'player', 'lottie_light.min.js'), path.join(dest, 'lottie_light.min.js'));
fs.writeFileSync(path.join(dest, 'LICENSE-lottie-web.txt'),
  `lottie-web ${version} (build/player/lottie_light.min.js), https://github.com/airbnb/lottie-web\n\n` +
  fs.readFileSync(path.join(pkg, 'LICENSE.md'), 'utf8'));
console.log(`vendored lottie-web ${version} -> live/vendor/`);
