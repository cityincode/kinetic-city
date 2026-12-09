// Live collector: one snapshot of Hong Kong's open feeds, appended to a rolling 24 h window.
//
//   node shared/live/collect.mjs --prev <dir with last run's files> --out <dir>
//
// Run every 10 minutes by .github/workflows/live-data.yml, which publishes --out to the
// `live-data` branch. Output files keep the exact shape of the chapters' own data files,
// so a chapter can switch from its archived day to the live window by swapping a URL:
//
//   hk-weather.json  like projects/04-trusswall/data/hk-weather.json (10-min wind, pressure, rain, signal)
//   hk-traffic.json  like projects/02-crowd/data/hk-traffic.json (veh/h per detector, by hour of day)
//   now.json         the latest snapshot, warnings in force, and a log of what each feed returned
//
// No dependencies; Node 20+ (global fetch). Data: HKO and Transport Department via DATA.GOV.HK.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const PREV = arg('--prev', null);
const OUT = path.resolve(arg('--out', path.join(ROOT, 'live-out')));
const UA = { 'User-Agent': 'superstructure-portfolio/1.0' };
const WINDOW_STEPS = 145;            // 24 h of 10-min steps, inclusive of both ends
const KEEP_MIN = 24 * 60;

const FEEDS = {
  wind: 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_wind.csv',
  pressure: 'https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_1min_pressure.csv',
  current: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=rhrread&lang=en',
  warnings: 'https://data.weather.gov.hk/weatherAPI/opendata/weather.php?dataType=warnsum&lang=en',
  traffic: 'https://resource.data.one.gov.hk/td/traffic-detectors/rawSpeedVol-all.xml',
};

// Station and detector metadata come from the chapters' committed data, so live and archive agree.
const weatherRef = JSON.parse(fs.readFileSync(path.join(ROOT, 'projects/04-trusswall/data/hk-weather.json'), 'utf8'));
const trafficRef = JSON.parse(fs.readFileSync(path.join(ROOT, 'projects/02-crowd/data/hk-traffic.json'), 'utf8'));
const STATIONS = weatherRef.stations;
const DETECTORS = trafficRef.detectors.map((d) => d.id);

// ---------------------------------------------------------------- helpers
const log = [];
async function get(name) {
  try {
    const res = await fetch(FEEDS[name], { headers: UA, signal: AbortSignal.timeout(30000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const txt = await res.text();
    log.push({ feed: name, ok: true, bytes: txt.length });
    return txt;
  } catch (e) {
    log.push({ feed: name, ok: false, error: String(e.message || e) });
    return null;
  }
}
const readPrev = (f) => {
  if (!PREV) return null;
  try { return JSON.parse(fs.readFileSync(path.join(PREV, f), 'utf8')); } catch { return null; }
};
const parseCSV = (txt) => txt.trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const num = (s) => (s === undefined || s === '' || Number.isNaN(Number(s)) ? null : Number(s));
const COMPASS = ['North', 'Northeast', 'East', 'Southeast', 'South', 'Southwest', 'West', 'Northwest'];
const bearing = (d) => { const i = COMPASS.indexOf(d); return i < 0 ? null : i * 45; };
// YYYYMMDDHHMM (HKT) <-> minutes since epoch, without touching the machine's time zone
const toMin = (t) => Date.UTC(+t.slice(0, 4), +t.slice(4, 6) - 1, +t.slice(6, 8), +t.slice(8, 10), +t.slice(10, 12)) / 60000;
const fromMin = (m) => new Date(m * 60000).toISOString().replace(/[-T:]/g, '').slice(0, 12);
const isoToStamp = (iso) => { // "2026-12-09T13:45:00+08:00" -> "202612091345" (HKT as written)
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(iso || '');
  return m ? m.slice(1).join('') : null;
};
const floor10 = (t) => fromMin(Math.floor(toMin(t) / 10) * 10);

// ---------------------------------------------------------------- fetch
const [windTxt, pressTxt, currentTxt, warnTxt, trafficTxt] = await Promise.all(
  ['wind', 'pressure', 'current', 'warnings', 'traffic'].map(get));

const windRows = windTxt ? parseCSV(windTxt) : [];
const pressRows = pressTxt ? parseCSV(pressTxt) : [];
const current = currentTxt ? JSON.parse(currentTxt) : null;
const warnings = warnTxt ? JSON.parse(warnTxt) : null;

// the snapshot's time is the wind file's own timestamp (HKT, on the 10-min grid)
const stamp = windRows[0]?.[0] && /^\d{12}$/.test(windRows[0][0]) ? floor10(windRows[0][0]) : null;

// ---------------------------------------------------------------- weather window
const prevW = readPrev('hk-weather.json');
const series = new Map();            // time -> { wind: {id: obj|null}, pressure }
if (prevW?.times) prevW.times.forEach((t, i) => series.set(t, {
  wind: Object.fromEntries(STATIONS.map((s) => [s.id, prevW.wind?.[s.id]?.[i] ?? null])),
  pressure: prevW.pressure?.[i] ?? null,
}));
if (stamp) {
  const wind = {};
  for (const s of STATIONS) {
    const r = windRows.find((x) => x[1] === s.name);
    wind[s.id] = r ? { dir: r[2] || null, bearing: bearing(r[2]), mean: num(r[3]), gust: num(r[4]) } : null;
  }
  const pr = pressRows.find((r) => r[1] === weatherRef.pressureStation.name);
  series.set(stamp, { wind, pressure: pr ? num(pr[2]) : null });
}
// the window ends at the newest stamp we hold and spans 24 h on the 10-min grid; gaps are null
const allTimes = [...series.keys()].sort();
const endT = allTimes.at(-1) || null;
const times = [];
if (endT) for (let k = WINDOW_STEPS - 1; k >= 0; k--) times.push(fromMin(toMin(endT) - k * 10));
const windOut = Object.fromEntries(STATIONS.map((s) => [s.id, times.map((t) => series.get(t)?.wind[s.id] ?? null)]));
const pressureOut = times.map((t) => series.get(t)?.pressure ?? null);

// rainfall + typhoon signal: one "bulletin" per hourly rhrread report, same shape as the archive's RSS bulletins
const signalOf = (w) => {
  const code = w?.WTCSGNL?.code || '';
  const m = /^TC(\d+)/.exec(code);
  return m ? Number(m[1]) : null;
};
let bulletins = (prevW?.rainBulletins || []).slice();
if (current?.rainfall?.data) {
  const issued = isoToStamp(current.rainfall.endTime) || stamp;
  const rain = {};
  for (const d of new Set(STATIONS.map((s) => s.district))) {
    const row = current.rainfall.data.find((r) => r.place === d);
    rain[d] = row ? (row.max ?? 0) : null;
  }
  if (issued && !bulletins.some((b) => b.issued === issued)) bulletins.push({ issued, rain, signal: signalOf(warnings), hasTable: true });
}
const cutoff = endT ? toMin(endT) - KEEP_MIN - 60 : -Infinity;
bulletins = bulletins.filter((b) => toMin(b.issued) >= cutoff).sort((a, b) => (a.issued < b.issued ? -1 : 1));

const weatherOut = {
  title: 'Live · the last 24 h at Victoria Harbour',
  live: true,
  window: { start: times[0] || null, end: endT, stepMin: 10, tz: 'HKT (UTC+8)' },
  source: {
    provider: 'Hong Kong Observatory (HKO), via DATA.GOV.HK',
    feeds: { wind: FEEDS.wind, pressure: FEEDS.pressure, rainfall: FEEDS.current, warnings: FEEDS.warnings },
    licence: weatherRef.source?.licence,
    note: 'Collected every 10 minutes into a rolling 24 h window. Gaps (missed runs, offline stations) are null.',
  },
  stations: STATIONS,
  pressureStation: weatherRef.pressureStation,
  times,
  wind: windOut,
  pressure: pressureOut,
  rainBulletins: bulletins,
  missing: { wind: Object.fromEntries(STATIONS.map((s) => [s.id, windOut[s.id].filter((x) => !x || x.gust === null).length])) },
};

// ---------------------------------------------------------------- traffic window
// One reading per run: vehicles/hour from the 30 s periods in the file, only when every lane is valid.
let reading = null;
if (trafficTxt) {
  const date = (/<date>([^<]*)/.exec(trafficTxt) || [])[1];
  const acc = Object.fromEntries(DETECTORS.map((id) => [id, { vol: 0, secs: 0 }]));
  let lastFrom = null;
  for (const pm of trafficTxt.matchAll(/<period>([\s\S]*?)<\/period>/g)) {
    const p = pm[1];
    const from = /<period_from>([^<]*)/.exec(p)?.[1], to = /<period_to>([^<]*)/.exec(p)?.[1];
    const secs = from && to ? (toSec(to) - toSec(from) + 86400) % 86400 || 30 : 30;
    lastFrom = from || lastFrom;
    for (const dm of p.matchAll(/<detector><detector_id>([^<]*)<\/detector_id>([\s\S]*?)<\/detector>/g)) {
      if (!acc[dm[1]]) continue;
      const lanes = [...dm[2].matchAll(/<lane>([\s\S]*?)<\/lane>/g)].map((l) => l[1]);
      if (!lanes.length || !lanes.every((l) => /<valid>Y<\/valid>/.test(l))) continue;
      acc[dm[1]].vol += lanes.reduce((s, l) => s + Number(/<volume>([^<]*)/.exec(l)?.[1] || 0), 0);
      acc[dm[1]].secs += secs;
    }
  }
  if (date && lastFrom) {
    const t = date.replace(/-/g, '') + lastFrom.replace(/:/g, '').slice(0, 4);
    reading = { t, vph: Object.fromEntries(DETECTORS.map((id) => [id, acc[id].secs ? Math.round(acc[id].vol / acc[id].secs * 3600) : null])) };
  }
}
function toSec(hms) { const [h, m, s] = hms.split(':').map(Number); return h * 3600 + m * 60 + (s || 0); }

const prevT = readPrev('hk-traffic.json');
let readings = (prevT?.readings || []).filter((r) => r && r.t);
if (reading && !readings.some((r) => r.t === reading.t)) readings.push(reading);
const tEnd = readings.length ? Math.max(...readings.map((r) => toMin(r.t))) : null;
readings = readings.filter((r) => tEnd - toMin(r.t) < KEEP_MIN).sort((a, b) => (a.t < b.t ? -1 : 1));

// CROWD reads 24 hourly values per detector: the mean of the readings that fall in each hour of the day
const hourly = (id) => {
  const out = [];
  for (let h = 0; h < 24; h++) {
    const v = readings.filter((r) => +r.t.slice(8, 10) === h && r.vph[id] != null).map((r) => r.vph[id]);
    out.push(v.length ? { n: v.length, vph: Math.round(v.reduce((a, b) => a + b, 0) / v.length / 10) * 10 } : { n: 0, vph: null });
  }
  return out;
};
const trafficOut = {
  ...Object.fromEntries(Object.entries(trafficRef).filter(([k]) => !['detectors', 'date', 'weekday', 'retrieved', 'filledHours', 'sampling'].includes(k))),
  live: true,
  url: FEEDS.traffic,
  date: 'rolling 24 h',
  window: { start: readings[0]?.t || null, end: readings.at(-1)?.t || null, tz: 'HKT (UTC+8)' },
  sampling: 'one reading per 10-minute run: volume over the file\'s 30 s periods / seconds x 3600, only when every lane is valid; vehPerHour[h] = mean of the readings in hour h of the last 24 h (null where none yet)',
  detectors: trafficRef.detectors.map((d) => {
    const hrs = hourly(d.id);
    return { ...d, samples: hrs.map((x) => x.n), vehPerHour: hrs.map((x) => x.vph) };
  }),
  readings,
};

// ---------------------------------------------------------------- now
const nowOut = {
  fetchedUTC: new Date().toISOString(),
  stamp,
  signal: signalOf(warnings),
  warnings: warnings ? Object.values(warnings).map((w) => ({ code: w.code, name: w.name, type: w.type || null, issued: w.issueTime || null })) : null,
  temperatureHKO: current?.temperature?.data?.find((r) => r.place === 'Hong Kong Observatory')?.value ?? null,
  humidity: current?.humidity?.data?.[0]?.value ?? null,
  lightning: current?.lightning?.data?.filter((x) => x.occur === 'true').map((x) => x.place) || [],
  traffic: reading,
  feeds: log,
  credit: 'DATA: HONG KONG OBSERVATORY · TRANSPORT DEPARTMENT, HKSAR · DATA.GOV.HK',
};

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'hk-weather.json'), JSON.stringify(weatherOut));
fs.writeFileSync(path.join(OUT, 'hk-traffic.json'), JSON.stringify(trafficOut));
fs.writeFileSync(path.join(OUT, 'now.json'), JSON.stringify(nowOut, null, 1));
const okFeeds = log.filter((l) => l.ok).length;
console.log(`live: stamp ${stamp} · ${times.filter((t) => series.has(t)).length}/${times.length} weather steps · ${readings.length} traffic readings · feeds ${okFeeds}/${log.length} ok -> ${OUT}`);
if (!okFeeds) process.exit(1);
