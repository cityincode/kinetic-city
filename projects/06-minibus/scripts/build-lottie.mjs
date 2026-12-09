// src/character.js -> assets/minibus.json (Lottie, lottie-web) + jsx/Minibus_Build.jsx (After Effects)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLottie, toJSX } from '../src/character.js';

const PROJ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
fs.mkdirSync(path.join(PROJ, 'assets'), { recursive: true });
fs.mkdirSync(path.join(PROJ, 'jsx'), { recursive: true });
const lottie = toLottie();
fs.writeFileSync(path.join(PROJ, 'assets', 'minibus.json'), JSON.stringify(lottie));
fs.writeFileSync(path.join(PROJ, 'jsx', 'Minibus_Build.jsx'), toJSX().replace(/\n/g, '\r\n'));
console.log(`assets/minibus.json: ${lottie.layers.length} layers, ${lottie.op} frames @ ${lottie.fr} fps · jsx/Minibus_Build.jsx`);
