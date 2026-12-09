// Fetch + process the real data for 02 CROWD (Central -> Mid-Levels, Hong Kong).
//
//   node scripts/fetch-data.mjs            # download what is not cached yet, then process
//   node scripts/fetch-data.mjs --process  # process from data/raw only (offline)
//
// Raw downloads go to data/raw/ (git-ignored). Processed, committed outputs:
//   data/hk-central.json   layout in local metres (terrain, buildings, walkways, escalator, streets, parks, zones)
//   data/hk-traffic.json   hourly vehicle volumes of four TD detectors for one real day (+ provenance)
//   data/footfall.csv      the same 24 hourly values in the renderer's CSV interface (zone_a..zone_d)
//
// Sources (see README "Data"):
//   OpenStreetMap via Overpass API (ODbL)
//   Lands Department, HKSAR - 5 m Digital Terrain Model (DATA.GOV.HK)
//   Transport Department, HKSAR - Traffic Data of Strategic / Major Roads, via the DATA.GOV.HK historical archive
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data', 'raw');
const PLACE = JSON.parse(fs.readFileSync(path.join(ROOT, '..', '..', 'shared', 'place.json'), 'utf8'));
const UA = 'superstructure-portfolio/1.0';
const OFFLINE = process.argv.includes('--process');
const log = (...a) => console.log('[fetch]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(path.join(RAW, 'td'), { recursive: true });

// ---------------------------------------------------------------------------
// Study window (WGS84). Central harbourfront (north) up the Mid-Levels escalator (south-west).
// Inside shared/place.json bbox.
const WIN = { west: 114.1440, east: 114.1640, south: 22.2755, north: 22.2900 };
const DATE = '20261117';               // a real, ordinary Tuesday
const DETECTORS = [                    // zone_a..zone_d, west -> east along the harbour corridor
  'AID03103',  // Connaught Road West near Sun Yat Sen Memorial Park - Northbound (1)
  'AID04105',  // Connaught Road West Flyover near Central Police Station - Eastbound
  'AID04218',  // Connaught Road West Flyover near Shun Tak Centre - Westbound
  'TDSIEC10001', // Harcourt Road near Tim Mei Avenue - Eastbound
];
const SAMPLE_MIN = [0, 10, 20, 30, 40, 50]; // archive snapshots used per hour

// local metres per shared/place.json
const LON0 = PLACE.origin.lon, LAT0 = PLACE.origin.lat;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180), KY = 110540;
const toLocal = (lon, lat) => [(lon - LON0) * KX, (lat - LAT0) * KY];
const r1 = (v) => Math.round(v * 10) / 10;

async function get(url, init = {}) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const res = await fetch(url, { ...init, headers: { 'User-Agent': UA, ...(init.headers || {}) } });
      if (res.status === 404) { const e = new Error('HTTP 404'); e.notFound = true; return Promise.reject(e); }
      if (res.status === 429 || res.status >= 500) throw new Error('HTTP ' + res.status);
      if (!res.ok) throw new Error('HTTP ' + res.status + ' ' + url);
      return res;
    } catch (e) {
      if (e.notFound) throw e;
      log('retry', attempt + 1, e.message);
      await sleep(3000 * (attempt + 1));
    }
  }
  throw new Error('failed ' + url);
}
async function cached(file, producer) {
  const f = path.join(RAW, file);
  if (fs.existsSync(f)) return f;
  if (OFFLINE) throw new Error('missing raw file (run without --process): ' + f);
  await producer(f);
  return f;
}

// ---------------------------------------------------------------------------
// 1. OpenStreetMap (Overpass)
const B = PLACE.bbox;
const bb = `${B.south},${B.west},${B.north},${B.east}`;
const OVERPASS = `[out:json][timeout:180];(
way["building"](${bb});relation["building"](${bb});
way["highway"](${bb});
way["natural"="coastline"](${B.south - 0.01},${B.west - 0.01},${B.north + 0.01},${B.east + 0.01});
way["man_made"="pier"](${bb});
way["leisure"~"^(park|garden)$"](${bb});relation["leisure"~"^(park|garden)$"](${bb});
);out geom tags;`;
const osmFile = await cached('osm.json', async (f) => {
  log('overpass…');
  const res = await get('https://overpass-api.de/api/interpreter', { method: 'POST', body: new URLSearchParams({ data: OVERPASS }) });
  fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
});
const osm = JSON.parse(fs.readFileSync(osmFile, 'utf8'));
log('osm elements', osm.elements.length);

// ---------------------------------------------------------------------------
// 2. Lands Department 5 m DTM (whole territory, ESRI ASCII grid in HK1980 Grid, 28 MB zip / 300 MB unzipped).
//    We stream-inflate it once and keep only the rows/cols covering the study window.
const zipFile = await cached('Whole_HK_DTM_5m.zip', async (f) => {
  log('downloading LandsD DTM (28 MB)…');
  const res = await get('https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip');
  fs.writeFileSync(f, Buffer.from(await res.arrayBuffer()));
});

// WGS84 -> HK1980 Grid. HK80 datum shift (LandsD, approx. +-1 m): lat_HK80 = lat_WGS84 + 5.5", lon_HK80 = lon_WGS84 - 8.8".
// Then Transverse Mercator on the International 1924 ellipsoid (m0 = 1).
function toHK80(lon, lat) {
  const a = 6378388, f = 1 / 297, e2 = 2 * f - f * f;
  const phi0 = (22 + 18 / 60 + 43.68 / 3600) * Math.PI / 180, lam0 = (114 + 10 / 60 + 42.80 / 3600) * Math.PI / 180;
  const N0 = 819069.80, E0 = 836694.05;
  const phi = (lat + 5.5 / 3600) * Math.PI / 180, lam = (lon - 8.8 / 3600) * Math.PI / 180;
  const M = (p) => a * ((1 - e2 / 4 - 3 * e2 * e2 / 64) * p - (3 * e2 / 8 + 3 * e2 * e2 / 32) * Math.sin(2 * p) + (15 * e2 * e2 / 256) * Math.sin(4 * p));
  const nu = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
  const dl = lam - lam0, c = Math.cos(phi), t = Math.tan(phi);
  return [E0 + nu * dl * c + nu * (dl * c) ** 3 / 6 * (1 - t * t), N0 + (M(phi) - M(phi0)) + nu * t * (dl * c) ** 2 / 2];
}

const dtmCrop = await cached('dtm-crop.json', async (f) => {
  // the crop is derived from the zip, so it is produced even with --process as long as the zip exists
  const corners = [toHK80(WIN.west - 0.002, WIN.south - 0.002), toHK80(WIN.east + 0.002, WIN.north + 0.002)];
  const e0 = corners[0][0], n0 = corners[0][1], e1 = corners[1][0], n1 = corners[1][1];
  const buf = fs.readFileSync(zipFile);
  if (buf.readUInt32LE(0) !== 0x04034b50) throw new Error('not a zip');
  const method = buf.readUInt16LE(8), nameLen = buf.readUInt16LE(26), extraLen = buf.readUInt16LE(28);
  const start = 30 + nameLen + extraLen;
  if (method !== 8) throw new Error('unexpected zip method ' + method);
  log('inflating DTM rows for the window…');
  const stream = fs.createReadStream(zipFile, { start }).pipe(zlib.createInflateRaw());
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  const hdr = {}; let row = -1, firstRow = -1; const rows = []; let c0, c1;
  for await (const line of rl) {
    if (row < 0) {
      const [k, v] = line.trim().split(/\s+/);
      hdr[k.toLowerCase()] = Number(v);
      if (k.toLowerCase() === 'nodata_value') {
        row = 0;
        c0 = Math.floor((e0 - hdr.xllcorner) / hdr.cellsize); c1 = Math.ceil((e1 - hdr.xllcorner) / hdr.cellsize);
      }
      continue;
    }
    const northing = hdr.yllcorner + (hdr.nrows - row - 0.5) * hdr.cellsize; // cell centre
    row++;
    if (northing > n1) continue;
    if (northing < n0) break;
    if (firstRow < 0) firstRow = row - 1;
    rows.push(line.trim().split(/\s+/).slice(c0, c1 + 1).map(Number));
  }
  stream.destroy();
  // centre of the north-west kept cell, in HK1980 Grid metres
  const out = { source: 'LandsD Whole_HK_DTM_5m.asc', cellsize: hdr.cellsize, nodata: hdr.nodata_value,
    e0: hdr.xllcorner + (c0 + 0.5) * hdr.cellsize, n0: hdr.yllcorner + (hdr.nrows - firstRow - 0.5) * hdr.cellsize, rows };
  fs.writeFileSync(f, JSON.stringify(out));
  log('dtm crop', rows.length, 'x', rows[0].length);
});

// ---------------------------------------------------------------------------
// 3. Transport Department detectors via the DATA.GOV.HK historical archive.
const TD_URL = 'https://resource.data.one.gov.hk/td/traffic-detectors/rawSpeedVol-all.xml';
const ARCH = 'https://api.data.gov.hk/v1/historical-archive';
const tsFile = await cached(`td-versions-${DATE}.json`, async (f) => {
  const res = await get(`${ARCH}/list-file-versions?url=${encodeURIComponent(TD_URL)}&start=${DATE}&end=${DATE}`);
  fs.writeFileSync(f, await res.text());
});
const versions = JSON.parse(fs.readFileSync(tsFile, 'utf8')).timestamps;
const tsMin = (ts) => Number(ts.slice(9, 11)) * 60 + Number(ts.slice(11, 13));
function parseTD(xml) {
  // -> [{ from, to, det: { ID: { vol, lanes, valid } } }]   (vol = vehicles in the 30 s period, valid lanes only)
  const periods = [];
  for (const pm of xml.matchAll(/<period>([\s\S]*?)<\/period>/g)) {
    const p = pm[1];
    const from = /<period_from>([^<]*)/.exec(p)[1], to = /<period_to>([^<]*)/.exec(p)[1];
    const det = {};
    for (const dm of p.matchAll(/<detector><detector_id>([^<]*)<\/detector_id>([\s\S]*?)<\/detector>/g)) {
      if (!DETECTORS.includes(dm[1])) continue;
      let vol = 0, valid = 0, lanes = 0;
      for (const lm of dm[2].matchAll(/<lane>([\s\S]*?)<\/lane>/g)) {
        lanes++;
        if (/<valid>Y<\/valid>/.test(lm[1])) { vol += Number(/<volume>([^<]*)/.exec(lm[1])[1]); valid++; }
      }
      det[dm[1]] = { vol, lanes, valid };
    }
    periods.push({ from, to, det });
  }
  return periods;
}
const wanted = [];
// For each hh:mm target take the closest archived snapshot within 4 minutes; some listed
// versions 404, in which case the next-closest one is used.
for (let h = 0; h < 24; h++) for (const m of SAMPLE_MIN) {
  const target = h * 60 + m;
  const cands = versions.map((ts) => ({ ts, d: Math.abs(tsMin(ts) - target) })).filter((c) => c.d <= 4).sort((a, b) => a.d - b.d);
  for (const { ts } of cands) {
    const ok = path.join(RAW, 'td', ts + '.json'), bad = path.join(RAW, 'td', ts + '.missing');
    if (fs.existsSync(bad)) continue;
    if (!fs.existsSync(ok)) {
      if (OFFLINE) continue;
      try {
        const res = await get(`${ARCH}/get-file?url=${encodeURIComponent(TD_URL)}&time=${ts}`);
        const xml = await res.text();
        const date = (/<date>([^<]*)/.exec(xml) || [])[1];
        fs.writeFileSync(ok, JSON.stringify({ ts, date, periods: parseTD(xml) }));
        process.stdout.write('.');
      } catch (e) {
        if (!e.notFound) throw e;
        fs.writeFileSync(bad, '404'); process.stdout.write('x');
        await sleep(350);
        continue;
      }
      await sleep(350); // be polite
    }
    if (!wanted.includes(ts)) wanted.push(ts);
    break;
  }
}
console.log('');
log('TD snapshots used', wanted.length, 'of', versions.length, 'archived');

// ===========================================================================
// PROCESSING
// ===========================================================================
const inWin = (lon, lat, m = 0) => lon >= WIN.west - m && lon <= WIN.east + m && lat >= WIN.south - m && lat <= WIN.north + m;

// ---- traffic: 30-second volumes -> vehicles per hour ----
const perHour = DETECTORS.map(() => Array.from({ length: 24 }, () => ({ vol: 0, secs: 0, n: 0 })));
for (const ts of wanted) {
  const snap = JSON.parse(fs.readFileSync(path.join(RAW, 'td', ts + '.json'), 'utf8'));
  for (const p of snap.periods) {
    const [hh, mm, ss] = p.from.split(':').map(Number);
    const [h2, m2, s2] = p.to.split(':').map(Number);
    const secs = ((h2 * 3600 + m2 * 60 + s2) - (hh * 3600 + mm * 60 + ss) + 86400) % 86400 || 30;
    DETECTORS.forEach((id, k) => {
      const d = p.det[id];
      if (!d || d.valid < d.lanes) return; // only fully valid readings
      const bin = perHour[k][hh];
      bin.vol += d.vol; bin.secs += secs; bin.n++;
    });
  }
}
const detInfo = Object.fromEntries(fs.readFileSync(await cached('td-detectors.csv', async (f) => {
  const res = await get('https://static.data.gov.hk/td/traffic-data-strategic-major-roads/info/traffic_speed_volume_occ_info.csv');
  fs.writeFileSync(f, await res.text());
}), 'utf8').replace(/^﻿/, '').trim().split(/\r?\n/).slice(1).map((l) => {
  const c = l.split(',');
  return [c[0], { id: c[0], road: c[2].trim(), lat: Number(c[7]), lon: Number(c[8]), direction: c[9] }];
}));
const hourly = perHour.map((bins) => bins.map((b) => (b.secs ? Math.round((b.vol / b.secs) * 3600) : null)));
// fill any missing hour by linear interpolation (cyclic), and record it
const filled = [];
hourly.forEach((arr, k) => {
  for (let h = 0; h < 24; h++) if (arr[h] == null) {
    let a = h, b = h; while (arr[(a + 23) % 24] == null && a > h - 23) a--; while (arr[(b + 1) % 24] == null && b < h + 23) b++;
    const va = arr[(a + 23) % 24], vb = arr[(b + 1) % 24];
    arr[h] = Math.round((va + vb) / 2); filled.push(`${DETECTORS[k]}@${h}`);
  }
});
const traffic = {
  what: 'Vehicles per hour (all lanes) at four Transport Department traffic detectors, estimated from 30-second raw volumes',
  notFootfall: 'These are vehicle counts, not pedestrian counts. The renderer uses them as a proxy for the rhythm of the day.',
  source: 'Transport Department, HKSAR - Traffic Data of Strategic / Major Roads (rawSpeedVol-all.xml) via DATA.GOV.HK historical archive API',
  url: TD_URL, date: `${DATE.slice(0, 4)}-${DATE.slice(4, 6)}-${DATE.slice(6)}`, weekday: 'Tuesday',
  sampling: `per hour: ${SAMPLE_MIN.length} archived snapshots (each 2 x 30 s periods), volume/seconds x 3600; only readings with every lane valid`,
  retrieved: new Date().toISOString().slice(0, 10), // provenance only, never used for frame state
  filledHours: filled,
  detectors: DETECTORS.map((id, k) => ({ zone: 'abcd'[k], ...detInfo[id], local: toLocal(detInfo[id].lon, detInfo[id].lat).map(r1),
    samples: perHour[k].map((b) => b.n), vehPerHour: hourly[k] })),
};
fs.writeFileSync(path.join(ROOT, 'data', 'hk-traffic.json'), JSON.stringify(traffic, null, 1));
fs.writeFileSync(path.join(ROOT, 'data', 'footfall.csv'),
  'hour,zone_a,zone_b,zone_c,zone_d\n' + Array.from({ length: 24 }, (_, h) => [h, ...hourly.map((a) => a[h])].join(',')).join('\n') + '\n');
log('traffic', DETECTORS.map((id, k) => `${id} peak ${Math.max(...hourly[k])}`).join(' | '));

// ---- terrain: resample the DTM crop onto a 10 m local grid ----
const dtm = JSON.parse(fs.readFileSync(dtmCrop, 'utf8'));
const dtmN0 = dtm.n0;
const dtmE0 = dtm.e0;
function dtmAt(lon, lat) {
  const [e, n] = toHK80(lon, lat);
  const fc = (e - dtmE0) / dtm.cellsize, fr = (dtmN0 - n) / dtm.cellsize;
  const c = Math.round(fc), r = Math.round(fr);
  const row = dtm.rows[r]; if (!row) return null;
  const v = row[c];
  return v == null || v === dtm.nodata ? null : v;
}
const GRID = 10; // metres
const [gx0, gy0] = toLocal(WIN.west, WIN.south), [gx1, gy1] = toLocal(WIN.east, WIN.north);
const gnx = Math.ceil((gx1 - gx0) / GRID), gny = Math.ceil((gy1 - gy0) / GRID);
const fromLocal = (x, y) => [x / KX + LON0, y / KY + LAT0];
const elev = [];
for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) {
  // mean of the 5 m cells under this 10 m cell
  let s = 0, n = 0;
  for (const [dx, dy] of [[-2.5, -2.5], [2.5, -2.5], [-2.5, 2.5], [2.5, 2.5]]) {
    const [lon, lat] = fromLocal(gx0 + (i + 0.5) * GRID + dx, gy0 + (j + 0.5) * GRID + dy);
    const v = dtmAt(lon, lat); if (v != null) { s += v; n++; }
  }
  elev.push(n ? r1(s / n) : null);
}

// ---- coastline -> land mask (sea = right-hand side of the coastline direction in OSM) ----
const coast = [];
for (const e of osm.elements) if (e.tags?.natural === 'coastline' && e.geometry)
  for (let k = 0; k < e.geometry.length - 1; k++) coast.push([toLocal(e.geometry[k].lon, e.geometry[k].lat), toLocal(e.geometry[k + 1].lon, e.geometry[k + 1].lat)]);
function isWater(x, y) {
  let best = Infinity, side = 0;
  for (const [a, b] of coast) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / L2));
    const px = a[0] + t * dx - x, py = a[1] + t * dy - y, d = px * px + py * py;
    if (d < best - 1e-6) { best = d; side = dx * (y - a[1]) - dy * (x - a[0]); }
  }
  return side < 0; // land is on the left of an OSM coastline way
}
const water = [];
for (let j = 0; j < gny; j++) for (let i = 0; i < gnx; i++) water.push(isWater(gx0 + (i + 0.5) * GRID, gy0 + (j + 0.5) * GRID) ? 1 : 0);

// ---- helpers for vector features ----
const lineLocal = (g) => g.map((p) => toLocal(p.lon, p.lat));
function simplify(pts, tol) { // Douglas-Peucker
  if (pts.length < 3) return pts;
  const [a, b] = [pts[0], pts[pts.length - 1]];
  let idx = -1, dmax = 0;
  for (let k = 1; k < pts.length - 1; k++) {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    const d = Math.abs(dy * pts[k][0] - dx * pts[k][1] + b[0] * a[1] - b[1] * a[0]) / L;
    if (d > dmax) { dmax = d; idx = k; }
  }
  if (dmax <= tol) return [a, b];
  return [...simplify(pts.slice(0, idx + 1), tol).slice(0, -1), ...simplify(pts.slice(idx), tol)];
}
const anyIn = (g, m = 0) => g.some((p) => inWin(p.lon, p.lat, m));
const layerOf = (t) => { const v = parseInt(String(t.layer ?? '').split(';')[0], 10); return Number.isFinite(v) ? v : 0; };
const area = (poly) => { let s = 0; for (let k = 0; k < poly.length; k++) { const [x1, y1] = poly[k], [x2, y2] = poly[(k + 1) % poly.length]; s += x1 * y2 - x2 * y1; } return s / 2; };

// ---- dominant street-grid orientation (area-weighted histogram of building edge bearings, mod 90) ----
const hist = new Float64Array(90);
// ---- buildings ----
const buildings = [];
const pushBuilding = (ring, t) => {
  const pts = ring.slice(0, -1);
  if (pts.length < 3) return;
  const A = Math.abs(area(pts));
  if (A < 60) return;
  let h = Number.parseFloat(t.height), src = 'height';
  if (!Number.isFinite(h)) { const lv = Number.parseFloat(t['building:levels']); if (Number.isFinite(lv)) { h = lv * 3.2; src = 'levels'; } }
  if (!Number.isFinite(h)) { h = null; src = 'none'; }
  for (let k = 0; k < pts.length; k++) {
    const [x1, y1] = pts[k], [x2, y2] = pts[(k + 1) % pts.length];
    const L = Math.hypot(x2 - x1, y2 - y1);
    const b = ((Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI + 360) % 90;
    hist[Math.floor(b)] += L * L;
  }
  buildings.push({ poly: simplify(pts, 1.0).map(([x, y]) => [r1(x), r1(y)]), h: h == null ? null : r1(h), hsrc: src, area: Math.round(A),
    kind: t.building, name: t['name:en'] || undefined });
};
for (const e of osm.elements) {
  const t = e.tags || {};
  if (!t.building || t.building === 'no' || t.building === 'roof' && false) continue;
  if (e.type === 'way' && e.geometry && anyIn(e.geometry)) pushBuilding(lineLocal(e.geometry), t);
  if (e.type === 'relation' && e.members) for (const m of e.members) if (m.role === 'outer' && m.geometry && anyIn(m.geometry) && m.geometry.length > 3) {
    const g = m.geometry; if (g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon) pushBuilding(lineLocal(g), t);
  }
}
// smooth the histogram and take the peak -> bearing of the grid (0..90)
let bestB = 0, bestV = -1;
for (let b = 0; b < 90; b++) { let v = 0; for (let k = -4; k <= 4; k++) v += hist[(b + k + 90) % 90] * (5 - Math.abs(k)); if (v > bestV) { bestV = v; bestB = b; } }

// ---- streets (ground level) ----
const STREET_W = { trunk: 18, primary: 14, secondary: 11, tertiary: 9, unclassified: 7, residential: 7, pedestrian: 8, service: 5, footway: 3, steps: 3, living_street: 6 };
const streets = [], walkways = [], escalator = [];
for (const e of osm.elements) {
  const t = e.tags || {};
  if (e.type !== 'way' || !t.highway || !e.geometry || !anyIn(e.geometry, 0.001)) continue;
  const pts = simplify(lineLocal(e.geometry), 1.5).map(([x, y]) => [r1(x), r1(y)]);
  const L = layerOf(t);
  const name = t['name:en'] || t.name || '';
  const isFoot = ['footway', 'pedestrian', 'steps', 'corridor', 'path'].includes(t.highway);
  if (/Mid-Levels Escalator/i.test(name)) { escalator.push(...lineLocal(e.geometry)); continue; }
  if (isFoot && t.indoor === 'yes') continue;
  if (isFoot && (t.bridge && t.bridge !== 'no' || L >= 1)) {
    walkways.push({ pts, layer: Math.max(1, L), covered: t.covered === 'yes' || t.bridge === 'covered', kind: t.highway, conveying: t.conveying || undefined });
  } else if (L >= 1 || (t.bridge && t.bridge !== 'no')) {
    // elevated roads (flyovers): drawn as plain decks without crowds
    if (STREET_W[t.highway] || /_link$/.test(t.highway)) streets.push({ pts, w: STREET_W[t.highway.replace('_link', '')] || 8, layer: Math.max(1, L), kind: t.highway });
  } else if (L >= 0 && (STREET_W[t.highway] || /_link$/.test(t.highway))) {
    if (t.highway === 'footway' && t.footway === 'crossing') continue;
    streets.push({ pts, w: STREET_W[t.highway.replace('_link', '')] || 8, layer: 0, kind: t.highway });
  }
}
// Escalator: order all of its OSM nodes along the line between its two extreme nodes, then simplify.
let esc = [];
if (escalator.length) {
  let lo = escalator[0], hi = escalator[0];
  // lower end = north-east most (Queen's Road Central), upper end = south-west most
  for (const p of escalator) { if (p[0] + p[1] > lo[0] + lo[1]) lo = p; if (p[0] + p[1] < hi[0] + hi[1]) hi = p; }
  const dx = hi[0] - lo[0], dy = hi[1] - lo[1], L2 = dx * dx + dy * dy;
  // The way is mapped as several parallel pieces (up/down stairs, landings), so average all nodes
  // in 30 m bins along the lower->upper axis to get one centre line.
  const L = Math.sqrt(L2), BIN = 30, bins = [];
  for (const p of escalator) {
    const t = ((p[0] - lo[0]) * dx + (p[1] - lo[1]) * dy) / L;
    const k = Math.min(Math.floor(t / BIN), Math.floor(L / BIN));
    (bins[k] ||= []).push(p);
  }
  const line = [lo];
  for (const b of bins) if (b) line.push([b.reduce((s, p) => s + p[0], 0) / b.length, b.reduce((s, p) => s + p[1], 0) / b.length]);
  line.push(hi);
  esc = simplify(line, 3).map(([x, y]) => [r1(x), r1(y)]);
}

// ---- piers and parks ----
const piers = [], parks = [];
for (const e of osm.elements) {
  const t = e.tags || {};
  if (t.man_made === 'pier' && e.geometry && anyIn(e.geometry, 0.001)) {
    const pts = lineLocal(e.geometry);
    const closed = e.geometry.length > 3 && e.geometry[0].lat === e.geometry.at(-1).lat && e.geometry[0].lon === e.geometry.at(-1).lon;
    piers.push({ pts: simplify(closed ? pts.slice(0, -1) : pts, 1).map(([x, y]) => [r1(x), r1(y)]), closed });
  }
  if ((t.leisure === 'park' || t.leisure === 'garden')) {
    const rings = e.type === 'way' && e.geometry ? [e.geometry] : (e.members || []).filter((m) => m.role === 'outer' && m.geometry).map((m) => m.geometry);
    for (const g of rings) if (anyIn(g) && g.length > 3) {
      const pts = lineLocal(g).slice(0, -1);
      if (Math.abs(area(pts)) > 400) parks.push({ poly: simplify(pts, 2).map(([x, y]) => [r1(x), r1(y)]), name: t['name:en'] || t.name || '' });
    }
  }
}

// ---- zones: nearest detector (Voronoi in local metres) ----
const detLocal = traffic.detectors.map((d) => d.local);

const central = {
  place: PLACE.name,
  projection: PLACE.localProjection,
  window: WIN, windowLocal: { x0: r1(gx0), y0: r1(gy0), x1: r1(gx1), y1: r1(gy1) },
  gridBearingDeg: bestB, // dominant orientation of building edges (deg clockwise from north, mod 90)
  terrain: { x0: r1(gx0), y0: r1(gy0), cell: GRID, nx: gnx, ny: gny, elev, water,
    source: 'Lands Department HKSAR 5 m DTM, averaged to 10 m; water from OSM coastline' },
  buildings, streets, walkways, escalator: esc, piers, parks,
  detectors: traffic.detectors.map((d) => ({ zone: d.zone, id: d.id, road: d.road, local: d.local })),
  credits: ['© OpenStreetMap contributors (ODbL)', 'Lands Department, HKSAR - 5 m DTM', 'Transport Department, HKSAR - traffic detectors'],
  osmTimestamp: osm.osm3s?.timestamp_osm_base,
};
fs.writeFileSync(path.join(ROOT, 'data', 'hk-central.json'), JSON.stringify(central));
const sz = fs.statSync(path.join(ROOT, 'data', 'hk-central.json')).size;
log(`central: ${buildings.length} buildings (${buildings.filter((b) => b.h != null).length} with height/levels), ${streets.length} streets, ${walkways.length} elevated walkways, escalator ${esc.length} pts, ${piers.length} piers, ${parks.length} parks, grid bearing ${bestB} deg, terrain ${gnx}x${gny}, ${(sz / 1024).toFixed(0)} KB`);
const ev = elev.filter((v) => v != null);
log('elev range', Math.min(...ev), Math.max(...ev), 'water cells', water.reduce((a, b) => a + b, 0));
