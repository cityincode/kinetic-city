#!/usr/bin/env node
/**
 * fetch-data.mjs — download real Town Planning Board s.16 planning-application records
 * for the study area (shared/place.json bbox) and write the small processed file
 * data/hk-records.json that the Remotion composition reads.
 *
 *   node scripts/fetch-data.mjs            # uses cached raw files if present
 *   node scripts/fetch-data.mjs --refresh  # re-download
 *
 * Source: Town Planning Board, HKSAR — "Planning Applications under s.12A, s.16, s.17
 * and s.17B of the Town Planning Ordinance" (DATA.GOV.HK / CSDI dataset
 * 7fc6e859-48a7-5a94-bb71-b1c08145d7fd), served by the TPB ArcGIS FeatureServer below.
 * Layer 2 = APP_PAST (decided s.16 applications), layer 3 = APP_CRT (current ones).
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const RAW = path.join(ROOT, "data", "raw");
const OUT = path.join(ROOT, "data", "hk-records.json");
const PLACE = JSON.parse(fs.readFileSync(path.resolve(ROOT, "../../shared/place.json"), "utf8"));

const SERVICE = "https://www.ozp.tpb.gov.hk/arcgis2/rest/services/DATA/APP_AMEND_CSDI/FeatureServer";
const LAYERS = [
  { id: 2, name: "APP_PAST" },
  { id: 3, name: "APP_CRT" },
];
const UA = { "User-Agent": "superstructure-portfolio/1.0" };
const REFRESH = process.argv.includes("--refresh");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- download (cached)
async function fetchLayer(layer) {
  const file = path.join(RAW, `tpb-${layer.name.toLowerCase()}.json`);
  if (!REFRESH && fs.existsSync(file)) {
    console.log(`cached  ${path.relative(ROOT, file)}`);
    return JSON.parse(fs.readFileSync(file, "utf8"));
  }
  const { west, south, east, north } = PLACE.bbox;
  const features = [];
  for (let offset = 0; ; offset += 1000) {
    const q = new URLSearchParams({
      where: "1=1",
      geometry: JSON.stringify({ xmin: west, ymin: south, xmax: east, ymax: north, spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryEnvelope",
      inSR: "4326",
      outSR: "4326",
      spatialRel: "esriSpatialRelIntersects",
      outFields: "*",
      returnGeometry: "true",
      geometryPrecision: "6",
      orderByFields: "OBJECTID",
      resultOffset: String(offset),
      resultRecordCount: "1000",
      f: "json",
    });
    const url = `${SERVICE}/${layer.id}/query?${q}`;
    console.log(`GET     layer ${layer.id} offset ${offset}`);
    const res = await fetch(url, { headers: UA });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
    const page = await res.json();
    if (page.error) throw new Error(JSON.stringify(page.error));
    features.push(...page.features);
    if (!page.exceededTransferLimit) break;
    await sleep(1000); // be polite
  }
  const raw = { source: SERVICE, layer, retrieved: new Date().toLocaleDateString("en-CA"), bbox: PLACE.bbox, features };
  fs.writeFileSync(file, JSON.stringify(raw));
  await sleep(1000);
  return raw;
}

// ---------------------------------------------------------------- cleaning helpers
const NO_ZH = /暫時只能提供英文版本/g; // "Chinese version temporarily unavailable"
const HAN = /[㐀-鿿]/;
/** Split a bilingual "English 中文" field into its English head and Chinese tail. */
function splitLang(s) {
  const t = (s || "").replace(NO_ZH, "").replace(/\s+/g, " ").trim();
  const i = t.search(HAN);
  if (i < 0) return { en: t, zh: "" };
  // Back up over any opening bracket/number that belongs to the Chinese part.
  return { en: t.slice(0, i).trim(), zh: t.slice(i).trim() };
}
/** Address: keep the street part, drop lot numbers ("IL 2304", "ILs 577 sA ..."). */
function shortAddress(en) {
  let a = en.split(/,?\s*\b(?:I\.?L\.?s?|R\.?B\.?L\.?|M\.?L\.?|Inland Lot|Rural Building Lot|Marine Lot)\s*\d/i)[0];
  a = a.replace(/,?\s*Hong Kong\.?$/i, "").replace(/\s+,/g, ",").replace(/[,;\s]+$/, "");
  return a.length > 70 ? a.slice(0, 68).replace(/[\s,]+\S*$/, "") + "…" : a;
}
/** Our own coarse classification of the free-text "applied use" (keyword rules, first match wins). */
const CATEGORIES = [
  ["MASSAGE", /massage/i],
  ["EATING", /eating|restaurant|bar\b/i],
  ["HOTEL", /hotel|guesthouse/i],
  ["UTILITY", /utility|base station|pumping|substation|refuse|transformer|telecom/i],
  ["RELAXATION", /relaxation|minor amendment|amendments? to an? approved/i],
  ["INSTITUTION", /church|school|kindergarten|hostel|institution|g\/ic|hospital|clinic|religious|government|museum|cultural/i],
  ["COMMERCIAL", /office|commercial|retail|shop/i],
  ["RESIDENTIAL", /residential|house|dwelling|flat|apartment/i],
];
const classify = (en) => (CATEGORIES.find(([, re]) => re.test(en)) || ["OTHER"])[0];
const code = (s) => (s ? s.split(" - ")[0].trim() : null);

// Local projection from shared/place.json: metres east/north of the origin.
const { lon: lon0, lat: lat0 } = PLACE.origin;
const toLocal = (lon, lat) => ({
  x: Math.round((lon - lon0) * 111320 * Math.cos((lat0 * Math.PI) / 180)),
  y: Math.round((lat - lat0) * 110540),
});
/** Area-weighted centroid of the outer rings (shoelace). Good enough for small sites. */
function centroid(rings) {
  let A = 0, cx = 0, cy = 0;
  for (const ring of rings) {
    for (let i = 0; i < ring.length - 1; i++) {
      const [x0, y0] = ring[i];
      const [x1, y1] = ring[i + 1];
      const f = x0 * y1 - x1 * y0;
      A += f; cx += (x0 + x1) * f; cy += (y0 + y1) * f;
    }
  }
  if (Math.abs(A) < 1e-14) return rings[0][0];
  return [cx / (3 * A), cy / (3 * A)];
}

// ---------------------------------------------------------------- main
fs.mkdirSync(RAW, { recursive: true });
const raws = [];
for (const layer of LAYERS) raws.push(await fetchLayer(layer));

const { west, south, east, north } = PLACE.bbox;
const records = [];
for (const raw of raws) {
  for (const f of raw.features) {
    const a = f.attributes;
    if (!f.geometry?.rings?.length) continue;
    const [lon, lat] = centroid(f.geometry.rings);
    if (lon < west || lon > east || lat < south || lat > north) continue; // centroid must be inside the study area
    const use = splitLang(a.APLY_USE);
    const addr = splitLang(a.LOCAT_ADDR);
    // Decision = latest of s.16 (Board) → s.17 (review) → s.17B (appeal).
    const s16 = code(a.S16_DECI), s17 = code(a.S17_DECI), apl = code(a.APL_DECI);
    const date = a.APL_D_DATE || a.S17_D_DATE || a.S16_D_DATE || null;
    const s16date = a.S16_D_DATE || date;
    // s.17 review can change the outcome (A/AC/AX/AM/PAC/R); D = deferred, W = withdrawn leave it.
    // s.17B appeals in this area were only DM (dismissed) or AB (abandoned): the refusal stands.
    const reviewed = Boolean(s17 && !["D", "W"].includes(s17));
    const final = (reviewed ? s17 : s16) || (raw.layer.name === "APP_CRT" ? "P" : null);
    records.push({
      id: a.CASE_NO,
      plan: a.SCHM_CODE, // outline zoning plan, e.g. H3 = Sai Ying Pun & Sheung Wan
      year: s16date ? Number(s16date.slice(0, 4)) : null,
      date: s16date,
      decision: s16, // first decision by the Board
      final, // outcome after s.17 review (appeals here never overturned a decision)
      reviewed,
      appeal: apl, // s.17B appeal outcome: DM dismissed, AB abandoned, or null
      use: use.en,
      useZh: use.zh.replace(/^[（(]/, ""),
      category: classify(use.en),
      address: shortAddress(addr.en),
      addressZh: addr.zh.length > 30 ? addr.zh.slice(0, 29) + "…" : addr.zh,
      lon: +lon.toFixed(5),
      lat: +lat.toFixed(5),
      ...toLocal(lon, lat),
      areaM2: Math.round(a.Shape__Area || 0), // NB: service aliases Shape__Area/Length are swapped; Shape__Area is the area
    });
  }
}
records.sort((p, q) => (p.date || "").localeCompare(q.date || "") || p.id.localeCompare(q.id, "en", { numeric: true }));
const dated = records.filter((r) => r.year);

const tally = (key) => dated.reduce((m, r) => ((m[r[key]] = (m[r[key]] || 0) + 1), m), {});
const years = {};
for (const r of dated) years[r.year] = (years[r.year] || 0) + 1;

const out = {
  meta: {
    title: "Planning applications (s.16, Town Planning Ordinance) — Central to The Peak",
    source: "Town Planning Board, HKSAR — Planning Applications under s.12A, s.16, s.17 and s.17B (DATA.GOV.HK / CSDI)",
    sourceUrl: "https://data.gov.hk/en-data/dataset/tpd-tpb1-planning-applications-under-12a-16-17-17b",
    serviceUrl: `${SERVICE}/{2,3}/query`,
    licence: "DATA.GOV.HK Terms and Conditions of Use (free reuse incl. commercial, with attribution); TPB digital planning data terms",
    credit: "DATA: TOWN PLANNING BOARD, HKSAR · DATA.GOV.HK / CSDI",
    retrieved: raws[0].retrieved,
    bbox: PLACE.bbox,
    origin: PLACE.origin,
    note: "Each record is one s.16 planning application whose site polygon centroid lies in the bbox. 'category' is our own keyword classification of the free-text applied use; 'decision' is the Board's first s.16 decision code (A, AC, AX, AM, PAC = approved variants, R = rejected).",
    decisionCodes: {
      A: "Approved", AC: "Approved with conditions", AX: "Approved with conditions, temporary", AM: "Approved, temporary",
      PAC: "Partially approved with conditions", R: "Rejected", W: "Withdrawn", D: "Deferred", P: "Pending",
      DM: "Appeal dismissed", AB: "Appeal abandoned",
    },
  },
  summary: {
    count: dated.length,
    firstYear: dated[0].year,
    lastYear: dated[dated.length - 1].year,
    years,
    decisions: tally("decision"),
    categories: tally("category"),
    plans: tally("plan"),
    rejected: dated.filter((r) => r.decision === "R").length,
    overturnedOnReview: dated.filter((r) => r.decision === "R" && r.final && r.final !== "R").length,
    appeals: tally("appeal"),
  },
  records: dated,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 0).replace(/\},\{"id"/g, '},\n{"id"'));
console.log(`wrote   ${path.relative(ROOT, OUT)}  ${dated.length} records, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB`);
console.log("years", out.summary.firstYear, "–", out.summary.lastYear, "decisions", out.summary.decisions);
console.log("categories", out.summary.categories);
