// data.js - pure transforms from raw sources to the dataset the scene draws.
// No I/O: used by scripts/fetch-data.mjs and by the tests.

import { modelRuns } from './schedule.js';

// The 30 stations in JR East numbering order (JY01 Tokyo ... JY30 Yurakucho).
// qid = Wikidata item, tt = JR East station id (timetables.jreast.co.jp list page, and the same
// StationCD the ridership table links to). Romanised names are plain ASCII on purpose (the
// house font is Latin-only; macrons dropped).
export const STATIONS = [
  { code: 'JY01', ja: '東京', en: 'TOKYO', qid: 'Q124211552', tt: '1039' },
  { code: 'JY02', ja: '神田', en: 'KANDA', qid: 'Q124504885', tt: '0538' },
  { code: 'JY03', ja: '秋葉原', en: 'AKIHABARA', qid: 'Q124504879', tt: '0041' },
  { code: 'JY04', ja: '御徒町', en: 'OKACHIMACHI', qid: 'Q801296', tt: '0355' },
  { code: 'JY05', ja: '上野', en: 'UENO', qid: 'Q124340272', tt: '0204' },
  { code: 'JY06', ja: '鶯谷', en: 'UGUISUDANI', qid: 'Q801546', tt: '0209' },
  { code: 'JY07', ja: '日暮里', en: 'NIPPORI', qid: 'Q124799406', tt: '1184' },
  { code: 'JY08', ja: '西日暮里', en: 'NISHI-NIPPORI', qid: 'Q124806799', tt: '1167' },
  { code: 'JY09', ja: '田端', en: 'TABATA', qid: 'Q801503', tt: '0972' },
  { code: 'JY10', ja: '駒込', en: 'KOMAGOME', qid: 'Q801032', tt: '0712' },
  { code: 'JY11', ja: '巣鴨', en: 'SUGAMO', qid: 'Q126097290', tt: '0896' },
  { code: 'JY12', ja: '大塚', en: 'OTSUKA', qid: 'Q801696', tt: '0330' },
  { code: 'JY13', ja: '池袋', en: 'IKEBUKURO', qid: 'Q124260233', tt: '0108' },
  { code: 'JY14', ja: '目白', en: 'MEJIRO', qid: 'Q375154', tt: '1553' },
  { code: 'JY15', ja: '高田馬場', en: 'TAKADANOBABA', qid: 'Q126285522', tt: '0938' },
  { code: 'JY16', ja: '新大久保', en: 'SHIN-OKUBO', qid: 'Q589599', tt: '0857' },
  { code: 'JY17', ja: '新宿', en: 'SHINJUKU', qid: 'Q124265682', tt: '0866' },
  { code: 'JY18', ja: '代々木', en: 'YOYOGI', qid: 'Q590162', tt: '1654' },
  { code: 'JY19', ja: '原宿', en: 'HARAJUKU', qid: 'Q800894', tt: '1256' },
  { code: 'JY20', ja: '渋谷', en: 'SHIBUYA', qid: 'Q124291063', tt: '0808' },
  { code: 'JY21', ja: '恵比寿', en: 'EBISU', qid: 'Q124643078', tt: '0290' },
  { code: 'JY22', ja: '目黒', en: 'MEGURO', qid: 'Q124645700', tt: '1552' },
  { code: 'JY23', ja: '五反田', en: 'GOTANDA', qid: 'Q126416742', tt: '0695' },
  { code: 'JY24', ja: '大崎', en: 'OSAKI', qid: 'Q801695', tt: '0319' },
  { code: 'JY25', ja: '品川', en: 'SHINAGAWA', qid: 'Q124653770', tt: '0788' },
  { code: 'JY26', ja: '高輪ゲートウェイ', en: 'TAKANAWA GATEWAY', qid: 'Q38278207', tt: '1750' },
  { code: 'JY27', ja: '田町', en: 'TAMACHI', qid: 'Q801510', tt: '0976' },
  { code: 'JY28', ja: '浜松町', en: 'HAMAMATSUCHO', qid: 'Q800873', tt: '1248' },
  { code: 'JY29', ja: '新橋', en: 'SHIMBASHI', qid: 'Q124605626', tt: '0877' },
  { code: 'JY30', ja: '有楽町', en: 'YURAKUCHO', qid: 'Q124605617', tt: '1617' },
];
export const N = STATIONS.length;
const BY_TT = new Map(STATIONS.map((s, i) => [s.tt, i]));

// ------------------------------------------------------------------ small HTML helpers
const strip = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&emsp;|&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
const num = (s) => +String(s).replace(/[^\d.]/g, '');
const cells = (tr) => [...tr.matchAll(/<t([hd])([^>]*)>([\s\S]*?)<\/t\1>/g)].map((m) => ({ tag: 't' + m[1], attr: m[2], html: m[3], text: strip(m[3]) }));

// "HH:MM" -> minutes after 00:00 of the service day. The service day runs ~04:00 to ~01:30,
// so hours 0..2 belong to the night after (24..26).
export function toMin(hhmm) {
  const m = /(\d{1,2}):(\d{2})/.exec(hhmm);
  if (!m) return null;
  let h = +m[1];
  if (h < 3) h += 24;
  return h * 60 + +m[2];
}
export const fmt = (min) => {
  const m = Math.round(min);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// ------------------------------------------------------------------ ridership table
// JR East 各駅の乗車人員: best-100 page rows are [rank, station, non-commuter, commuter, total, yoy],
// 101+ pages rows are [station, non-commuter, commuter, total].
export function parseRidershipTable(html) {
  const year = +(/(\d{4})年度/.exec(html)?.[1] ?? NaN) || null;
  const rows = [];
  for (const m of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const c = cells(m[1]).filter((x) => x.tag === 'td').map((x) => x.text);
    if (c.length === 6 && /^\d+$/.test(c[0])) rows.push({ rank: +c[0], station: c[1], nonCommuter: num(c[2]), commuter: num(c[3]), total: num(c[4]), yoy: num(c[5]) });
    else if (c.length === 4 && /^[\d,]+$/.test(c[3])) rows.push({ rank: null, station: c[0], nonCommuter: num(c[1]), commuter: num(c[2]), total: num(c[3]), yoy: null });
  }
  return { year, rows };
}

// ------------------------------------------------------------------ timetables.jreast.co.jp
// Station list page: one row per line + direction, with weekday / holiday board links.
export function parseListPage(html) {
  const out = [];
  for (const m of html.matchAll(/<tr>([\s\S]*?)<\/tr>/g)) {
    const c = cells(m[1]);
    if (c.length < 3 || c[0].tag !== 'th') continue;
    const wk = c.find((x) => /weekday/.test(x.attr) && !/デジタル/.test(x.html));
    const href = wk && /href="([^"]+)"/.exec(wk.html)?.[1];
    out.push({ line: c[0].text, dir: c[1].text, weekday: href && !/timetable-v/.test(href) ? href : null });
  }
  return out;
}

// Station departure board: hour rows, one div per departure with minute, train link and
// destination mark (無印 = continuing round the loop, 大 = terminates Osaki, 池 = Ikebukuro).
export function parseStationBoard(html) {
  const departures = [];
  for (const m of html.matchAll(/<tr id="time_(\d+)">([\s\S]*?)<\/tr>/g)) {
    const h = +m[1];
    for (const d of m[2].matchAll(/<div class="timetable_time"[^>]*data-dest="([^"]*)"[^>]*>([\s\S]*?)<\/div>/g)) {
      const min = /<span class="minute">(\d+)<\/span>/.exec(d[2]);
      if (!min) continue;
      const href = /href="([^"]+)"/.exec(d[2])?.[1] ?? null;
      departures.push({ t: toMin(`${h}:${min[1]}`), dest: d[1], href });
    }
  }
  return { departures };
}

// Train page: a table whose columns are consecutive runs (laps) of one train set.
// Returns weekday runs: { no, days, stops: [[stationIndex, arr|null, dep|null]] }.
export function parseTrainPage(html) {
  const tbl = /<table id="tbl_train"[\s\S]*?<\/table>/.exec(html)?.[0];
  if (!tbl) return [];
  const rows = [...tbl.matchAll(/<tr class="(train|label|time)">([\s\S]*?)<\/tr>/g)];
  let nos = [], days = [];
  for (const r of rows) {
    if (r[1] !== 'train') continue;
    const c = cells(r[2]);
    if (c[0].text === '列車番号') nos = c.slice(1).map((x) => x.text);
    if (c[0].text === '運転日') days = c.slice(1).map((x) => x.text);
  }
  const runs = nos.map((no, k) => ({ no, days: days[k] || '', stops: [] }));
  let prevStation = null;
  for (const r of rows) {
    if (r[1] !== 'time') continue;
    const c = cells(r[2]);
    const id = /list(\d{4})\.html/.exec(c[0].html)?.[1];
    const st = id ? BY_TT.get(id) ?? -1 : prevStation;
    prevStation = st;
    const times = c.filter((x) => x.tag === 'td' && /class="time"/.test(x.attr));
    times.forEach((td, k) => {
      if (!runs[k] || st == null || st < 0) return;
      let arr = null, dep = null;
      for (const t of td.text.matchAll(/(\d{1,2}:\d{2})\s*(着|発)/g)) (t[2] === '着' ? (arr = toMin(t[1])) : (dep = toMin(t[1])));
      if (arr == null && dep == null) return;
      const last = runs[k].stops[runs[k].stops.length - 1];
      if (last && last[0] === st) { last[1] ??= arr; last[2] = dep ?? last[2]; } else runs[k].stops.push([st, arr, dep]);
    });
  }
  // keep weekday runs: "平日運転", unlabelled (runs every day) or "1月1日は運休" (every day but 1 Jan)
  return runs.filter((r) => (/平日/.test(r.days) || !/土曜|休日運転|土休日/.test(r.days)) && r.stops.length >= 2);
}

// ------------------------------------------------------------------ the dataset
// Direction from station order: inner loop (内回り) runs JY01 -> JY02 -> ... (numbers increase),
// outer loop (外回り) runs the other way.
export function runDirection(stops) {
  const a = stops[0][0], b = stops[1][0];
  return (b - a + N) % N === 1 ? 'inner' : 'outer';
}

// Make one run monotonic in time (a run that crosses midnight before 03:00 is already handled
// by toMin; this only guards against a stray earlier time) and fill arr/dep for every stop.
export function normaliseRun(run) {
  let prev = -Infinity;
  const stops = run.stops.map(([s, a, d]) => {
    let arr = a ?? d, dep = d ?? a;
    while (arr < prev) arr += 1440;
    while (dep < arr) dep += 1440;
    prev = dep;
    return [s, arr, dep];
  });
  return { no: run.no, dir: runDirection(stops), stops };
}

// Unique runs: the same run can be linked from several train pages.
export function dedupeRuns(runs) {
  const seen = new Map();
  for (const r of runs) {
    const key = `${r.no}@${r.stops[0][2]}`;
    if (!seen.has(key)) seen.set(key, r);
  }
  return [...seen.values()].sort((a, b) => a.stops[0][2] - b.stops[0][2] || (a.no < b.no ? -1 : 1));
}

// Number of trains on the line at minute t (between first departure and last arrival of a run).
export function inService(runs, t) {
  let n = 0;
  for (const r of runs) if (t >= r.stops[0][2] && t <= r.stops[r.stops.length - 1][1]) n++;
  return n;
}

// Typical scheduled run time between station i and the next one in a direction (median of all runs).
export function linkTimes(runs, dir) {
  const acc = Array.from({ length: N }, () => []);
  for (const r of runs) {
    if (r.dir !== dir) continue;
    for (let k = 1; k < r.stops.length; k++) {
      const [s0, , d0] = r.stops[k - 1], [, a1] = r.stops[k];
      acc[s0].push(a1 - d0);
    }
  }
  return acc.map((v) => {
    if (!v.length) return null;
    v.sort((x, y) => x - y);
    return v[Math.floor(v.length / 2)];
  });
}

// tt = the scraped JR East timetable, or null for the labelled fallback model (see schedule.js).
export function buildDataset({ wd, rid, tt, retrieved }) {
  const wdBy = new Map(wd.rows.map((r) => [r.qid, r]));
  const ridBy = new Map(rid.rows.map((r) => [r.station, r]));
  const stations = STATIONS.map((s, i) => {
    const w = wdBy.get(s.qid) || {};
    const r = ridBy.get(s.ja);
    if (!r) throw new Error('no ridership for ' + s.ja);
    if (w.lat == null) throw new Error('no coordinates for ' + s.ja);
    return { i, code: s.code, ja: s.ja, en: s.en, qid: s.qid, lat: w.lat, lon: w.lon, wdCodes: w.codes, riders: r.total, nonCommuter: r.nonCommuter, commuter: r.commuter, yoy: r.yoy };
  });
  const model = !tt;
  const runs = model
    ? modelRuns({ link: { inner: new Array(N).fill(2), outer: new Array(N).fill(2) } }) // ~60 min a lap, the published round-trip time
    : dedupeRuns(tt.trains.map(normaliseRun));
  const first = Math.min(...runs.map((r) => r.stops[0][2]));
  const last = Math.max(...runs.map((r) => r.stops[r.stops.length - 1][1]));
  const profile = [];
  for (let t = Math.floor(first / 5) * 5; t <= last + 5; t += 5) profile.push([t, inService(runs, t)]);
  const peak = profile.reduce((a, b) => (b[1] > a[1] ? b : a));
  const boards = (tt?.boards || []).map((b) => ({ code: b.code, dir: b.dir, n: b.departures.length, first: b.departures[0]?.t ?? null, last: b.departures[b.departures.length - 1]?.t ?? null }));
  return {
    title: 'KINETIC CITY · TOKYO / 山手線 YAMANOTE LINE',
    model,
    sources: {
      stations: { name: 'Wikidata', url: 'https://www.wikidata.org/', licence: wd.licence, retrieved: wd.retrieved },
      ridership: { name: rid.source, url: rid.url, fiscalYear: rid.fiscalYear, note: rid.note, pages: rid.pages, licence: rid.licence, retrieved: rid.retrieved },
      timetable: model
        ? { name: 'MODEL: departures from Osaki at published-style headways, 2 min per link (src/schedule.js MODEL_HEADWAYS)', url: null, edition: null, licence: 'n/a', retrieved: retrieved ?? null }
        : { name: tt.source, url: tt.url, edition: tt.edition, licence: tt.licence, retrieved: tt.retrieved },
    },
    stations,
    link: { inner: linkTimes(runs, 'inner'), outer: linkTimes(runs, 'outer') },
    runs: runs.map((r) => ({ no: r.no, dir: r.dir, stops: r.stops })),
    boards,
    profile,
    summary: { first: fmt(first), last: fmt(last), firstMin: first, lastMin: last, runs: runs.length, peak: { time: fmt(peak[0]), trains: peak[1] } },
  };
}
