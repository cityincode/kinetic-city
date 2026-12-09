#!/usr/bin/env node
// fetch-data.mjs - Seoul Metro Line 2 in real open data, cached in data/raw/, then reduced to
// data/line2.json. Rendering never touches the network.
//
//   node scripts/fetch-data.mjs            # download what is missing -> data/raw/, then process
//   node scripts/fetch-data.mjs --offline  # only re-process what is already in data/raw/
//   node scripts/fetch-data.mjs --refresh  # download everything again (newer editions included)
//
// Sources (no account, no key; file downloads from data.go.kr need no login):
//   timetable  data.go.kr 15098251  서울교통공사_서울 도시철도 열차운행시각표 (CSV, CP949)
//   ridership  data.go.kr 15048032  서울교통공사_역별 일별 시간대별 승하차인원 정보 (CSV, CP949)
//   stations   Wikidata SPARQL (CC0): Korean and English labels, coordinates
//
// data.go.kr serves a file in two steps: the dataset page names the current file
// (publicDataDetailPk), selectFileDataDownload.do turns that into an atchFileId, and
// cmm/fileDownload.do returns the bytes. The script resolves all three each run, so a newer
// edition is picked up automatically, and records the file name and date in the dataset.
//
// The two full national files (32 MB and about 25 MB) are cached as data/raw/*-all.csv and
// git-ignored for size only; the Line 2 extracts written next to them are committed.

import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATIONS, BRANCHES, LINE_QID, parseCSV, decodeKR, timetableRows, buildTrips, ridershipRows, isWeekday, buildDataset } from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const UA = 'kinetic-city-portfolio/1.0';
const OFFLINE = process.argv.includes('--offline');
const REFRESH = process.argv.includes('--refresh'); // download the national files again even if extracts exist
const GAP_MS = 500;
const TODAY = new Date().toISOString().slice(0, 10);

mkdirSync(RAW, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url, { accept, binary } = {}) {
  for (let attempt = 1; ; attempt++) {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA, ...(accept ? { Accept: accept } : {}) } });
      if (res.status !== 200) throw new Error(`${res.status} ${url}`);
      const body = binary ? Buffer.from(await res.arrayBuffer()) : await res.text();
      return { body, headers: res.headers };
    } catch (e) {
      if (attempt >= 3) throw e;
      console.warn(`  retry ${attempt}: ${e.message}`);
      await sleep(2000 * attempt);
    }
  }
}
const readJSON = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const writeJSON = (f, o) => writeFileSync(f, JSON.stringify(o, null, 1) + '\n');

// ------------------------------------------------------------------ data.go.kr file download
async function dataGoKr(pk, file) {
  const out = path.join(RAW, file);
  const metaFile = out.replace(/\.csv$/, '.meta.json');
  if (existsSync(out) && !REFRESH) return { text: decodeKR(readFileSync(out)), meta: readJSON(metaFile) };
  if (OFFLINE) throw new Error(`missing ${file}; run without --offline`);
  const page = (await get(`https://www.data.go.kr/data/${pk}/fileData.do`)).body;
  const m = new RegExp(`fn_fileDataDown\\('${pk}',\\s*'(uddi:[^']+)'`).exec(page);
  if (!m) throw new Error(`data.go.kr ${pk}: no download button on the dataset page`);
  const title = (/파일데이터명[\s\S]*?<td[^>]*>\s*([^<]+?)\s*<\/td>/.exec(page) || [])[1] || '';
  const q = new URLSearchParams({ publicDataPk: pk, publicDataDetailPk: m[1], atchFileId: '', fileDetailSn: '1', publicDataTyCode: 'PR0051' });
  const info = JSON.parse((await get(`https://www.data.go.kr/tcs/dss/selectFileDataDownload.do?${q}`)).body);
  if (!info.status) throw new Error(`data.go.kr ${pk}: download refused`);
  const d = info.dataSetFileDetailInfo || {};
  const url = `https://www.data.go.kr/cmm/cmm/fileDownload.do?atchFileId=${info.atchFileId}&fileDetailSn=${info.fileDetailSn}&insertDataPrcus=N`;
  console.log(`  ${pk}: downloading ${d.dataNm || title} ...`);
  const r = await get(url, { binary: true });
  const cd = r.headers.get('content-disposition') || '';
  // the header carries UTF-8 bytes, which fetch hands over as Latin-1 characters
  const fname = Buffer.from(decodeURIComponent((/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(cd) || [])[1] || ''), 'latin1').toString('utf8');
  writeFileSync(out, r.body);
  const meta = {
    dataset: pk, page: `https://www.data.go.kr/data/${pk}/fileData.do`, name: d.dataNm || title, file: fname,
    provider: '서울교통공사 (Seoul Metro)', updated: d.updtDt || d.confmDt || null, bytes: r.body.length, retrieved: TODAY,
    licence: '이용허락범위 제한 없음 (use permitted without restriction), data.go.kr',
  };
  writeJSON(metaFile, meta);
  return { text: decodeKR(r.body), meta };
}

// ------------------------------------------------------------------ 1. stations (Wikidata)
async function wikidata() {
  const out = path.join(RAW, 'wikidata-stations.json');
  if ((existsSync(out) && !REFRESH) || OFFLINE) return readJSON(out);
  const items = [...STATIONS, ...BRANCHES.flatMap((b) => b.stations)];
  const values = items.map((s) => `wd:${s.qid}`).join(' ');
  const q = `SELECT ?item ?ko ?en ?coord WHERE {
    VALUES ?item { ${values} }
    OPTIONAL { ?item wdt:P625 ?coord }
    OPTIONAL { ?item rdfs:label ?ko FILTER(lang(?ko) = "ko") }
    OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") }
  }`;
  const r = await get('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { accept: 'application/sparql-results+json' });
  const seen = new Set();
  const rows = [];
  for (const b of JSON.parse(r.body).results.bindings) {
    const qid = b.item.value.split('/').pop();
    if (seen.has(qid)) continue; // an item with two coordinates: keep the first
    seen.add(qid);
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord?.value || '');
    rows.push({ qid, ko: b.ko?.value ?? null, en: b.en?.value ?? null, lon: m ? +m[1] : null, lat: m ? +m[2] : null });
  }
  rows.sort((a, b) => a.qid.localeCompare(b.qid));
  writeJSON(out, { source: 'Wikidata Query Service (CC0)', line: LINE_QID, retrieved: TODAY, rows });
  return readJSON(out);
}

// ------------------------------------------------------------------ 2. timetable
async function timetable() {
  const ext = path.join(RAW, 'line2-timetable-weekday.csv');
  const extMeta = path.join(RAW, 'line2-timetable-weekday.meta.json');
  // the committed extract is used as is unless the full file is cached or --refresh asks for it
  if (!existsSync(ext) || (!OFFLINE && (REFRESH || existsSync(path.join(RAW, 'timetable-all.csv'))))) {
    try {
      const { text, meta } = await dataGoKr('15098251', 'timetable-all.csv');
      const rows = parseCSV(text);
      const keep = [rows[0], ...rows.slice(1).filter((c) => c[1] === '2' && c[4] === 'DAY')];
      writeFileSync(ext, keep.map((c) => c.map(csvField).join(',')).join('\n') + '\n');
      writeJSON(extMeta, { ...meta, extract: 'line 2 (호선 = 2), weekday (주중주말 = DAY) rows only, re-encoded UTF-8', rows: keep.length - 1 });
    } catch (e) {
      if (!existsSync(ext)) throw e;
      console.warn('  timetable: using the committed extract (' + e.message + ')');
    }
  }
  return { rows: parseCSV(readFileSync(ext, 'utf8')), meta: readJSON(extMeta) };
}
const csvField = (v) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

// ------------------------------------------------------------------ 3. ridership
async function ridership() {
  const ext = path.join(RAW, 'line2-ridership-2025.json');
  // the committed extract is used as is unless the full file is cached (or --refresh asks for it)
  if (existsSync(ext) && (OFFLINE || (!existsSync(path.join(RAW, 'ridership-all.csv')) && !REFRESH))) return readJSON(ext);
  const { text, meta } = await dataGoKr('15048032', 'ridership-all.csv');
  const rows = parseCSV(text);
  const year = (rows.slice(1, 50).map((c) => c[1]).find((d) => /^\d{4}-/.test(d)) || '').slice(0, 4);
  const wk = ridershipRows(rows, { keepDate: (d) => isWeekday(d) });
  const all = ridershipRows(rows, {});
  const out = {
    ...meta, year: +year,
    note: 'gate counts: 승차 = boardings (tapped in), 하차 = alightings (tapped out). Averages per day, Line 2 gates only.',
    weekday: wk, allDays: { days: all.days, stations: Object.fromEntries(Object.entries(all.stations).map(([k, v]) => [k, { name: v.name, on: v.on, off: v.off }])) },
  };
  writeJSON(ext, out);
  return out;
}

// ------------------------------------------------------------------ main
const wd = await wikidata();
console.log(`stations: ${wd.rows.length} Wikidata items`);
const tt = await timetable();
const trows = timetableRows(tt.rows, { line: '2', day: 'DAY' });
const trips = buildTrips(trows);
console.log(`timetable: ${trows.length} weekday rows -> ${trips.loop.length} loop trips, ${trips.branch.length} branch trips`);
const rd = await ridership();
console.log(`ridership: ${rd.year}, ${rd.weekday.days} weekdays averaged, ${Object.keys(rd.weekday.stations).length} Line 2 gate groups`);

const ds = buildDataset({
  wikidata: wd.rows,
  ridership: rd.weekday,
  trips,
  sources: {
    timetable: { name: tt.meta?.name, file: tt.meta?.file, page: tt.meta?.page, provider: tt.meta?.provider, updated: tt.meta?.updated, retrieved: tt.meta?.retrieved, licence: tt.meta?.licence, day: 'weekday (DAY)' },
    ridership: { name: rd.name, file: rd.file, page: rd.page, provider: rd.provider, year: rd.year, days: rd.weekday.days, measure: 'average weekday boardings (승차), Line 2 gates', retrieved: rd.retrieved, licence: rd.licence },
    stations: { name: 'Wikidata', licence: 'CC0 1.0', retrieved: wd.retrieved },
  },
});
const missing = ds.stations.filter((s) => !(s.riders > 0)).map((s) => s.code);
if (missing.length) throw new Error('no ridership for ' + missing.join(', '));
// one run per line keeps the file readable and diffable
const json = JSON.stringify({ ...ds, runs: '@runs', branchRuns: '@branchRuns' }, null, 1)
  .replace('"@runs"', '[\n' + ds.runs.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n ]')
  .replace('"@branchRuns"', '[\n' + ds.branchRuns.map((r) => '  ' + JSON.stringify(r)).join(',\n') + '\n ]');
writeFileSync(path.join(ROOT, 'data', 'line2.json'), json + '\n');
const s = ds.summary;
console.log(`data/line2.json: ${s.stations} stations, ${s.runs} loop runs, ${s.branchRuns} branch runs, first ${s.first}, last ${s.last}, peak ${s.peak.trains} trains at ${s.peak.time}, ${s.sets} inferred train sets (longest ${s.heroLaps} runs)`);
