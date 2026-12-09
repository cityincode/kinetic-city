#!/usr/bin/env node
// fetch-odpt.mjs - the keyed alternative: the Yamanote weekday TrainTimetable from ODPT
// (Public Transportation Open Data Center, https://developer.odpt.org/), converted to the same
// runs format as data/yamanote.json. Not used by the default build, which reads JR East's own
// published timetables (scripts/fetch-data.mjs) and needs no key.
//
//   ODPT_KEY=... node scripts/fetch-odpt.mjs            # -> data/raw/odpt-traintimetable.json
//                                                       #    data/yamanote-odpt.json
//   ODPT_ENDPOINT=https://api.odpt.org/api/v4 (default) or the challenge endpoint
//   then: node scripts/render.mjs --data data/yamanote-odpt.json
//
// The key is read from the environment only. It is never written to disk or printed: the raw
// file stores the response body, and every logged URL has the key replaced by "REDACTED".
// Registering for a key is up to you (https://developer.odpt.org/); this repo holds none.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATIONS, buildDataset } from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const KEY = process.env.ODPT_KEY;
const ENDPOINT = (process.env.ODPT_ENDPOINT || 'https://api.odpt.org/api/v4').replace(/\/$/, '');
const TODAY = new Date().toISOString().slice(0, 10);

if (!KEY) {
  console.error('ODPT_KEY is not set. This script only runs with a key you registered yourself;');
  console.error('the default build (npm run fetch) uses JR East published timetables and needs none.');
  process.exit(2);
}

const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, '');
const BY_NAME = new Map(STATIONS.map((s, i) => [norm(s.en), i]));
// odpt.Station:JR-East.Yamanote.NishiNippori -> 7
export const stationIndex = (id) => BY_NAME.get(norm(String(id).split('.').pop())) ?? -1;
const toMin = (hhmm) => {
  if (!hhmm) return null;
  let [h, m] = hhmm.split(':').map(Number);
  if (h < 3) h += 24;
  return h * 60 + m;
};

// ODPT TrainTimetable object -> { no, stops: [[station, arr, dep]] }
export function odptToRun(o) {
  const stops = [];
  for (const e of o['odpt:trainTimetableObject'] || []) {
    const st = stationIndex(e['odpt:departureStation'] || e['odpt:arrivalStation']);
    if (st < 0) continue;
    stops.push([st, toMin(e['odpt:arrivalTime']), toMin(e['odpt:departureTime'])]);
  }
  return { no: o['odpt:trainNumber'] || o['owl:sameAs'], days: o['odpt:calendar'] || '', stops };
}

const url = `${ENDPOINT}/odpt:TrainTimetable?odpt:railway=odpt.Railway:JR-East.Yamanote&odpt:calendar=odpt.Calendar:Weekday&acl:consumerKey=${encodeURIComponent(KEY)}`;
const shown = url.replace(encodeURIComponent(KEY), 'REDACTED');
console.log('GET', shown);
const res = await fetch(url, { headers: { 'User-Agent': 'kinetic-city-portfolio/1.0' } });
if (res.status !== 200) {
  console.error(`ODPT answered ${res.status} for ${shown}`);
  process.exit(1);
}
const body = await res.json();
mkdirSync(RAW, { recursive: true });
writeFileSync(path.join(RAW, 'odpt-traintimetable.json'), JSON.stringify({ source: 'ODPT TrainTimetable', endpoint: ENDPOINT, retrieved: TODAY, licence: 'ODPT Basic License (see developer.odpt.org)', body }) + '\n');

const trains = body.map(odptToRun).filter((r) => r.stops.length >= 2).map((r) => ({ ...r, days: '平日' }));
const wd = JSON.parse(readFileSync(path.join(RAW, 'wikidata-stations.json'), 'utf8'));
const rid = JSON.parse(readFileSync(path.join(RAW, 'jreast-ridership.json'), 'utf8'));
const ds = buildDataset({ wd, rid, tt: { source: 'ODPT TrainTimetable (JR East Yamanote, weekday)', url: ENDPOINT, edition: TODAY.slice(2, 4) + TODAY.slice(5, 7), licence: 'ODPT Basic License', retrieved: TODAY, boards: [], trains } });
writeFileSync(path.join(ROOT, 'data', 'yamanote-odpt.json'), JSON.stringify(ds) + '\n');
console.log(`data/yamanote-odpt.json: ${ds.runs.length} runs, ${ds.summary.first} to ${ds.summary.last}, peak ${ds.summary.peak.trains} at ${ds.summary.peak.time}`);
if (existsSync(path.join(ROOT, 'data', 'yamanote.json'))) {
  const a = JSON.parse(readFileSync(path.join(ROOT, 'data', 'yamanote.json'), 'utf8'));
  console.log(`compare: JR East published timetable has ${a.runs.length} runs, peak ${a.summary.peak.trains} at ${a.summary.peak.time}`);
}
