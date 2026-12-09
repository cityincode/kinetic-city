// data.js - the Circle Line station table, page parsers and the dataset builder.
// Pure functions only (no network, no file system), so tests can feed them fixtures.
//
// Station order and codes are fixed here, not trusted from any one source: LTA's own codes,
// CC1 Dhoby Ghaut to CC29 HarbourFront (CC18 Bukit Brown is a shell, never opened), the
// Circle Line Extension CE1 Bayfront and CE2 Marina Bay (renumbered CC34 and CC33 when the
// loop closed), and Stage 6: CC30 Keppel, CC31 Cantonment, CC32 Prince Edward Road.

// stage: the opening stage of each station (Wikipedia "Circle Line (Singapore)", History).
//   S3   Bartley to Marymount, 28 May 2009
//   S12  Dhoby Ghaut to Bartley (with Promenade to Stadium), 17 Apr 2010
//   S45  Marymount to HarbourFront, 8 Oct 2011
//   CE   Promenade to Marina Bay (Circle Line Extension), 14 Jan 2012
//   S6   HarbourFront to Marina Bay, Stage 6 (the subject of this piece)
export const STATIONS = [
  { code: 'CC1', name: 'Dhoby Ghaut', qid: 'Q3234475', wp: 'Dhoby_Ghaut_MRT_station', stage: 'S12', sg: 'Dhoby+Ghaut' },
  { code: 'CC2', name: 'Bras Basah', qid: 'Q1089384', wp: 'Bras_Basah_MRT_station', stage: 'S12', sg: 'Bras+Basah' },
  { code: 'CC3', name: 'Esplanade', qid: 'Q1089392', wp: 'Esplanade_MRT_station', stage: 'S12', sg: 'Esplanade' },
  { code: 'CC4', name: 'Promenade', qid: 'Q1089363', wp: 'Promenade_MRT_station', stage: 'S12', sg: 'Promenade' },
  { code: 'CC5', name: 'Nicoll Highway', qid: 'Q4217206', wp: 'Nicoll_Highway_MRT_station', stage: 'S12', sg: 'Nicoll+Highway' },
  { code: 'CC6', name: 'Stadium', qid: 'Q1089469', wp: 'Stadium_MRT_station', stage: 'S12', sg: 'Stadium' },
  { code: 'CC7', name: 'Mountbatten', qid: 'Q1089377', wp: 'Mountbatten_MRT_station', stage: 'S12', sg: 'Mountbatten' },
  { code: 'CC8', name: 'Dakota', qid: 'Q1089352', wp: 'Dakota_MRT_station', stage: 'S12', sg: 'Dakota' },
  { code: 'CC9', name: 'Paya Lebar', qid: 'Q3272113', wp: 'Paya_Lebar_MRT_station', stage: 'S12', sg: 'Paya+Lebar' },
  { code: 'CC10', name: 'MacPherson', qid: 'Q1089389', wp: 'MacPherson_MRT_station', stage: 'S12', sg: 'MacPherson' },
  { code: 'CC11', name: 'Tai Seng', qid: 'Q1089339', wp: 'Tai_Seng_MRT_station', stage: 'S3', sg: 'Tai+Seng' },
  { code: 'CC12', name: 'Bartley', qid: 'Q1089462', wp: 'Bartley_MRT_station', stage: 'S3', sg: 'Bartley' },
  { code: 'CC13', name: 'Serangoon', qid: 'Q2295436', wp: 'Serangoon_MRT_station', stage: 'S3', sg: 'Serangoon' },
  { code: 'CC14', name: 'Lorong Chuan', qid: 'Q1089345', wp: 'Lorong_Chuan_MRT_station', stage: 'S3', sg: 'Lorong+Chuan' },
  { code: 'CC15', name: 'Bishan', qid: 'Q3234658', wp: 'Bishan_MRT_station', stage: 'S3', sg: 'Bishan' },
  { code: 'CC16', name: 'Marymount', qid: 'Q1089474', wp: 'Marymount_MRT_station', stage: 'S3', sg: 'Marymount' },
  { code: 'CC17', name: 'Caldecott', qid: 'Q3521474', wp: 'Caldecott_MRT_station', stage: 'S45', sg: 'Caldecott' },
  { code: 'CC19', name: 'Botanic Gardens', qid: 'Q11117393', wp: 'Botanic_Gardens_MRT_station', stage: 'S45', sg: 'Botanic+Gardens' },
  { code: 'CC20', name: 'Farrer Road', qid: 'Q3524122', wp: 'Farrer_Road_MRT_station', stage: 'S45', sg: 'Farrer+Road' },
  { code: 'CC21', name: 'Holland Village', qid: 'Q1097460', wp: 'Holland_Village_MRT_station', stage: 'S45', sg: 'Holland+Village' },
  { code: 'CC22', name: 'Buona Vista', qid: 'Q3272258', wp: 'Buona_Vista_MRT_station', stage: 'S45', sg: 'Buona+Vista' },
  { code: 'CC23', name: 'one-north', qid: 'Q1097449', wp: 'One-north_MRT_station', stage: 'S45', sg: 'one-north' },
  { code: 'CC24', name: 'Kent Ridge', qid: 'Q6391878', wp: 'Kent_Ridge_MRT_station', stage: 'S45', sg: 'Kent+Ridge' },
  { code: 'CC25', name: 'Haw Par Villa', qid: 'Q3524310', wp: 'Haw_Par_Villa_MRT_station', stage: 'S45', sg: 'Haw+Par+Villa' },
  { code: 'CC26', name: 'Pasir Panjang', qid: 'Q7142160', wp: 'Pasir_Panjang_MRT_station', stage: 'S45', sg: 'Pasir+Panjang' },
  { code: 'CC27', name: 'Labrador Park', qid: 'Q3521325', wp: 'Labrador_Park_MRT_station', stage: 'S45', sg: 'Labrador+Park' },
  { code: 'CC28', name: 'Telok Blangah', qid: 'Q7697798', wp: 'Telok_Blangah_MRT_station', stage: 'S45', sg: 'Telok+Blangah' },
  { code: 'CC29', name: 'HarbourFront', qid: 'Q3272355', wp: 'HarbourFront_MRT_station', stage: 'S45', sg: 'HarbourFront' },
  { code: 'CC30', name: 'Keppel', qid: 'Q20983869', wp: 'Keppel_MRT_station', stage: 'S6', sg: 'Keppel', depthM: 20 },
  { code: 'CC31', name: 'Cantonment', qid: 'Q19580291', wp: 'Cantonment_MRT_station', stage: 'S6', sg: 'Cantonment', depthM: 28 },
  { code: 'CC32', name: 'Prince Edward Road', qid: 'Q22082862', wp: 'Prince_Edward_Road_MRT_station', stage: 'S6', sg: 'Prince+Edward+Road', depthM: 30 },
  { code: 'CC33', legacy: 'CE2', name: 'Marina Bay', qid: 'Q2292422', wp: 'Marina_Bay_MRT_station', stage: 'CE', sg: 'Marina+Bay' },
  { code: 'CC34', legacy: 'CE1', name: 'Bayfront', qid: 'Q1106644', wp: 'Bayfront_MRT_station', stage: 'CE', sg: 'Bayfront' },
];

export const STAGES = {
  S3: { opened: '2009-05-28', label: 'Stage 3, Bartley to Marymount' },
  S12: { opened: '2010-04-17', label: 'Stages 1 and 2, Dhoby Ghaut to Bartley' },
  S45: { opened: '2011-10-08', label: 'Stages 4 and 5, Marymount to HarbourFront' },
  CE: { opened: '2012-01-14', label: 'Circle Line Extension, Promenade to Marina Bay' },
  S6: { opened: '2026-07-12', label: 'Stage 6, HarbourFront to Marina Bay' },
};

// The researched status of Stage 6, checked on 2026-12-09 (see README, Data).
export const STAGE6 = {
  status: 'open',
  opened: '2026-07-12',
  announced: '2026-05-14',
  preview: '2026-07-04',
  stations: ['CC30', 'CC31', 'CC32'],
  closes: ['CC29', 'CC33'], // HarbourFront back to Marina Bay
  sources: [
    { name: 'LTA news release, 14 May 2026: Circle Line Stage 6 to open for public preview on 4 July 2026', url: 'https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/5/news-releases/circle-line-stage-6-to-open-for-public-preview-on-4-july-2026.html' },
    { name: 'LTA news release, June 2026: Explore three new Circle Line Stage 6 stations on 4 July 2026 (train frequency from 12 July)', url: 'https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/6/news-releases/explore-three-new-circle-line-stage-6-stations-on-4-july-2026.html' },
    { name: 'SGTrains, July 2026: Singapore\'s Circle Line has finally gone full circle', url: 'https://blog.sgtrains.com/2026/07/singapores-circle-line-has-finally-gone-full-circle-three-new-ccl6-stations-open-on-jul-12-2026/' },
    { name: 'Wikipedia: Circle Line (Singapore), Stage 6 opened on 12 July 2026', url: 'https://en.wikipedia.org/wiki/Circle_Line_(Singapore)' },
  ],
};

// Service frequencies from 12 July 2026, as published by LTA (June 2026 release, above):
// main loop about 2 min at peak; Dhoby Ghaut to Promenade, Bayfront, Marina Bay about 4 min;
// off-peak and weekends about 5 to 6 min. Peak windows are NOT published with these figures:
// the windows below are an assumption of this piece (see README).
export const SERVICE = {
  loopPeak: 2,
  spurPeak: 4,
  offPeak: 5.5,
  peaks: [[7 * 60 + 0, 9 * 60 + 30], [17 * 60 + 30, 20 * 60 + 0]], // assumed, minutes after 00:00
  ramp: 30, // minutes to change between peak and off-peak headway (assumed)
  early: 7, // headway before the morning shoulder, 05:30 to 06:30 (assumed)
  late: 7,  // headway after 22:30 (assumed)
};

// ---------------------------------------------------------------- loop topology
// Anticlockwise (ACW) runs with the codes: CC4 -> CC5 ... CC29 -> CC30 ... CC34 -> CC4.
// (Promenade is east of the centre, HarbourFront south-west: increasing codes go
// east -> north -> west -> south -> east, counter-clockwise on the map.)
export const LOOP = STATIONS.filter((s) => s.code !== 'CC1' && s.code !== 'CC2' && s.code !== 'CC3').map((s) => s.code);
export const SPUR = ['CC1', 'CC2', 'CC3', 'CC4'];
export const C_ORDER = STATIONS.slice(0, 28).map((s) => s.code); // the C as built, CC1..CC29
export const codeNum = (c) => +c.replace(/\D/g, '');

// ---------------------------------------------------------------- time helpers
// minutes after 00:00 of the service day; 00:00 to 02:59 count as 24:00 to 26:59
export function toMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm).trim());
  if (!m) return null;
  let h = +m[1];
  if (h < 3) h += 24;
  return h * 60 + +m[2];
}
export const fmt = (min) => {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- parsers
const decode = (s) =>
  s.replace(/&ndash;/g, '-').replace(/&mdash;/g, '-').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// SGTrains first/last train page: the Circle Line table (id="cc").
// Returns { headers: ['Mon-Fri','Sat','Sun & PH','Daily'], rows: [{ dir, dest, first: {weekday, sat, sun}, last }] }
export function parseTimingPage(html) {
  // the table straight after the "Circle Line" heading (its id varies: "cc", "cs", ...)
  const m = /Circle Line\s*<span class="sr-only">[^<]*<\/span><\/div>\s*<table id="\w+"[^>]*>([\s\S]*?)<\/table>/.exec(html);
  if (!m) return null;
  const t = m[1];
  const headers = [...t.matchAll(/<th class="(?:first|last)-header">([\s\S]*?)<\/th>/g)].map((x) => decode(x[1]));
  const rows = [];
  for (const r of t.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const cells = [...r[1].matchAll(/<td class="([^"]+)">([\s\S]*?)<\/td>/g)];
    if (!cells.length || cells[0][1] !== 'destination') continue;
    const dir = /ccl-acw/.test(cells[0][2]) ? 'acw' : /ccl-cw/.test(cells[0][2]) ? 'cw' : null;
    const dest = decode(cells[0][2]);
    const times = cells.slice(1).map((c) => {
      const v = decode(c[2]);
      return /^\d{1,2}:\d{2}$/.test(v) ? v : null;
    });
    const col = (label) => {
      const i = headers.findIndex((h) => label.test(h));
      return i >= 0 ? times[i] : null;
    };
    rows.push({
      dir, dest,
      first: {
        weekday: col(/^Mon-(Fri|Sat)$/),
        sat: col(/^Sat$/) ?? col(/^Mon-Sat$/),
        sun: col(/^Sun/),
      },
      last: col(/^Daily$/),
    });
  }
  const asAt = /Information as at ([^<]+?)<\/?/.exec(html);
  return { headers, rows, asAt: asAt ? decode(asAt[1]) : null };
}

// Wikipedia station article wikitext: the infobox "passengers" and "pass_year" fields.
export function parseInfoboxRidership(wikitext) {
  const p = /\|\s*passengers\s*=\s*([^\n<|]*)/.exec(wikitext);
  const y = /\|\s*pass_year\s*=\s*([^\n<|]*)/.exec(wikitext);
  const raw = p ? p[1].trim() : '';
  const n = /([\d,]+)\s*per day/i.exec(raw);
  return {
    perDay: n ? +n[1].replace(/,/g, '') : null,
    period: y && y[1].trim() ? y[1].trim() : null,
    citesDataMall: /datamall|mytransport/i.test(wikitext.slice(p ? p.index : 0, (p ? p.index : 0) + 600)),
  };
}

// data.gov.sg "Train Station Chinese Names" CSV (LTA): stn_code, mrt_station_english, mrt_station_chinese, ...
export function parseChineseNames(csv) {
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const head = splitCsv(lines[0]).map((h) => h.trim().toLowerCase());
  const ic = head.findIndex((h) => /code/.test(h));
  const ie = head.findIndex((h) => /english/.test(h));
  const iz = head.findIndex((h) => /chinese/.test(h));
  const out = {};
  for (const l of lines.slice(1)) {
    const c = splitCsv(l);
    if (c[ic]) out[c[ic].trim()] = { en: c[ie]?.trim(), zh: c[iz]?.trim() };
  }
  return out;
}
function splitCsv(line) {
  const out = [];
  let cur = '', q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out;
}

// data.gov.sg "LTA MRT Station Exit (GEOJSON)": count exits per station name.
export function countExits(geojson) {
  const counts = {};
  for (const f of geojson.features || []) {
    const p = f.properties || {};
    let name = p.STATION_NA || p.station_na || p.Name || '';
    if (!name && p.Description) {
      const m = /STATION_NA<\/th>\s*<td>([^<]+)</.exec(p.Description);
      if (m) name = m[1];
    }
    name = String(name).replace(/\s+(MRT|LRT)\s+STATION$/i, '').trim().toUpperCase();
    if (name) counts[name] = (counts[name] || 0) + 1;
  }
  return counts;
}

// ---------------------------------------------------------------- distances
export function haversineKm(a, b) {
  const R = 6371, d = Math.PI / 180;
  const dLat = (b.lat - a.lat) * d, dLon = (b.lon - a.lon) * d;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * d) * Math.cos(b.lat * d) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Run times from the last-train rows: each "last train to X" in a direction is ONE train,
// so the difference between its departure times at consecutive stations is a real
// scheduled run time (whole minutes). Returns per-link medians, or null if no evidence.
export function runTimesFromLastTrains(order, timing, dir) {
  const n = order.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = order[i], b = order[(i + 1) % n];
    const ra = timing[a]?.rows.filter((r) => r.dir === dir && r.last) || [];
    const rb = timing[b]?.rows.filter((r) => r.dir === dir && r.last) || [];
    const diffs = [];
    for (const x of ra) {
      if (/Loop$/.test(x.dest)) continue;
      const y = rb.find((r) => r.dest === x.dest);
      if (!y) continue;
      const d = toMin(y.last) - toMin(x.last);
      if (d >= 1 && d <= 6) diffs.push(d);
    }
    diffs.sort((p, q) => p - q);
    out.push(diffs.length ? diffs[Math.floor((diffs.length - 1) / 2)] : null);
  }
  return out;
}
