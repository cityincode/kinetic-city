#!/usr/bin/env node
// fetch-data.mjs - open sources -> data/raw/ (cached) -> data/ccl.json
//
//   node scripts/fetch-data.mjs             # fetch what is missing from data/raw/, then build
//   node scripts/fetch-data.mjs --refresh   # re-download everything
//   node scripts/fetch-data.mjs --offline   # build from data/raw/ only (no network)
//   node scripts/fetch-data.mjs --no-font   # skip the Chinese font subset
//
// Sources (see README, Data):
//   Wikidata Query Service      station labels, Chinese labels, coordinates      CC0
//   Wikipedia (MediaWiki API)   station infobox "passengers per day" (June 2024,
//                               sourced there to LTA DataMall)                   CC BY-SA 4.0
//   data.gov.sg (LTA)           Train Station Chinese Names; MRT Station Exits    Singapore Open Data Licence v1.0
//   SGTrains                    first and last train per station and direction
//                               (compiled from LTA and SMRT)                      facts cited; HTML not redistributed
//   LTA newsroom                Stage 6 opening date, frequencies                 facts cited; HTML not redistributed
//
// No account, key or token is used. A generic User-Agent, one request at a time, polite gaps.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import * as D from '../src/data.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data/raw');
const HTML = path.join(RAW, 'html');
const UA = 'kinetic-city-portfolio/1.0';
const args = new Set(process.argv.slice(2));
const OFFLINE = args.has('--offline'), REFRESH = args.has('--refresh');
for (const d of [RAW, path.join(HTML, 'sgtrains'), path.join(HTML, 'lta')]) mkdirSync(d, { recursive: true });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const readJSON = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJSON = (p, o, pretty = true) => writeFileSync(p, JSON.stringify(o, null, pretty ? 1 : 0) + '\n');

// cached pages are stored with em dash characters replaced by a hyphen (house rule: no em
// dashes in any file of this project); nothing parsed from them depends on that character
const EM = String.fromCharCode(0x2014);
const plain = (html) => html.split(EM).join('-');

async function get(url, { accept, as = 'text' } = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...(accept ? { Accept: accept } : {}) } });
    if (res.status === 429) { await sleep(12000); continue; }
    if (!res.ok) throw new Error(`${res.status} ${url.split('?')[0]}`);
    return as === 'json' ? res.json() : res.text();
  }
  throw new Error(`rate limited: ${url.split('?')[0]}`);
}

// cache(file, producer): read data/raw/<file> if present, else produce and write it
async function cache(file, producer, { json = true } = {}) {
  const p = path.join(RAW, file);
  if (existsSync(p) && !REFRESH) return json ? readJSON(p) : readFileSync(p, 'utf8');
  if (OFFLINE) throw new Error(`offline and missing data/raw/${file}`);
  const v = await producer();
  if (json) writeJSON(p, v); else writeFileSync(p, v);
  console.log(`  cached data/raw/${file}`);
  return v;
}

const today = new Date().toISOString().slice(0, 10);

// ---------------------------------------------------------------- 1. Wikidata
console.log('1/5 Wikidata stations');
const wikidata = await cache('wikidata-stations.json', async () => {
  const q = `SELECT ?s ?en ?zh ?coord WHERE {
    VALUES ?s { ${D.STATIONS.map((s) => 'wd:' + s.qid).join(' ')} }
    OPTIONAL { ?s rdfs:label ?en FILTER(LANG(?en)="en") }
    OPTIONAL { ?s rdfs:label ?zh FILTER(LANG(?zh)="zh") }
    OPTIONAL { ?s wdt:P625 ?coord }
  }`;
  const j = await get('https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(q), { accept: 'application/sparql-results+json', as: 'json' });
  const out = {};
  for (const b of j.results.bindings) {
    const qid = b.s.value.split('/').pop();
    const m = /Point\(([-\d.]+) ([-\d.]+)\)/.exec(b.coord?.value || '');
    out[qid] = { en: b.en?.value ?? null, zh: b.zh?.value ?? null, lon: m ? +m[1] : null, lat: m ? +m[2] : null };
  }
  return { source: 'Wikidata Query Service, https://query.wikidata.org/ (CC0)', retrieved: today, items: out };
});

// ---------------------------------------------------------------- 2. Wikipedia infobox ridership
console.log('2/5 Wikipedia infobox ridership');
const wiki = await cache('wikipedia-ridership.json', async () => {
  const titles = D.STATIONS.map((s) => s.wp).join('|');
  const url = 'https://en.wikipedia.org/w/api.php?action=query&prop=revisions&rvprop=content|ids|timestamp&rvslots=main&redirects=1&format=json&formatversion=2&titles=' + encodeURIComponent(titles);
  const j = await get(url, { as: 'json' });
  const norm = new Map((j.query.normalized || []).map((n) => [n.to, n.from]));
  const out = {};
  for (const p of j.query.pages) {
    const st = D.STATIONS.find((s) => s.wp.replace(/_/g, ' ') === p.title || s.wp === norm.get(p.title));
    if (!st || !p.revisions) continue;
    const rev = p.revisions[0];
    out[st.code] = { title: p.title, revid: rev.revid, timestamp: rev.timestamp, ...D.parseInfoboxRidership(rev.slots.main.content) };
  }
  return { source: 'English Wikipedia station articles, infobox "passengers" (CC BY-SA 4.0); figures cited there to LTA DataMall', retrieved: today, stations: out };
});

// ---------------------------------------------------------------- 3. data.gov.sg (LTA)
console.log('3/5 data.gov.sg (LTA): Chinese names, station exits');
async function dgsDownload(id) {
  // poll-download returns a short-lived signed URL; it is used once and never stored
  const j = await get(`https://api-open.data.gov.sg/v1/public/api/datasets/${id}/poll-download`, { as: 'json' });
  if (j.code !== 0 || !j.data?.url) throw new Error(`data.gov.sg ${id}: ${j.errorMsg || 'no url'}`);
  await sleep(1500);
  return get(j.data.url);
}
const zhCsv = await cache('dgs-train-station-chinese-names.csv', () => dgsDownload('d_d312a5b127e1ae74299b8ae664cedd4e'), { json: false });
if (!OFFLINE && !existsSync(path.join(RAW, 'dgs-mrt-station-exits.geojson'))) await sleep(12000); // data.gov.sg keyless rate limit
const exitsRaw = await cache('dgs-mrt-station-exits.geojson', () => dgsDownload('d_b39d3a0871985372d7e1637193335da5'), { json: false });
const zhNames = D.parseChineseNames(zhCsv);
const exits = D.countExits(JSON.parse(exitsRaw));

// ---------------------------------------------------------------- 4. SGTrains first/last trains
console.log('4/5 SGTrains first and last train timings (33 pages)');
const timing = await cache('sgtrains-timing.json', async () => {
  const out = {};
  let asAt = null;
  for (const s of D.STATIONS) {
    const f = path.join(HTML, 'sgtrains', `${s.code}.html`);
    let html;
    if (existsSync(f) && !REFRESH) html = readFileSync(f, 'utf8');
    else {
      html = await get(`https://www.sgtrains.com/guide-traintiming?station=${s.sg}`);
      writeFileSync(f, plain(html));
      await sleep(1200);
    }
    const t = D.parseTimingPage(html);
    if (!t) throw new Error(`no Circle Line table for ${s.code}`);
    asAt ??= t.asAt;
    out[s.code] = { headers: t.headers, rows: t.rows };
  }
  return { source: 'SGTrains, First and Last Train Timings, https://www.sgtrains.com/guide-traintiming (compiled from LTA and SMRT Trains)', retrieved: today, asAt, stations: out };
});

// ---------------------------------------------------------------- 5. LTA: Stage 6 facts
console.log('5/5 LTA newsroom: Stage 6');
const lta = await cache('lta-stage6.json', async () => {
  const checks = [];
  for (const [i, src] of D.STAGE6.sources.slice(0, 2).entries()) {
    const f = path.join(HTML, 'lta', `release-${i + 1}.html`);
    const html = existsSync(f) && !REFRESH ? readFileSync(f, 'utf8') : await get(src.url);
    writeFileSync(f, plain(html));
    const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
    const find = (re) => (re.exec(text) || [null])[0];
    checks.push({
      url: src.url,
      opensOn: find(/open for passenger service on \d{1,2} July 2026/i),
      preview: find(/public preview on \d{1,2} July 2026/i),
      loopPeak: find(/about 2 minutes for the main loop during peak hours/i),
      spur: find(/about 4 minutes between Dhoby Ghaut to Promenade, Bayfront and Marina Bay/i),
      offPeak: find(/average frequencies of about 5 to 6 minutes/i),
      depths: [...text.matchAll(/(\d+)-metre-deep station/gi)].map((m) => +m[1]),
      hdb: find(/equivalent to the height of an? \d+-storey HDB block/i),
    });
    await sleep(1200);
  }
  return { source: 'Land Transport Authority newsroom', retrieved: today, checks };
});

// ---------------------------------------------------------------- build
console.log('build data/ccl.json');
const stations = D.STATIONS.map((s) => {
  const w = wikidata.items[s.qid] || {};
  const r = wiki.stations[s.code] || {};
  const t = timing.stations[s.code];
  const official = zhNames[s.code] || (s.legacy && zhNames[s.legacy]);
  const zh = official?.zh || (w.zh ? w.zh.replace(/站$/, '') : null);
  const firstOf = (dir) => {
    const v = t.rows.filter((x) => x.dir === dir && x.first.weekday).map((x) => D.toMin(x.first.weekday));
    return v.length ? Math.min(...v) : null;
  };
  const lastOf = (dir) => {
    const v = t.rows.filter((x) => x.dir === dir && x.last).map((x) => D.toMin(x.last));
    return v.length ? Math.max(...v) : null;
  };
  return {
    code: s.code, legacy: s.legacy ?? null, name: s.name, zh, zhSource: official?.zh ? 'data.gov.sg' : zh ? 'wikidata' : null,
    stage: s.stage, opened: D.STAGES[s.stage].opened, depthM: s.depthM ?? null,
    lat: w.lat, lon: w.lon, qid: s.qid,
    riders: r.perDay ?? null, ridersPeriod: r.period ?? null,
    exits: exits[s.name.toUpperCase()] ?? null,
    first: { acw: firstOf('acw'), cw: firstOf('cw') },
    last: { acw: lastOf('acw'), cw: lastOf('cw') },
  };
});

// run times per loop link, ACW order and CW order, from the last-train chains;
// gaps filled from straight-line distance (calibrated on the measured links)
const byCode = Object.fromEntries(stations.map((s) => [s.code, s]));
const loopAcw = D.LOOP, loopCw = [...D.LOOP].reverse();
const tAcw = D.runTimesFromLastTrains(loopAcw, timing.stations, 'acw');
const tCwRev = D.runTimesFromLastTrains(loopCw, timing.stations, 'cw');
// express both on the ACW link i (loop[i] -> loop[i+1]); the CW link loop[i+1] -> loop[i]
const n = loopAcw.length;
const tCw = loopAcw.map((_, i) => tCwRev[(n - 2 - i + n) % n]);
const dist = loopAcw.map((c, i) => D.haversineKm(byCode[c], byCode[loopAcw[(i + 1) % n]]));
const pairs = [];
loopAcw.forEach((_, i) => { for (const v of [tAcw[i], tCw[i]]) if (v != null) pairs.push([dist[i], v]); });
// least squares t = a + b * km
const mx = pairs.reduce((a, p) => a + p[0], 0) / pairs.length, my = pairs.reduce((a, p) => a + p[1], 0) / pairs.length;
const b = pairs.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / pairs.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
const a0 = my - b * mx;
const link = loopAcw.map((c, i) => {
  const vals = [tAcw[i], tCw[i]].filter((v) => v != null);
  const measured = vals.length ? vals.reduce((p, q) => p + q, 0) / vals.length : null;
  return {
    from: c, to: loopAcw[(i + 1) % n], km: +dist[i].toFixed(3),
    acw: tAcw[i], cw: tCw[i],
    min: measured ?? Math.max(1, Math.round((a0 + b * dist[i]) * 2) / 2),
    source: measured != null ? 'last-train chain' : 'distance fit',
  };
});
const spurLinks = ['CC1', 'CC2', 'CC3', 'CC4'].slice(0, 3).map((c, i) => {
  const to = D.SPUR[i + 1];
  const km = D.haversineKm(byCode[c], byCode[to]);
  const chain = D.runTimesFromLastTrains([c, to], timing.stations, 'acw')[0] ?? D.runTimesFromLastTrains([to, c], timing.stations, 'cw')[0];
  return { from: c, to, km: +km.toFixed(3), min: chain ?? Math.max(1, Math.round((a0 + b * km) * 2) / 2), source: chain != null ? 'last-train chain' : 'distance fit' };
});

const allFirst = stations.flatMap((s) => [s.first.acw, s.first.cw]).filter((v) => v != null);
const allLast = stations.flatMap((s) => [s.last.acw, s.last.cw]).filter((v) => v != null);
const lapMin = link.reduce((a, l) => a + l.min, 0);

const ds = {
  title: 'KINETIC CITY: Singapore, Circle Line',
  retrieved: today,
  stage6: { ...D.STAGE6, verified: lta.checks },
  stages: D.STAGES,
  service: { ...D.SERVICE, published: { loopPeak: 'about 2 min', spur: 'about 4 min', offPeak: 'about 5 to 6 min' }, timetableAsAt: timing.asAt },
  loop: loopAcw, spur: D.SPUR, cOrder: D.C_ORDER,
  link, spurLinks, lapMin, runFit: { a: +a0.toFixed(3), bPerKm: +b.toFixed(3), n: pairs.length },
  summary: { firstMin: Math.min(...allFirst), lastMin: Math.max(...allLast) },
  stations,
  sources: [
    { what: 'Station labels, Chinese labels (fallback), coordinates', name: 'Wikidata', url: 'https://www.wikidata.org/', licence: 'CC0 1.0' },
    { what: 'Daily passengers per station, June 2024', name: 'English Wikipedia station infoboxes (figures cited to LTA DataMall)', url: 'https://en.wikipedia.org/', licence: 'CC BY-SA 4.0' },
    { what: 'Chinese station names', name: 'data.gov.sg, Train Station Chinese Names (LTA)', url: 'https://data.gov.sg/datasets/d_d312a5b127e1ae74299b8ae664cedd4e/view', licence: 'Singapore Open Data Licence v1.0' },
    { what: 'Station exits', name: 'data.gov.sg, LTA MRT Station Exit (GEOJSON)', url: 'https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view', licence: 'Singapore Open Data Licence v1.0' },
    { what: 'First and last trains per station and direction', name: 'SGTrains First and Last Train Timings (from LTA and SMRT Trains)', url: 'https://www.sgtrains.com/guide-traintiming', licence: 'not open; facts cited, pages not redistributed' },
    { what: 'Stage 6 opening date, frequencies, station depths', name: 'LTA newsroom', url: D.STAGE6.sources[0].url, licence: 'facts cited' },
  ],
};
writeJSON(path.join(ROOT, 'data/ccl.json'), ds);
console.log(`  ${stations.length} stations, ${stations.filter((s) => s.riders).length} with ridership, lap ${lapMin} min, ` +
  `${link.filter((l) => l.source === 'last-train chain').length}/${n} links from last-train chains, first ${D.fmt(ds.summary.firstMin)}, last ${D.fmt(ds.summary.lastMin)}`);

// ---------------------------------------------------------------- Chinese font subset
if (!args.has('--no-font') && !OFFLINE) {
  const chars = [...new Set(stations.map((s) => s.zh || '').join('') + '环线地铁')].join('');
  const css = await get(`https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400&text=${encodeURIComponent(chars)}`);
  const m = /src: url\((https:\/\/fonts\.gstatic\.com\/[^)]+)\) format\('truetype'\)/.exec(css);
  if (!m) throw new Error('Google Fonts did not return a TrueType subset');
  const buf = Buffer.from(await (await fetch(m[1], { headers: { 'User-Agent': UA } })).arrayBuffer());
  writeFileSync(path.join(ROOT, 'fonts/NotoSansSC-subset.ttf'), buf);
  if (!existsSync(path.join(ROOT, 'fonts/OFL-NotoSansSC.txt')))
    writeFileSync(path.join(ROOT, 'fonts/OFL-NotoSansSC.txt'), await get('https://raw.githubusercontent.com/google/fonts/main/ofl/notosanssc/OFL.txt'));
  console.log(`  fonts/NotoSansSC-subset.ttf (${chars.length} glyphs, ${buf.length} bytes)`);
}
