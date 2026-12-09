#!/usr/bin/env node
// fetch-data.mjs - the JR Yamanote line in real open data, cached in data/raw/, then
// reduced to data/yamanote.json (small, committed). Rendering never touches the network.
//
//   node scripts/fetch-data.mjs            # download what is missing -> data/raw/, then process
//   node scripts/fetch-data.mjs --offline  # only re-process what is already in data/raw/
//   node scripts/fetch-data.mjs --offline --model  # data/yamanote-model.json: same stations and
//                                          ridership, schedule from the labelled fallback model
//
// Sources (no account, no key):
//   stations   Wikidata SPARQL (CC0): labels, coordinates, JR station numbers JY01..JY30
//   ridership  JR East "各駅の乗車人員" (daily average boarding passengers), latest fiscal year.
//              www.jreast.co.jp refuses non-browser clients, so when the official page answers
//              403 the script reads the same page from the Internet Archive Wayback Machine
//              and records which snapshot it used.
//   timetable  JR East "駅の時刻表" (timetables.jreast.co.jp): for every Yamanote station and both
//              directions the weekday departure board, and for every train linked from those
//              boards its full stop-by-stop page. This is the real per-train weekday timetable,
//              published openly; ODPT (which needs a registered key) is not used here.
//              See scripts/fetch-odpt.mjs for the keyed alternative.
//
// Politeness: every response is cached under data/raw/html/ (git-ignored, JR East copyright),
// requests are serialised with a 400 ms gap, User-Agent is a generic project string.
// What is committed from JR East is only the extracted numbers (data/raw/*.json).

import { mkdirSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { STATIONS, parseRidershipTable, parseStationBoard, parseTrainPage, parseListPage, buildDataset } from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const HTML = path.join(RAW, 'html');
const UA = 'kinetic-city-portfolio/1.0';
const OFFLINE = process.argv.includes('--offline');
const MODEL = process.argv.includes('--model'); // build data/yamanote-model.json from the fallback model
const GAP_MS = 400;
const TODAY = new Date().toISOString().slice(0, 10);

mkdirSync(HTML, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url, { accept } = {}) {
  const wait = last + GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...(accept ? { Accept: accept } : {}) } });
  return { status: res.status, text: res.status === 200 ? await res.text() : '' };
}
// cached text download: file name is derived from the URL path
async function cached(url, file) {
  const p = path.join(HTML, file);
  if (existsSync(p)) return readFileSync(p, 'utf8');
  if (OFFLINE) return null;
  const r = await get(url);
  if (r.status !== 200) return null;
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, r.text);
  return r.text;
}
const readJSON = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const writeJSON = (f, o) => writeFileSync(f, JSON.stringify(o, null, 1) + '\n');

// ------------------------------------------------------------------ 1. stations (Wikidata)
async function stations() {
  const out = path.join(RAW, 'wikidata-stations.json');
  if (existsSync(out) || OFFLINE) return readJSON(out);
  const values = STATIONS.map((s) => `wd:${s.qid}`).join(' ');
  const q = `SELECT ?item ?ja ?en ?coord (GROUP_CONCAT(DISTINCT ?code; separator="|") AS ?codes) WHERE {
    VALUES ?item { ${values} }
    OPTIONAL { ?item wdt:P625 ?coord }
    OPTIONAL { ?item wdt:P296 ?code }
    OPTIONAL { ?item rdfs:label ?ja FILTER(lang(?ja) = "ja") }
    OPTIONAL { ?item rdfs:label ?en FILTER(lang(?en) = "en") }
  } GROUP BY ?item ?ja ?en ?coord`;
  const r = await get('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { accept: 'application/sparql-results+json' });
  if (r.status !== 200) throw new Error('Wikidata SPARQL ' + r.status);
  const rows = JSON.parse(r.text).results.bindings.map((b) => {
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord?.value || '');
    return {
      qid: b.item.value.split('/').pop(), ja: b.ja?.value, en: b.en?.value,
      lon: m ? +m[1] : null, lat: m ? +m[2] : null, codes: (b.codes?.value || '').split('|').filter(Boolean),
    };
  });
  const o = {
    source: 'Wikidata Query Service, https://query.wikidata.org/', licence: 'CC0 1.0 (Wikidata structured data)',
    retrieved: TODAY, query: q, rows,
  };
  writeJSON(out, o);
  return o;
}

// ------------------------------------------------------------------ 2. ridership (JR East)
const RIDERSHIP_BASE = 'https://www.jreast.co.jp/company/data/passenger/';
async function ridership() {
  const out = path.join(RAW, 'jreast-ridership.json');
  if (existsSync(out) || OFFLINE) return readJSON(out);
  const pages = ['index.html', ...Array.from({ length: 8 }, (_, i) => `2024_0${i + 1}.html`)];
  const need = new Set(STATIONS.map((s) => s.ja));
  const rows = [], used = [];
  let year = null;
  for (const p of pages) {
    if (!need.size) break;
    const url = RIDERSHIP_BASE + p;
    let html = await cached(url, 'ridership/' + p), via = url;
    if (!html && !OFFLINE) {
      // official site answers 403 to scripts: use the Wayback Machine's latest capture of the same URL
      const a = await get('https://archive.org/wayback/available?url=' + encodeURIComponent(url.replace('https://', '')));
      const snap = a.status === 200 ? JSON.parse(a.text).archived_snapshots?.closest : null;
      if (snap?.available) {
        via = `https://web.archive.org/web/${snap.timestamp}id_/${url}`;
        html = await cached(via, `ridership/wayback-${snap.timestamp}-${p}`);
      }
    }
    if (!html) { console.warn('  ridership page unavailable:', p); continue; }
    const t = parseRidershipTable(html);
    year ??= t.year;
    let hit = 0;
    for (const r of t.rows) if (need.has(r.station)) { rows.push({ ...r, page: p }); need.delete(r.station); hit++; }
    used.push({ page: url, via, year: t.year, rows: t.rows.length, yamanote: hit });
    console.log(`  ridership ${p}: ${t.rows.length} rows, ${hit} Yamanote stations (FY${t.year})`);
  }
  if (need.size) console.warn('  ridership missing for', [...need].join(' '));
  const o = {
    source: 'JR East, 各駅の乗車人員 (daily average boarding passengers per station)', url: RIDERSHIP_BASE,
    fiscalYear: year, note: 'boardings only (乗車人員), all JR East lines at the station, alighting not included',
    licence: 'Published by East Japan Railway Company; factual figures cited with source, not an open licence',
    retrieved: TODAY, pages: used, rows,
  };
  writeJSON(out, o);
  return o;
}

// ------------------------------------------------------------------ 3. weekday timetable (JR East)
const TT = 'https://timetables.jreast.co.jp/';
async function timetable() {
  const out = path.join(RAW, 'jreast-timetable.json');
  if (existsSync(out) || OFFLINE) return readJSON(out);
  const boards = [], trainUrls = new Map();
  let edition = null;
  for (const s of STATIONS) {
    const listUrl = `${TT}timetable/list${s.tt}.html`;
    const html = await cached(listUrl, `tt/list${s.tt}.html`);
    if (!html) throw new Error('timetable list page missing for ' + s.ja);
    for (const row of parseListPage(html)) {
      if (row.line !== '山手線' || !row.weekday) continue;
      const url = new URL(row.weekday, listUrl).href;
      edition ??= /\/(\d{4})\/timetable\//.exec(url)?.[1];
      const b = await cached(url, `tt/${path.basename(url)}`);
      if (!b) { console.warn('  board missing', url); continue; }
      const board = parseStationBoard(b);
      const dir = /外回り/.test(row.dir) ? 'outer' : /内回り/.test(row.dir) ? 'inner' : null;
      boards.push({ code: s.code, dir, label: row.dir, url, departures: board.departures });
      for (const d of board.departures) if (d.href) trainUrls.set(new URL(d.href, url).href, true);
    }
    process.stdout.write(`\r  boards: ${boards.length}  train pages linked: ${trainUrls.size}   `);
  }
  console.log();
  const trains = [];
  let k = 0;
  for (const url of trainUrls.keys()) {
    const html = await cached(url, 'tt/train-' + url.split('/train/')[1].replace(/\//g, '-'));
    k++;
    if (k % 20 === 0) process.stdout.write(`\r  train pages ${k}/${trainUrls.size}   `);
    if (!html) { console.warn('\n  train page missing', url); continue; }
    for (const run of parseTrainPage(html)) trains.push({ ...run, url });
  }
  console.log(`\r  train pages ${k}/${trainUrls.size}, runs ${trains.length}`);
  const o = {
    source: 'JR East, 駅の時刻表 (station departure boards and per-train stop pages), weekday (平日)',
    url: TT, edition, licence: 'Published by East Japan Railway Company; factual times cited with source, not an open licence',
    retrieved: TODAY, boards, trains,
  };
  writeFileSync(out, JSON.stringify(o) + '\n');
  return o;
}

// ------------------------------------------------------------------ main
console.log(OFFLINE ? 'offline: processing data/raw/' : 'fetching -> data/raw/');
const wd = await stations();
console.log(`  wikidata: ${wd?.rows.length ?? 0} stations`);
const rid = await ridership();
let tt = null;
if (!MODEL) {
  try { tt = await timetable(); } catch (e) { console.warn('  timetable unavailable:', e.message); }
  if (!tt) console.warn('  NO REAL TIMETABLE: rerun with --model to build the labelled fallback model instead');
}
if (!wd || !rid || (!tt && !MODEL)) throw new Error('raw data incomplete; run without --offline');
const ds = buildDataset({ wd, rid, tt, retrieved: TODAY });
const outFile = MODEL ? 'yamanote-model.json' : 'yamanote.json';
// compact: one run per line keeps the file diff-able without the indentation weight
const json = JSON.stringify({ ...ds, runs: '__RUNS__' }, null, 1).replace('"__RUNS__"', '[\n' + ds.runs.map((r) => JSON.stringify(r)).join(',\n') + '\n]');
writeFileSync(path.join(ROOT, 'data', outFile), json + '\n');
console.log(`data/${outFile}:${ds.stations.length} stations, ${ds.runs.length} runs, ` +
  `service ${ds.summary.first} to ${ds.summary.last}, peak ${ds.summary.peak.trains} trains at ${ds.summary.peak.time}`);
