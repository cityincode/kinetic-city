#!/usr/bin/env node
// fetch-data.mjs - TfL open data -> data/raw/ (cached) -> data/circle.json
//
//   node scripts/fetch-data.mjs            fetch what is not cached yet, then build
//   node scripts/fetch-data.mjs --offline  build from data/raw/ only (no network)
//   node scripts/fetch-data.mjs --refresh  ignore the cache and fetch everything again
//
// Sources (all keyless, Powered by TfL Open Data):
//   api.tfl.gov.uk  Line/circle/StopPoints, Line/circle/Route/Sequence/{outbound,inbound},
//                   Line/circle/Timetable/{stopId}?direction={outbound,inbound}  (72 boards)
//   crowding.data.tfl.gov.uk  Annual Station Counts 2023 (AC2023_AnnualisedEntryExit.xlsx)
//                             NUMBAT annualised boarders by line (NBT16-25)
// Requests are spaced by at least 700 ms and every response is cached under data/raw/.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { readSheet } from '../src/xlsx.js';
import { buildDataset, STATION_COUNTS } from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const args = new Set(process.argv.slice(2));
const OFFLINE = args.has('--offline'), REFRESH = args.has('--refresh');
const API = 'https://api.tfl.gov.uk';
const CROWD = 'https://crowding.data.tfl.gov.uk';
const UA = 'kinetic-city-circle/1.0 (static data build)';
const GAP = 700;

mkdirSync(path.join(RAW, 'timetable'), { recursive: true });

let last = 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, file, { binary = false } = {}) {
  const dest = path.join(RAW, file);
  if (existsSync(dest) && !REFRESH) return binary ? readFileSync(dest) : JSON.parse(readFileSync(dest, 'utf8'));
  if (OFFLINE) throw new Error(`offline and not cached: ${file}`);
  for (let attempt = 0; attempt < 4; attempt++) {
    const wait = last + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: binary ? '*/*' : 'application/json' } });
    if (res.status === 429 || res.status >= 500) {
      console.warn(`  ${res.status} on ${url}, backing off`);
      await sleep(5000 * (attempt + 1));
      continue;
    }
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(dest, buf);
    console.log(`  fetched ${file} (${(buf.length / 1024).toFixed(0)} KB)`);
    return binary ? buf : JSON.parse(buf.toString('utf8'));
  }
  throw new Error(`gave up on ${url}`);
}

console.log(OFFLINE ? 'building from data/raw/ (offline)' : 'fetching TfL open data (cached in data/raw/)');

const stopPoints = await get(`${API}/Line/circle/StopPoints`, 'stoppoints.json');
const seqOut = await get(`${API}/Line/circle/Route/Sequence/outbound`, 'route-sequence-outbound.json');
const seqIn = await get(`${API}/Line/circle/Route/Sequence/inbound`, 'route-sequence-inbound.json');

// the tea-cup path: outbound Hammersmith -> Edgware Road -> loop -> Edgware Road
const path37 = [];
for (const s of seqOut.stopPointSequences.slice().sort((a, b) => (a.prevBranchIds.length ? 1 : 0) - (b.prevBranchIds.length ? 1 : 0))) {
  for (const p of s.stopPoint) if (path37.at(-1) !== p.id) path37.push(p.id);
}
const ids = [...new Set(path37)];

const timetables = {};
for (const id of ids) {
  for (const dir of ['outbound', 'inbound']) {
    if (dir === 'inbound' && id === path37[0]) continue; // Hammersmith is the inbound terminus: no departures
    try {
      timetables[`${id}:${dir}`] = await get(`${API}/Line/circle/Timetable/${id}?direction=${dir}`, `timetable/${id}-${dir}.json`);
    } catch (e) {
      console.warn(`  no ${dir} board for ${id}: ${e.message}`);
    }
  }
}

const countsXlsx = await get(`${CROWD}/Annual%20Station%20Counts/2023/AC2023_AnnualisedEntryExit.xlsx`, 'AC2023_AnnualisedEntryExit.xlsx', { binary: true });
const counts = readSheet(countsXlsx);
let boarders = null;
try {
  boarders = readSheet(await get(`${CROWD}/NUMBAT/NBT16-25_AnnualisedBoarders_Outputs.xlsx`, 'NBT16-25_AnnualisedBoarders_Outputs.xlsx', { binary: true }));
} catch (e) {
  console.warn('  NUMBAT boarders not available:', e.message);
}

const ds = buildDataset({ stopPoints, seqOut, seqIn, timetables, counts, boarders, retrieved: new Date().toISOString().slice(0, 10) });
writeFileSync(path.join(ROOT, 'data', 'circle.json'), JSON.stringify(ds, null, 0).replace(/\],\[/g, '],\n['));
const s = ds.summary;
console.log(`data/circle.json: ${ds.stations.length} stations, ${ds.runs.length} weekday runs (${s.byDir.outbound} outbound, ${s.byDir.inbound} inbound)`);
console.log(`  first ${s.first}  last ${s.last}  peak ${s.peak.trains} trains at ${s.peak.time}  boards matched ${s.boardsMatched}/${s.boardsTotal}`);
console.log(`  ridership: ${STATION_COUNTS.year}, ${ds.stations.filter((x) => x.entex > 0).length}/${ds.stations.length} stations matched`);
