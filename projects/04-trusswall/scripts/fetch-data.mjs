#!/usr/bin/env node
// fetch-data.mjs — 24 h of real Hong Kong Observatory observations during Super Typhoon
// Saola (12:00 HKT 1 Sep 2023 → 12:00 HKT 2 Sep 2023), recovered from the DATA.GOV.HK
// Historical Archive (which keeps past snapshots of HKO's real-time open-data feeds).
//
//   node scripts/fetch-data.mjs            # download missing snapshots → data/raw/, then process
//   node scripts/fetch-data.mjs --offline  # only re-process what is already in data/raw/
//
// Output: data/hk-weather.json (small, committed). Rendering never touches the network.
//
// Feeds (all HKO, English):
//   wind      regional-weather/latest_10min_wind.csv   10-min mean direction, mean speed, max gust
//   pressure  regional-weather/latest_1min_pressure.csv 1-min mean sea-level pressure
//   rss       rss.weather.gov.hk/rss/CurrentWeather.xml hourly bulletin: past-hour rainfall by district,
//                                                      tropical cyclone signal in force
// Politeness: every download is cached in data/raw/, requests are serialised with a 250 ms gap,
// User-Agent is a generic project string.

import { mkdirSync, existsSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const UA = 'superstructure-portfolio/1.0';
const API = 'https://api.data.gov.hk/v1/historical-archive';
const OFFLINE = process.argv.includes('--offline');

const FEEDS = {
  wind: 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_wind.csv',
  pressure: 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_pressure.csv',
  rss: 'https://rss.weather.gov.hk/rss/CurrentWeather.xml',
};

// Window in HKT (archive timestamps and feed contents are both Hong Kong time).
const START = '202309011200', END = '202309021200', STEP_MIN = 10;
const DAYS = ['20230901', '20230902'];

// Stations: coordinates from HKO "Tropical Cyclones in 2023", Tables 1.2 / 1.3
// (https://www.hko.gov.hk/en/publica/tc/tc2023/table13.html). District = the HKO rainfall
// district the station sits in (used to pick its past-hour rainfall).
const dms = (d, m, s) => d + m / 60 + s / 3600;
export const STATIONS = [
  { id: 'CP', name: 'Central Pier', lat: dms(22, 17, 20), lon: dms(114, 9, 21), elev: 30, district: 'Central & Western District' },
  { id: 'SF', name: 'Star Ferry', lat: dms(22, 17, 35), lon: dms(114, 10, 7), elev: 18, district: 'Yau Tsim Mong' },
  { id: 'NP', name: 'North Point', lat: dms(22, 17, 40), lon: dms(114, 11, 59), elev: 26, district: 'Eastern District' },
  { id: 'GI', name: 'Green Island', lat: dms(22, 17, 6), lon: dms(114, 6, 46), elev: 107, district: 'Central & Western District' },
  { id: 'WCH', name: 'Wong Chuk Hang', lat: dms(22, 14, 52), lon: dms(114, 10, 25), elev: 30, district: 'Southern District' },
  { id: 'KT', name: 'Kai Tak', lat: dms(22, 18, 35), lon: dms(114, 12, 48), elev: 16, district: 'Kowloon City' },
  { id: 'KP', name: "King's Park", lat: dms(22, 18, 43), lon: dms(114, 10, 22), elev: 90, district: 'Yau Tsim Mong' },
  // the wider ring around the harbour (same table). Tsing Yi was dropped: 83 of 145 slots N/A.
  { id: 'PC', name: 'Peng Chau', lat: dms(22, 17, 28), lon: dms(114, 2, 36), district: 'Islands District' },
  { id: 'CC', name: 'Cheung Chau', lat: dms(22, 12, 4), lon: dms(114, 1, 36), district: 'Islands District' },
  { id: 'LI', name: 'Lamma Island', lat: dms(22, 13, 34), lon: dms(114, 6, 31), district: 'Islands District' },
  { id: 'WGL', name: 'Waglan Island', lat: dms(22, 10, 56), lon: dms(114, 18, 12), district: 'Islands District' },
  { id: 'TKO', name: 'Tseung Kwan O', lat: dms(22, 18, 57), lon: dms(114, 15, 20), district: 'Sai Kung' },
  { id: 'SK', name: 'Sai Kung', lat: dms(22, 22, 32), lon: dms(114, 16, 28), district: 'Sai Kung' },
  { id: 'TC', name: "Tate's Cairn", lat: dms(22, 21, 28), lon: dms(114, 13, 4), district: 'Sha Tin' },
  { id: 'ST', name: 'Sha Tin', lat: dms(22, 24, 9), lon: dms(114, 12, 36), district: 'Sha Tin' },
];
const PRESSURE_STATION = { id: 'HKO', name: 'HK Observatory', lat: dms(22, 18, 7), lon: dms(114, 10, 27) };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let last = 0;
async function get(url) {
  const wait = last + 250 - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (res.ok) return res.text();
    await sleep(1500 * (attempt + 1));
  }
  throw new Error('GET failed ' + url);
}

async function versions(feed) {
  const cache = path.join(RAW, feed, '_versions.json');
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  if (OFFLINE) return [];
  const u = `${API}/list-file-versions?url=${encodeURIComponent(FEEDS[feed])}&start=${DAYS[0]}&end=${DAYS[DAYS.length - 1]}`;
  const ts = JSON.parse(await get(u)).timestamps.map((t) => t.replace('-', '')); // YYYYMMDDHHMM
  writeFileSync(cache, JSON.stringify(ts));
  return ts;
}

async function snapshot(feed, ts) {
  const f = path.join(RAW, feed, ts + (feed === 'rss' ? '.xml' : '.csv'));
  if (existsSync(f)) return readFileSync(f, 'utf8');
  if (OFFLINE) return null;
  const body = await get(`${API}/get-file?url=${encodeURIComponent(FEEDS[feed])}&time=${ts.slice(0, 8)}-${ts.slice(8)}`);
  writeFileSync(f, body);
  return body;
}

// ---- time helpers on YYYYMMDDHHMM strings (HKT, treated as naive wall-clock)
const toDate = (s) => new Date(Date.UTC(+s.slice(0, 4), +s.slice(4, 6) - 1, +s.slice(6, 8), +s.slice(8, 10), +s.slice(10, 12)));
const fromDate = (d) => d.toISOString().replace(/[-T:]/g, '').slice(0, 12);
const addMin = (s, m) => fromDate(new Date(toDate(s).getTime() + m * 60000));
const diffMin = (a, b) => (toDate(a) - toDate(b)) / 60000;

const parseCSV = (txt) => txt.trim().split(/\r?\n/).slice(1).map((l) => l.split(','));

// For each 10-min target slot, find a snapshot whose *content* timestamp equals the slot.
// The archive polls the feed every few minutes and the feed lags its own timestamp by a
// variable amount, so we search forward from (slot + estimated lag), adjusting the lag as we go.
async function collect(feed, contentTime) {
  const vs = await versions(feed);
  const have = new Map(); // content time → text
  // re-use anything already cached on disk
  const dir = path.join(RAW, feed);
  for (const f of readdirSync(dir)) if (/^\d{12}\.csv$/.test(f)) {
    const txt = readFileSync(path.join(dir, f), 'utf8');
    const ct = contentTime(txt);
    if (ct) have.set(ct, txt);
  }
  if (OFFLINE) return have;
  let lag = 8;
  for (let T = START; T <= END; T = addMin(T, STEP_MIN)) {
    if (have.has(T)) continue;
    let i = vs.findIndex((v) => diffMin(v, T) >= lag);
    for (let tries = 0; tries < 6 && i >= 0 && i < vs.length; tries++) {
      const txt = await snapshot(feed, vs[i]);
      const ct = contentTime(txt);
      if (ct) have.set(ct, txt);
      if (!ct) { i++; continue; }
      const d = diffMin(ct, T);
      if (d === 0) { lag = Math.max(1, diffMin(vs[i], T) - 2); break; }
      if (d < 0) i++; // snapshot still shows an older slot → look later
      else { i--; if (i < 0 || have.has(T)) break; } // overshot → look earlier
    }
    process.stdout.write(`\r  ${feed} ${T}  (${have.size} slots)`);
  }
  process.stdout.write('\n');
  return have;
}

const windTime = (txt) => (txt && /^\d{12}$/.test(parseCSV(txt)[0]?.[0]) ? parseCSV(txt)[0][0] : null);
// pressure is a 1-min feed: snap its content time to the 10-min slot it falls in, if within 2 min
const pressTime = (txt) => {
  const t = windTime(txt);
  if (!t) return null;
  const m = +t.slice(10, 12), snap = Math.round(m / 10) * 10;
  return Math.abs(m - snap) <= 2 ? addMin(t.slice(0, 10) + '00', snap) : null;
};

const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
const bearing = (s) => {
  const i = COMPASS.indexOf(s);
  return i < 0 ? null : i * 45; // feed uses 8 compass points; 'Calm' / 'Variable' / 'N/A' → null
};
const num = (s) => (s === undefined || s.trim() === '' || /N\/A/.test(s) ? null : +s);

async function main() {
  for (const f of Object.keys(FEEDS)) mkdirSync(path.join(RAW, f), { recursive: true });

  const wind = await collect('wind', windTime);
  const press = await collect('pressure', pressTime);

  // hourly RSS bulletins: fetch every archived version in the window (+1 h, the bulletin lags)
  const rssV = (await versions('rss')).filter((v) => v >= addMin(START, -60) && v <= addMin(END, 90));
  const rss = [];
  for (const v of rssV) {
    const txt = await snapshot('rss', v);
    if (txt) rss.push(txt);
  }
  if (!OFFLINE) for (const f of readdirSync(path.join(RAW, 'rss'))) if (f.endsWith('.xml') && !rssV.includes(f.slice(0, 12))) rss.push(readFileSync(path.join(RAW, 'rss', f), 'utf8'));

  // ---- process
  const times = [];
  for (let T = START; T <= END; T = addMin(T, STEP_MIN)) times.push(T);

  const windOut = {};
  for (const s of STATIONS) windOut[s.id] = times.map((T) => {
    const txt = wind.get(T);
    if (!txt) return null;
    const row = parseCSV(txt).find((r) => r[1] === s.name);
    if (!row) return null;
    return { dir: row[2], bearing: bearing(row[2]), mean: num(row[3]), gust: num(row[4]) };
  });
  const pressure = times.map((T) => {
    const txt = press.get(T);
    const row = txt && parseCSV(txt).find((r) => r[1] === PRESSURE_STATION.name);
    return row ? num(row[2]) : null;
  });

  // RSS: "Between 6:45 and 7:45 p.m., the rainfall recorded in various regions were: ... Central & Western District 0 to 23 mm"
  const bulletins = [];
  for (const txt of rss) {
    const m = txt.match(/Bulletin updated at (\d\d):(\d\d) HKT (\d\d)\/(\d\d)\/(\d{4})/);
    if (!m) continue;
    const issued = `${m[5]}${m[4]}${m[3]}${m[1]}${m[2]}`;
    const body = txt.replace(/&nbsp;/g, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    const rain = {};
    const hasTable = /rainfall recorded in various regions/.test(body);
    for (const d of new Set(STATIONS.map((s) => s.district))) {
      const esc = d.replace(/[&]/g, '(?:&amp;|&)');
      const r = body.match(new RegExp(esc + '\\s+(?:(\\d+) to )?(\\d+)\\s*mm'));
      rain[d] = r ? +r[2] : hasTable ? 0 : null; // district absent from a table that exists → 0 mm
    }
    const sig = body.match(/(?:Tropical Cyclone Signal|Signal),? No\. ?(\d+)/i) || body.match(/No\. (\d+) (?:\w+ )*Signal/i);
    bulletins.push({ issued, rain, signal: sig ? +sig[1] : null, hasTable });
  }
  bulletins.sort((a, b) => (a.issued < b.issued ? -1 : 1));
  const uniq = bulletins.filter((b, i) => i === 0 || b.issued !== bulletins[i - 1].issued);

  const missing = Object.fromEntries(Object.entries(windOut).map(([k, v]) => [k, v.filter((x) => !x || x.gust === null).length]));
  const out = {
    title: 'Super Typhoon Saola — 24 h at Victoria Harbour',
    window: { start: START, end: END, stepMin: STEP_MIN, tz: 'HKT (UTC+8)' },
    source: {
      provider: 'Hong Kong Observatory (HKO), via DATA.GOV.HK Historical Archive API',
      feeds: FEEDS,
      archive: API,
      licence: 'DATA.GOV.HK Terms and Conditions of Use (free commercial/non-commercial use with attribution to the HKSAR Government, HKO and DATA.GOV.HK)',
      stationCoords: 'HKO, Tropical Cyclones in 2023, Tables 1.2 and 1.3',
      retrieved: new Date().toISOString().slice(0, 10),
    },
    stations: STATIONS,
    pressureStation: PRESSURE_STATION,
    times,
    wind: windOut,
    pressure,
    rainBulletins: uniq,
    missing: { wind: missing, pressure: pressure.filter((x) => x === null).length },
  };
  writeFileSync(path.join(ROOT, 'data', 'hk-weather.json'), JSON.stringify(out));
  console.log(`hk-weather.json: ${times.length} slots, ${uniq.length} bulletins, missing`, out.missing);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) await main();
