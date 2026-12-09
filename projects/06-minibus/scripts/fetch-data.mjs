// Fetch green minibus route HKI 1 from the Transport Department's GMB open data API and
// write data/hk-gmb-1.json (the file the renderer and the live fallback read).
//
//   node scripts/fetch-data.mjs            # API -> data/raw/ -> data/hk-gmb-1.json
//   node scripts/fetch-data.mjs --offline  # re-process data/raw/ only
//
// Source: https://data.etagmb.gov.hk (DATA.GOV.HK, Transport Department, HKSAR).
// Elevation: Lands Department 5 m Digital Terrain Model (HK1980 Grid), bilinear at each stop's
// HK80 coordinate. The 28.7 MB zip is reused from chapter 02/03's data/raw/ if present, else
// downloaded; the sampled heights are cached in data/raw/elevation.json for --offline.
import fs from 'node:fs';
import zlib from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  toLocal, cumulativeDistance, headwaysFor, departuresFromHeadways, serviceSpan, scheduledOffsets,
} from '../src/route.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROJ = path.resolve(HERE, '..');
const ROOT = path.resolve(PROJ, '..', '..');
const RAW = path.join(PROJ, 'data', 'raw');
const OFFLINE = process.argv.includes('--offline');
const BASE = 'https://data.etagmb.gov.hk';
const UA = { 'User-Agent': 'kinetic-city-portfolio/1.0' };
const DIR_SEQ = 2; // Central (Hong Kong Station) -> The Peak

fs.mkdirSync(RAW, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const urls = [];

async function get(rel, file) {
  const url = BASE + rel;
  urls.push(url);
  const dest = path.join(RAW, file);
  if (OFFLINE) return JSON.parse(fs.readFileSync(dest, 'utf8'));
  await sleep(250); // polite: one request at a time
  const res = await fetch(url, { headers: UA, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const txt = await res.text();
  fs.writeFileSync(dest, txt);
  return JSON.parse(txt);
}

// Short labels for the drawing, abbreviated by hand from the official stop names
const SHORT = {
  20014492: ['HONG KONG STN', '香港站'],
  20004107: ['IFC', '國際金融中心'],
  20006958: ['CITY HALL', '大會堂'],
  20000026: ['COTTON TREE DR', '紅棉路'],
  20014493: ['PEAK RD', '山頂道'],
  20014494: ['MT KELLETT RD', '加列山道'],
  20014489: ['THE PEAK', '山頂廣場'],
};

const route = await get('/route/HKI/1', 'route-HKI-1.json');
const r = route.data.find((d) => /normal/i.test(d.description_en)) || route.data[0];
const rid = r.route_id;
const dir = r.directions.find((d) => d.route_seq === DIR_SEQ);
const rs = await get(`/route-stop/${rid}/${DIR_SEQ}`, `route-stop-${rid}-${DIR_SEQ}.json`);
await get(`/route-stop/${rid}/1`, `route-stop-${rid}-1.json`); // kept for reference (Peak -> Central)
const stopsRaw = rs.data.route_stops;

const place = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared', 'place.json'), 'utf8'));
if (!OFFLINE) urls.push('https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip');
const DTM_URL = 'https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip';

// Stream the zip's single .asc entry through inflate and keep only the rows we need.
async function dtmHeights(points) {
  const candidates = [
    path.join(RAW, 'dtm5m.zip'),
    path.join(ROOT, 'projects', '03-shards', 'data', 'raw', 'dtm5m.zip'),
    path.join(ROOT, 'projects', '02-crowd', 'data', 'raw', 'Whole_HK_DTM_5m.zip'),
  ];
  let zip = candidates.find((p) => fs.existsSync(p));
  if (!zip) {
    console.log(`downloading ${DTM_URL} (28.7 MB) ...`);
    const res = await fetch(DTM_URL, { headers: UA });
    if (!res.ok) throw new Error(`DTM: HTTP ${res.status}`);
    zip = candidates[0];
    fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  }
  const buf = fs.readFileSync(zip);
  if (buf.readUInt32LE(0) !== 0x04034b50 || buf.readUInt16LE(8) !== 8) throw new Error('DTM zip: unexpected format');
  const start = 30 + buf.readUInt16LE(26) + buf.readUInt16LE(28);
  const csize = buf.readUInt32LE(18) || buf.length - start;
  const inflate = zlib.createInflateRaw();
  inflate.end(buf.subarray(start, start + csize));
  const hdr = {};
  const want = new Map(); // row index -> parsed values
  let rowIdx = -1, rest = '';
  const needRows = new Set();
  const plan = [];
  for await (const chunk of inflate) {
    const lines = (rest + chunk.toString('latin1')).split('\n');
    rest = lines.pop();
    for (const line of lines) {
      if (rowIdx < 0) {
        const m = /^(\w+)\s+(-?[\d.]+)/.exec(line);
        if (m) { hdr[m[1].toLowerCase()] = Number(m[2]); if (m[1].toLowerCase() === 'nodata_value') {
          rowIdx = 0;
          const top = hdr.yllcorner + hdr.nrows * hdr.cellsize;
          for (const p of points) {
            const fc = (p.E - hdr.xllcorner) / hdr.cellsize - 0.5, fr = (top - p.N) / hdr.cellsize - 0.5;
            const c = Math.floor(fc), r = Math.floor(fr);
            plan.push({ c, r, u: fc - c, v: fr - r });
            needRows.add(r); needRows.add(r + 1);
          }
        } }
        continue;
      }
      if (needRows.has(rowIdx)) want.set(rowIdx, line.trim().split(/\s+/).map(Number));
      rowIdx++;
      if (want.size === needRows.size) break;
    }
    if (rowIdx >= 0 && want.size === needRows.size) { inflate.destroy(); break; }
  }
  return plan.map(({ c, r, u, v }) => {
    const a = want.get(r), b = want.get(r + 1);
    const q = [a[c], a[c + 1], b[c], b[c + 1]];
    if (q.some((x) => x === hdr.nodata_value)) return null;
    return (1 - u) * (1 - v) * q[0] + u * (1 - v) * q[1] + (1 - u) * v * q[2] + u * v * q[3];
  });
}

const stops = [];
const etas = [];
const infos = [];
for (const s of stopsRaw) infos.push(await get(`/stop/${s.stop_id}`, `stop-${s.stop_id}.json`));
// the API's hk80 block names northing "latitude" and easting "longitude"
const hk80 = infos.map((i) => ({ E: i.data.coordinates.hk80.longitude, N: i.data.coordinates.hk80.latitude }));
const elevFile = path.join(RAW, 'elevation.json');
let heights;
if (OFFLINE && fs.existsSync(elevFile)) heights = JSON.parse(fs.readFileSync(elevFile, 'utf8')).heights;
else {
  heights = await dtmHeights(hk80);
  fs.writeFileSync(elevFile, JSON.stringify({ source: DTM_URL, note: 'bilinear on the 5 m grid at each stop (HK80 E/N from the stop API)', stops: stopsRaw.map((s) => s.stop_id), hk80, heights }, null, 1));
}
for (const [k, s] of stopsRaw.entries()) {
  const info = infos[k];
  const { latitude: lat, longitude: lon } = info.data.coordinates.wgs84;
  const { x, y } = toLocal(lon, lat, place.origin);
  const z = heights[k];
  const [shortEn, shortTc] = SHORT[s.stop_id] || [s.name_en.split(',')[0].toUpperCase(), s.name_tc.split(',')[0]];
  stops.push({
    seq: s.stop_seq, id: s.stop_id, name_en: s.name_en.trim(), name_tc: s.name_tc.trim(), short_en: shortEn, short_tc: shortTc,
    lat: +lat.toFixed(6), lon: +lon.toFixed(6), x: +x.toFixed(1), y: +y.toFixed(1), z: z == null ? null : +z.toFixed(1),
  });
  etas.push((await get(`/eta/route-stop/${rid}/${DIR_SEQ}/${s.stop_seq}`, `eta-${rid}-${DIR_SEQ}-${s.stop_seq}.json`)));
}
const dist = cumulativeDistance(stops);
stops.forEach((s, i) => { s.dist = Math.round(dist[i]); });

const offsets = scheduledOffsets(etas.map((e) => e.data));
const etaStamp = etas[0]?.generated_timestamp || null;

const day = (type) => {
  const rows = headwaysFor(dir, type);
  const deps = departuresFromHeadways(rows);
  return {
    rows: rows.map((h) => ({ start: h.start_time.slice(0, 5), end: h.end_time.slice(0, 5), every: h.frequency, upper: h.frequency_upper ?? null })),
    departures: deps.map((t) => +t.toFixed(2)),
    ...serviceSpan(rows),
  };
};

const out = {
  title: 'Green minibus HKI 1, Central (Hong Kong Station) to The Peak',
  route: { id: rid, region: r.region, code: r.route_code, description: r.description_en },
  direction: { seq: DIR_SEQ, orig_en: dir.orig_en, orig_tc: dir.orig_tc, dest_en: dir.dest_en, dest_tc: dir.dest_tc, headwaysUpdated: dir.data_timestamp },
  retrieved: (route.generated_timestamp || new Date().toISOString()).slice(0, 10),
  source: {
    provider: 'Transport Department, HKSAR: Green Minibus open data (route, stop, ETA), via DATA.GOV.HK',
    base: BASE,
    urls: [...new Set(urls)],
    licence: 'DATA.GOV.HK Terms and Conditions of Use: free use with attribution; data provided "as is"',
    elevation: `Lands Department, HKSAR: Digital Terrain Model 5 m (${DTM_URL}), bilinear at each stop's HK80 grid coordinate`,
    distance: 'straight line between consecutive stops (the road winds; real driving distance is longer)',
    credit: 'DATA: TRANSPORT DEPARTMENT, HKSAR · GMB OPEN DATA · LANDS DEPARTMENT DTM · DATA.GOV.HK',
  },
  stops,
  scheduledMinutesFromFirstStop: offsets,
  scheduledFrom: { etaSnapshot: etaStamp, note: 'earliest "Scheduled" ETA at each stop minus the earliest at the first stop, from one ETA snapshot' },
  timetable: { weekday: day('weekday'), holiday: day('holiday') },
};
fs.writeFileSync(path.join(PROJ, 'data', 'hk-gmb-1.json'), JSON.stringify(out, null, 1));
console.log(`route ${rid}: ${stops.length} stops, z ${stops.map((s) => s.z).join(' / ')} m`);
console.log(`dist ${stops.map((s) => s.dist).join(' / ')} m · scheduled offsets ${offsets?.map((o) => o?.toFixed(1)).join(' / ')} min`);
console.log(`weekday ${out.timetable.weekday.departures.length} departures, holiday ${out.timetable.holiday.departures.length}`);
