// data.js - Seoul Metro Line 2 as plain data: the station table, CSV parsers, run building,
// ridership aggregation and the dataset. Pure functions, no I/O: fetch-data.mjs feeds them.
//
// Sources (all keyless downloads):
//   timetable  data.go.kr 15098251, Seoul Metro "서울 도시철도 열차운행시각표": one row per train
//              per station, arrival and departure to the second, weekday / Saturday / holiday.
//   ridership  data.go.kr 15048032, Seoul Metro "역별 일별 시간대별 승하차인원": gate counts per
//              station, per day, per hour, boardings (승차) and alightings (하차) separately.
//   stations   Wikidata (CC0): Korean and English labels and coordinates of the items below.
//
// Station order is Seoul Metro's own numbering, 201 City Hall to 243 Chungjeongno; it is fixed
// here and not taken from Wikidata. Index i in every array is station 201 + i.

export const LINE_QID = 'Q17501'; // Seoul Subway Line 2

// [code, Korean name as in the Seoul Metro files, Wikidata item]
export const STATIONS = [
  ['201', '시청', 'Q246660'], ['202', '을지로입구', 'Q487872'], ['203', '을지로3가', 'Q79981'],
  ['204', '을지로4가', 'Q490758'], ['205', '동대문역사문화공원', 'Q129579'], ['206', '신당', 'Q498114'],
  ['207', '상왕십리', 'Q488255'], ['208', '왕십리', 'Q17184'], ['209', '한양대', 'Q488249'],
  ['210', '뚝섬', 'Q488263'], ['211', '성수', 'Q488271'], ['212', '건대입구', 'Q68859'],
  ['213', '구의', 'Q488778'], ['214', '강변', 'Q488101'], ['215', '잠실나루', 'Q490666'],
  ['216', '잠실', 'Q75330'], ['217', '잠실새내', 'Q488126'], ['218', '종합운동장', 'Q491563'],
  ['219', '삼성', 'Q488348'], ['220', '선릉', 'Q20204'], ['221', '역삼', 'Q488791'],
  ['222', '강남', 'Q17469'], ['223', '교대', 'Q49099'], ['224', '서초', 'Q488083'],
  ['225', '방배', 'Q488239'], ['226', '사당', 'Q49098'], ['227', '낙성대', 'Q50010'],
  ['228', '서울대입구', 'Q487598'], ['229', '봉천', 'Q488265'], ['230', '신림', 'Q487848'],
  ['231', '신대방', 'Q487835'], ['232', '구로디지털단지', 'Q488236'], ['233', '대림', 'Q69008'],
  ['234', '신도림', 'Q43298'], ['235', '문래', 'Q487853'], ['236', '영등포구청', 'Q490667'],
  ['237', '당산', 'Q59997'], ['238', '합정', 'Q498168'], ['239', '홍대입구', 'Q54267'],
  ['240', '신촌', 'Q495627'], ['241', '이대', 'Q488243'], ['242', '아현', 'Q490677'],
  ['243', '충정로', 'Q498145'],
].map(([code, ko, qid]) => ({ code, ko, qid }));

// The two branches, noted and drawn as stubs. Station codes as Seoul Metro's files use them
// (the "external" codes 211-1 ... are 244, 245, 250, 246 and 234-1 ... are 247, 248, 249, 200).
export const BRANCHES = [
  {
    id: 'seongsu', en: 'SEONGSU BRANCH', ko: '성수지선', junction: '211',
    stations: [['244', '용답', 'Q488108', '211-1'], ['245', '신답', 'Q488809', '211-2'], ['250', '용두', 'Q488801', '211-3'], ['246', '신설동', 'Q490460', '211-4']],
  },
  {
    id: 'sinjeong', en: 'SINJEONG BRANCH', ko: '신정지선', junction: '234',
    stations: [['247', '도림천', 'Q488782', '234-1'], ['248', '양천구청', 'Q488276', '234-2'], ['249', '신정네거리', 'Q488259', '234-3'], ['200', '까치산', 'Q490909', '234-4']],
  },
].map((b) => ({ ...b, stations: b.stations.map(([code, ko, qid, num]) => ({ code, ko, qid, num })) }));

// The two Han river crossings, as links between station indices (official order)
//   Gangbyeon 214 -> Jamsillaru 215 (Jamsil Railway Bridge, 잠실철교)
//   Dangsan 237 -> Hapjeong 238   (Dangsan Railway Bridge, 당산철교)
export const CROSSINGS = [[13, 14], [36, 37]];

// ------------------------------------------------------------------ CSV
// RFC-4180-ish: quoted fields may contain commas; Seoul Metro's files quote some fields only.
export function parseCSV(text) {
  const rows = [];
  let row = [], field = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
      else field += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Seoul Metro's downloads are CP949 (EUC-KR); a UTF-8 BOM or valid UTF-8 is also accepted.
export function decodeKR(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8[0] === 0xef && u8[1] === 0xbb && u8[2] === 0xbf) return new TextDecoder('utf-8').decode(u8.subarray(3));
  try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); } catch { return new TextDecoder('euc-kr').decode(u8); }
}

// "05:39:30" -> minutes after 00:00 of the service day (hours >= 24 are kept, and 00..02 are
// moved past midnight in case a file writes them that way).
export function toMin(s) {
  const m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(s).trim());
  if (!m) return null;
  let h = +m[1];
  if (h < 3) h += 24;
  return h * 60 + +m[2] + (m[3] ? +m[3] / 60 : 0);
}
export const fmt = (min) => {
  const m = Math.floor(min + 1e-6);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// ------------------------------------------------------------------ timetable
// Rows of one line and one day type -> trips. Each train code is one trip (a full lap, a part
// lap, or a branch shuttle). Columns: 고유번호, 호선, 역사코드, 역사명, 주중주말, 방향, 급행여부,
// 열차코드, 열차도착시간, 열차출발시간, 출발역, 도착역.
export function timetableRows(rows, { line = '2', day = 'DAY' } = {}) {
  const head = rows[0];
  const col = (name) => head.findIndex((h) => h.replace(/^﻿/, '').trim() === name);
  const I = {
    line: col('호선'), code: col('역사코드'), name: col('역사명'), day: col('주중주말'), dir: col('방향'),
    train: col('열차코드'), arr: col('열차도착시간'), dep: col('열차출발시간'), from: col('출발역'), to: col('도착역'),
  };
  if (Object.values(I).some((v) => v < 0)) throw new Error('timetable: unexpected header ' + head.join(','));
  const out = [];
  for (let r = 1; r < rows.length; r++) {
    const c = rows[r];
    if (c[I.line] !== line || c[I.day] !== day) continue;
    out.push({ code: c[I.code].replace(/^0+(?=\d{3})/, ''), name: c[I.name], dir: c[I.dir], train: c[I.train], arr: toMin(c[I.arr]), dep: toMin(c[I.dep]), from: c[I.from], to: c[I.to] });
  }
  return out;
}

// Trips from timetable rows. Loop trips -> { no, dir: 'out'|'in', stops: [[i, arr, dep], ...] };
// branch trips -> { no, branch, dir, stops: [[k, arr, dep]] } with k = 0 at the junction.
// A missing arrival (first stop) or departure (last stop) takes the other value.
export function buildTrips(trows) {
  const loopIdx = new Map(STATIONS.map((s, i) => [s.code, i]));
  const brIdx = new Map();
  BRANCHES.forEach((b, bi) => {
    brIdx.set(`${bi}:${b.junction}`, 0);
    b.stations.forEach((s, k) => brIdx.set(`${bi}:${s.code}`, k + 1));
  });
  const brOf = new Map();
  BRANCHES.forEach((b, bi) => b.stations.forEach((s) => brOf.set(s.code, bi)));
  const groups = new Map();
  for (const r of trows) {
    const key = r.dir + ':' + r.train;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const loop = [], branch = [];
  for (const [, g] of groups) {
    const t = (r) => r.dep ?? r.arr;
    g.sort((a, b) => t(a) - t(b));
    const bi = g.map((r) => brOf.get(r.code)).find((v) => v !== undefined);
    const dir = g[0].dir === 'OUT' ? 'out' : g[0].dir === 'IN' ? 'in' : g[0].dir.toLowerCase(); // up/down on branches
    const stop = (r, k) => [k, r.arr ?? r.dep, r.dep ?? r.arr];
    if (bi !== undefined) {
      branch.push({ no: g[0].train, branch: bi, dir, stops: g.map((r) => stop(r, brIdx.get(`${bi}:${r.code}`))) });
    } else {
      if (g.some((r) => !loopIdx.has(r.code))) continue;
      loop.push({ no: g[0].train, dir, stops: g.map((r) => stop(r, loopIdx.get(r.code))) });
    }
  }
  const first = (a) => a.stops[0][2];
  loop.sort((a, b) => first(a) - first(b) || a.no.localeCompare(b.no));
  branch.sort((a, b) => first(a) - first(b) || a.no.localeCompare(b.no));
  return { loop, branch };
}

// Direction by station order: 'out' (외선, clockwise on the map) runs 201 -> 202 -> ... -> 243 -> 201.
export function runDirection(stops, n = STATIONS.length) {
  const a = stops[0][0], b = stops[1][0];
  return (b - a + n) % n === 1 ? 'out' : 'in';
}

// Train sets are not in the file: a lap that ends at a station (no departure) is chained to the
// next lap that starts there in the same direction within `maxGap` minutes (a lap ending at
// Seongsu 08:28:30 and one leaving Seongsu 08:29:00 are the same train). This is an inference,
// labelled as such; it only chooses which trains are drawn in magenta.
export function chainSets(runs, maxGap = 2.5) {
  const ends = runs.map((r, i) => ({ i, st: r.stops[r.stops.length - 1][0], t: r.stops[r.stops.length - 1][1], dir: r.dir }));
  const starts = runs.map((r, i) => ({ i, st: r.stops[0][0], t: r.stops[0][2], dir: r.dir }));
  starts.sort((a, b) => a.t - b.t);
  const next = new Array(runs.length).fill(-1), hasPrev = new Array(runs.length).fill(false);
  ends.sort((a, b) => a.t - b.t);
  for (const e of ends) {
    const s = starts.find((s) => !hasPrev[s.i] && s.i !== e.i && s.st === e.st && s.dir === e.dir && s.t >= e.t - 1e-6 && s.t - e.t <= maxGap);
    if (s) { next[e.i] = s.i; hasPrev[s.i] = true; }
  }
  const sets = [];
  runs.forEach((_, i) => {
    if (hasPrev[i]) return;
    const chain = [];
    for (let k = i; k >= 0; k = next[k]) chain.push(k);
    sets.push(chain);
  });
  return sets;
}

// ------------------------------------------------------------------ ridership
// Rows of the daily-hourly file -> average per selected day: boardings and alightings per
// station code, plus the 20-hour boarding profile summed over the given codes.
// Columns: 연번, 수송일자, 호선, 역번호, 역명, 승하차구분, 06시이전, 06-07시간대, ..., 24시이후.
export function ridershipRows(rows, { line = '2호선', keepDate = () => true } = {}) {
  const head = rows[0].map((h) => h.replace(/^﻿/, '').trim());
  const I = { date: head.indexOf('수송일자'), line: head.indexOf('호선'), code: head.indexOf('역번호'), name: head.indexOf('역명'), kind: head.indexOf('승하차구분') };
  if (Object.values(I).some((v) => v < 0)) throw new Error('ridership: unexpected header ' + head.join(','));
  const h0 = I.kind + 1;
  const hours = head.slice(h0);
  const per = new Map(); // code -> { name, on, off, onHours[] }
  const days = new Set();
  for (let r = 1; r < rows.length; r++) {
    const c = rows[r];
    if (c[I.line] !== line || !keepDate(c[I.date])) continue;
    days.add(c[I.date]);
    const code = String(c[I.code]).trim();
    if (!per.has(code)) per.set(code, { name: c[I.name], on: 0, off: 0, onHours: new Array(hours.length).fill(0) });
    const p = per.get(code);
    const vals = c.slice(h0).map((v) => +String(v).replace(/,/g, '') || 0);
    const sum = vals.reduce((a, b) => a + b, 0);
    if (c[I.kind] === '승차') { p.on += sum; vals.forEach((v, k) => (p.onHours[k] += v)); }
    else if (c[I.kind] === '하차') p.off += sum;
  }
  const nd = days.size || 1;
  const stations = {};
  for (const [code, p] of per) stations[code] = { name: p.name, on: Math.round(p.on / nd), off: Math.round(p.off / nd), onHours: p.onHours.map((v) => Math.round(v / nd)) };
  return { days: nd, hours, stations };
}

// Korean public holidays in 2025 (weekdays only matter), from the government calendar.
export const HOLIDAYS_2025 = [
  '2025-01-01', '2025-01-27', '2025-01-28', '2025-01-29', '2025-01-30', '2025-03-03', '2025-05-05',
  '2025-05-06', '2025-06-03', '2025-06-06', '2025-08-15', '2025-10-03', '2025-10-06', '2025-10-07',
  '2025-10-08', '2025-10-09', '2025-12-25',
];
export const isWeekday = (date, holidays = HOLIDAYS_2025) => {
  const d = new Date(date + 'T12:00:00Z').getUTCDay();
  return d >= 1 && d <= 5 && !holidays.includes(date);
};

// ------------------------------------------------------------------ dataset
// wikidata: rows { qid, ko, en, lat, lon }; ridership: output of ridershipRows; trips: buildTrips.
export function buildDataset({ wikidata, ridership, trips, sources }) {
  const wd = new Map(wikidata.map((r) => [r.qid, r]));
  const station = (s) => {
    const w = wd.get(s.qid);
    if (!w) throw new Error('no Wikidata row for ' + s.qid);
    const rd = ridership.stations[s.code] || ridership.stations[String(+s.code)];
    return {
      code: s.code, ko: s.ko, en: cleanEn(w.en), qid: s.qid, lat: w.lat, lon: w.lon,
      riders: rd ? rd.on : null, alight: rd ? rd.off : null,
    };
  };
  const stations = STATIONS.map(station);
  const branches = BRANCHES.map((b) => ({
    id: b.id, en: b.en, ko: b.ko, junction: STATIONS.findIndex((s) => s.code === b.junction),
    stations: b.stations.map((s) => ({ ...station(s), num: s.num })),
  }));
  const runs = trips.loop.map((r) => ({ no: r.no, dir: r.dir, stops: r.stops.map(([i, a, d]) => [i, round(a), round(d)]) }));
  // train sets (inferred by chaining laps), longest first; the hero is the longest chain
  const chains = chainSets(runs);
  chains.sort((a, b) => b.length - a.length || runs[a[0]].stops[0][2] - runs[b[0]].stops[0][2]);
  chains.forEach((ch, k) => ch.forEach((i) => (runs[i].set = k)));
  const branchRuns = trips.branch.map((r) => ({ no: r.no, branch: r.branch, dir: r.dir, stops: r.stops.map(([i, a, d]) => [i, round(a), round(d)]) }));
  // median run time per link (both directions), used to space stations on the spiral
  const n = stations.length;
  const linkSamples = Array.from({ length: n }, () => []); // link i: station i <-> i+1
  for (const r of runs) {
    for (let k = 1; k < r.stops.length; k++) {
      const a = r.stops[k - 1][0], b = r.stops[k][0];
      const dt = r.stops[k][1] - r.stops[k - 1][2];
      if ((b - a + n) % n === 1) linkSamples[a].push(dt);
      else if ((a - b + n) % n === 1) linkSamples[b].push(dt);
    }
  }
  const link = linkSamples.map((v) => (v.length ? median(v) : 2));
  const firstMin = Math.min(...runs.map((r) => r.stops[0][2]), ...branchRuns.map((r) => r.stops[0][2]));
  const lastMin = Math.max(...runs.map((r) => r.stops[r.stops.length - 1][1]), ...branchRuns.map((r) => r.stops[r.stops.length - 1][1]));
  // trains on the loop every 5 minutes
  const profile = [];
  for (let t = Math.floor(firstMin / 5) * 5; t <= lastMin; t += 5) {
    profile.push([t, runs.filter((r) => r.stops[0][2] <= t && r.stops[r.stops.length - 1][1] >= t).length]);
  }
  const pk = profile.reduce((a, b) => (b[1] > a[1] ? b : a));
  // the line's weekday boardings by hour (sum over the 43 loop stations)
  const hourly = ridership.hours.map((label, k) => [label, stations.reduce((a, s) => a + (ridership.stations[s.code]?.onHours[k] || 0), 0)]);
  return {
    line: 'Seoul Metro Line 2 (2호선)',
    sources,
    stations, branches, crossings: CROSSINGS,
    link, runs, branchRuns, profile, hourly,
    summary: {
      stations: n, runs: runs.length, branchRuns: branchRuns.length, sets: chains.length, heroLaps: chains[0].length,
      firstMin, lastMin, first: fmt(firstMin), last: fmt(lastMin),
      peak: { trains: pk[1], time: fmt(pk[0]), min: pk[0] },
      ridershipDays: ridership.days,
      lapMinutes: round(link.reduce((a, b) => a + b, 0)),
    },
  };
}

const round = (v) => Math.round(v * 1000) / 1000;
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
// "Hapjeong Station" -> "Hapjeong"
export const cleanEn = (s) => String(s || '').replace(/\s+Station$/i, '').trim();
