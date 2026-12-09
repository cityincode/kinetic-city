// data.js - TfL responses -> the dataset in data/circle.json. Pure functions, no I/O.
//
// The Circle line since December 2009 is a "tea cup": trains run Hammersmith -> Edgware Road,
// once round the loop, and back into Edgware Road (outbound), or the reverse (inbound).
// We describe it as one path of 37 nodes (Edgware Road appears twice, at node 9 where the
// loop starts and at node 36 where it ends without closing), indexed in the outbound order.
// Every train run is a list of [node, arrival, departure] in minutes after 00:00 of the
// service day (00:30 after midnight = 24 * 60 + 30).

// TfL annual station counts (AC2023) label each station by its MASC code; this table ties
// each Circle line NaPTAN id to that code. Two Paddington nodes share one count (TfL counts
// the whole Paddington LU complex as one station), and Monument is counted with Bank.
export const STATION_COUNTS = {
  year: 2023,
  file: 'AC2023_AnnualisedEntryExit.xlsx',
  masc: {
    '940GZZLUHSC': 'HMSu', '940GZZLUGHK': 'GHRu', '940GZZLUSBM': 'SBMu', '940GZZLUWLA': 'WDLu',
    '940GZZLULRD': 'LATu', '940GZZLULAD': 'LGRu', '940GZZLUWSP': 'WBPu', '940GZZLURYO': 'ROYu',
    '940GZZLUPAH': 'PADu', '940GZZLUERC': 'ERDu', '940GZZLUBST': 'BSTu', '940GZZLUGPS': 'GPSu',
    '940GZZLUESQ': 'ESQu', '940GZZLUKSX': 'KXXu', '940GZZLUFCN': 'FARu', '940GZZLUBBN': 'BARu',
    '940GZZLUMGT': 'MGTu', '940GZZLULVT': 'LSTu', '940GZZLUALD': 'ALDu', '940GZZLUTWH': 'THLu',
    '940GZZLUMMT': 'BNKu', '940GZZLUCST': 'CSTu', '940GZZLUMSH': 'MANu', '940GZZLUBKF': 'BLFu',
    '940GZZLUTMP': 'TEMu', '940GZZLUEMB': 'EMBu', '940GZZLUWSM': 'WMSu', '940GZZLUSJP': 'SJPu',
    '940GZZLUVIC': 'VICu', '940GZZLUSSQ': 'SSQu', '940GZZLUSKS': 'SKNu', '940GZZLUGTR': 'GRDu',
    '940GZZLUHSK': 'HSTu', '940GZZLUNHG': 'NHGu', '940GZZLUBWT': 'BAYu', '940GZZLUPAC': 'PADu',
  },
};

export const SCHEDULE = 'Monday - Friday';

export function shortName(name) {
  return name
    .replace(/ Underground Station$/, '')
    .replace(/\(H&C Line\)-Underground/, '(H&C)')
    .replace(/ \(H&C Line\)/, '')
    .replace(/ \(Circle Line\)/, '')
    .replace(/ St\. Pancras/, ' St Pancras')
    .replace(/St\. James's/, "St James's")
    .trim();
}

// minutes after 00:00 of the service day; TfL writes after-midnight times as 24:xx, but accept 0:xx too
export const toMin = (h, m) => {
  let H = +h;
  if (H < 3) H += 24;
  return H * 60 + +m;
};
export const fmt = (t) => {
  const m = Math.round(t);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

// The 37-node tea-cup path in outbound order, from the outbound route sequence.
export function teaCupPath(seqOut) {
  const seqs = seqOut.stopPointSequences.slice().sort((a, b) => a.prevBranchIds.length - b.prevBranchIds.length);
  const out = [];
  for (const s of seqs) for (const p of s.stopPoint) if (out.at(-1) !== p.id) out.push(p.id);
  return out;
}

// Map a board's interval list onto path nodes, starting after node k. Returns [[node, minutes], ...].
export function mapIntervals(pathIds, k, intervals) {
  const res = [];
  let m = k;
  for (const iv of intervals) {
    let found = -1;
    for (let q = m + 1; q < pathIds.length; q++) if (pathIds[q] === iv.stopId) { found = q; break; }
    if (found < 0) break;
    res.push([found, +iv.timeToArrival]);
    m = found;
  }
  return res;
}

// Board journeys departing node k of a directional path: [{ t, ivs }] sorted by time.
export function boardJourneys(board, pathIds, k) {
  if (!board?.timetable?.routes) return [];
  const out = [];
  for (const route of board.timetable.routes) {
    const sched = route.schedules.find((s) => s.name === SCHEDULE);
    if (!sched) continue;
    const byId = new Map(route.stationIntervals.map((si) => [String(si.id), si.intervals]));
    for (const j of sched.knownJourneys) {
      const ivs = byId.get(String(j.intervalId));
      if (!ivs?.length) continue;
      // the journey must leave towards the next node on this path (separates the two Edgware Road visits)
      if (ivs[0].stopId !== pathIds[k + 1]) continue;
      const mapped = mapIntervals(pathIds, k, ivs);
      if (!mapped.length) continue;
      out.push({ t: toMin(j.hour, j.minute), ivs: mapped });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// Rebuild individual train runs from the per-station boards of one direction.
// Walk the path in travel order; at each node every board departure either continues a run
// already predicted to be there (within -2..+4 min, nearest first) or starts a new run.
// A matched departure re-anchors the run's downstream predictions on that board.
export function reconstruct(pathIds, boardsAt) {
  const runs = [];
  let boardsTotal = 0, matched = 0;
  for (let k = 0; k < pathIds.length - 1; k++) {
    const js = boardsAt(k);
    boardsTotal += js.length;
    const used = new Set();
    for (const j of js) {
      let best = null, bd = Infinity;
      for (const r of runs) {
        if (used.has(r) || r.end < k || r.start > k || r.dep[k] != null) continue;
        const p = r.pred[k];
        if (p == null) continue;
        const d = j.t - p;
        if (d < -2 || d > 4) continue;
        if (Math.abs(d) < bd) { bd = Math.abs(d); best = r; }
      }
      let r = best;
      if (r) matched++;
      else {
        r = { start: k, end: k, pred: {}, dep: {} };
        runs.push(r);
      }
      used.add(r);
      r.dep[k] = j.t;
      for (const [m, tta] of j.ivs) r.pred[m] = j.t + tta;
      r.end = j.ivs.at(-1)[0];
    }
  }
  const out = runs.map((r) => {
    const stops = [];
    let prev = -Infinity;
    for (let k = r.start; k <= r.end; k++) {
      let arr = k === r.start ? r.dep[k] : r.pred[k];
      if (arr == null) continue;
      arr = Math.max(arr, prev); // a re-anchored prediction never runs backwards
      const dep = Math.max(arr, k === r.end ? arr : r.dep[k] ?? arr);
      stops.push([k, arr, dep]);
      prev = dep;
    }
    return stops;
  }).filter((s) => s.length >= 2);
  return { runs: out, boardsTotal, matched };
}

function median(a) {
  const s = a.slice().sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : null;
}

export function parseCounts(rows) {
  const head = rows.findIndex((r) => r[0] === 'Mode' && r[3] === 'Station');
  const year = /--(\d{4})/.exec(String(rows[0]?.[1] ?? ''))?.[1];
  const byMasc = new Map();
  for (const r of rows.slice(head + 1)) {
    if (r[0] !== 'LU' || typeof r[18] !== 'number') continue;
    byMasc.set(r[2], { name: r[3], entex: r[18], weekday: (r[7] ?? 0) + (r[12] ?? 0) });
  }
  return { year: year ? +year : null, byMasc };
}

export function parseBoarders(rows) {
  if (!rows) return null;
  const h = rows.findIndex((r) => r[0] === 'Mode' && r[2] === 'Line Name');
  if (h < 0) return null;
  const years = rows[h].slice(3);
  const row = rows.find((r) => r[1] === 'HAM');
  if (!row) return null;
  const last = years.length - 1;
  return { line: row[2], year: years[last], boarders: Math.round(row[3 + last]) };
}

export function buildDataset({ stopPoints, seqOut, seqIn, timetables, counts, boarders, retrieved }) {
  const pathIds = teaCupPath(seqOut);
  const inPath = teaCupPath(seqIn);
  const reversed = pathIds.slice().reverse();
  if (inPath.join() !== reversed.join()) throw new Error('inbound route sequence is not the outbound path reversed');
  const N = pathIds.length;

  // stations (unique), in first-visit order along the path
  const spIndex = new Map(stopPoints.map((s) => [s.id, s]));
  const seqStops = new Map();
  for (const s of seqOut.stopPointSequences) for (const p of s.stopPoint) seqStops.set(p.id, p);
  const uniq = [...new Set(pathIds)];
  const cnt = parseCounts(counts);
  const stations = uniq.map((id) => {
    const sp = spIndex.get(id) || seqStops.get(id);
    const masc = STATION_COUNTS.masc[id];
    const c = cnt.byMasc.get(masc);
    return {
      id, name: shortName(sp.commonName || sp.name), lat: +sp.lat.toFixed(6), lon: +sp.lon.toFixed(6),
      masc, countName: c?.name ?? null, entex: c?.entex ?? 0, weekdayEntex: c?.weekday ?? 0,
    };
  });
  const stIdx = new Map(uniq.map((id, i) => [id, i]));
  const nodes = pathIds.map((id) => stIdx.get(id));

  // outbound runs use path indices directly; inbound runs use the reversed path, then flip
  const outR = reconstruct(pathIds, (k) => boardJourneys(timetables[`${pathIds[k]}:outbound`], pathIds, k));
  const inR = reconstruct(reversed, (k) => boardJourneys(timetables[`${reversed[k]}:inbound`], reversed, k));
  const runs = [
    ...outR.runs.map((stops) => ({ dir: 'out', stops })),
    ...inR.runs.map((stops) => ({ dir: 'in', stops: stops.map(([k, a, d]) => [N - 1 - k, a, d]) })),
  ].sort((a, b) => a.stops[0][2] - b.stops[0][2] || (a.dir < b.dir ? -1 : 1));

  // link run times between consecutive path nodes (median over both directions)
  const link = [];
  for (let k = 0; k < N - 1; k++) {
    const v = [];
    for (const r of runs) {
      const s = r.stops;
      for (let q = 0; q < s.length - 1; q++) {
        const [a, , da] = s[q], [b, ab] = s[q + 1];
        if (r.dir === 'out' && a === k && b === k + 1) v.push(ab - da);
        if (r.dir === 'in' && a === k + 1 && b === k) v.push(ab - da);
      }
    }
    link.push(Math.max(0.5, median(v) ?? 2));
  }

  // trains on the line every 5 minutes
  const first = Math.min(...runs.map((r) => r.stops[0][2]));
  const last = Math.max(...runs.map((r) => r.stops.at(-1)[1]));
  const profile = [];
  for (let t = Math.floor(first / 5) * 5; t <= last; t += 5) {
    profile.push([t, runs.filter((r) => r.stops[0][2] <= t && r.stops.at(-1)[1] >= t).length]);
  }
  const peak = profile.reduce((a, b) => (b[1] > a[1] ? b : a));
  const departures = runs.reduce((a, r) => a + r.stops.length - 1, 0);
  const full = runs.filter((r) => r.stops.length === N).length;
  const firstRun = runs.find((r) => r.stops[0][2] === first);

  return {
    meta: {
      title: 'KINETIC CITY: London',
      line: 'Circle line',
      schedule: SCHEDULE,
      retrieved,
      attribution: 'Powered by TfL Open Data',
      sources: {
        timetable: 'api.tfl.gov.uk Line/circle/Timetable/{stopId}?direction=outbound|inbound, schedule "Monday - Friday"',
        route: 'api.tfl.gov.uk Line/circle/Route/Sequence/outbound|inbound, Line/circle/StopPoints',
        ridership: `crowding.data.tfl.gov.uk Annual Station Counts ${cnt.year} (${STATION_COUNTS.file}), annualised entries + exits, all LU lines at the station`,
        boarders: 'crowding.data.tfl.gov.uk NUMBAT NBT16-25_AnnualisedBoarders_Outputs.xlsx',
      },
      countsYear: cnt.year,
      lineBoarders: parseBoarders(boarders),
    },
    stations,
    path: nodes,
    link,
    runs,
    profile,
    summary: {
      first: fmt(first), last: fmt(last), firstMin: first, lastMin: last,
      firstFrom: stations[nodes[firstRun.stops[0][0]]].name,
      runs: runs.length, fullTeaCups: full, departures,
      byDir: { outbound: outR.runs.length, inbound: inR.runs.length },
      boardsTotal: outR.boardsTotal + inR.boardsTotal, boardsMatched: outR.matched + inR.matched,
      peak: { time: fmt(peak[0]), min: peak[0], trains: peak[1] },
    },
  };
}
