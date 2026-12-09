/**
 * Turns the dataset into time. This is the one place where the records decide the
 * rhythm of the piece:
 *
 *   - every year that has at least one application gets the SAME slot of frames;
 *   - that year's applications land evenly spaced inside its slot.
 *
 * So the tempo of stamps is literally applications-per-year: 1995 (34 cases) rattles
 * through more than five stamps a frame, 2024 (2 cases) gives each one three frames
 * to breathe. Pure functions of the data — no randomness, no wall clock.
 */
import type { HkDataset, HkRecord } from "./types";

export interface YearSlot {
  year: number;
  from: number;
  to: number;
  count: number;
  rejected: number;
}

export interface Timeline {
  records: HkRecord[];
  /** Frame each record lands (same order as `records`, i.e. by decision date). */
  land: number[];
  slots: YearSlot[];
  /** Year → count, for every calendar year first..last (gaps included, count 0). */
  histogram: { year: number; count: number; rejected: number }[];
  slotFrames: number;
}

export const buildTimeline = (ds: HkDataset, from: number, to: number): Timeline => {
  const recs = ds.records;
  const years = [...new Set(recs.map((r) => r.year))].sort((a, b) => a - b);
  const slotFrames = (to - from) / years.length;
  const slots: YearSlot[] = [];
  const land: number[] = [];
  years.forEach((year, k) => {
    const inYear = recs.filter((r) => r.year === year);
    const s = from + k * slotFrames;
    slots.push({
      year,
      from: s,
      to: s + slotFrames,
      count: inYear.length,
      rejected: inYear.filter((r) => r.decision === "R").length,
    });
    inYear.forEach((_, i) => land.push(s + (i / inYear.length) * slotFrames));
  });
  const histogram = [];
  for (let y = ds.summary.firstYear; y <= ds.summary.lastYear; y++) {
    const s = slots.find((q) => q.year === y);
    histogram.push({ year: y, count: s?.count ?? 0, rejected: s?.rejected ?? 0 });
  }
  return { records: recs, land, slots, histogram, slotFrames };
};

/**
 * Continuous "how many records have landed" at a frame: integer part = landed count,
 * fractional part = progress towards the next landing. Used for smooth ledger scroll,
 * so the scroll speed is the stamp tempo.
 */
export const cursorAt = (tl: Timeline, frame: number): number => {
  const { land } = tl;
  if (frame < land[0]) return 0;
  // binary search for the last landed index
  let lo = 0;
  let hi = land.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (land[mid] <= frame) lo = mid;
    else hi = mid - 1;
  }
  if (lo === land.length - 1) return land.length;
  const next = land[lo + 1];
  return lo + 1 + (frame - land[lo]) / (next - land[lo]);
};

/** The year slot active at a frame (clamped to first/last). */
export const slotAt = (tl: Timeline, frame: number): YearSlot => {
  const k = Math.floor((frame - tl.slots[0].from) / tl.slotFrames);
  return tl.slots[Math.max(0, Math.min(tl.slots.length - 1, k))];
};

/** Fill `{count}` style placeholders from the dataset summary. */
export const fillTemplate = (s: string, ds: HkDataset) =>
  s
    .replace(/\{count\}/g, String(ds.summary.count))
    .replace(/\{rejected\}/g, String(ds.summary.rejected))
    .replace(/\{first\}/g, String(ds.summary.firstYear))
    .replace(/\{last\}/g, String(ds.summary.lastYear))
    .replace(/\{retrieved\}/g, ds.meta.retrieved);

export const isRejected = (r: HkRecord) => r.decision === "R";
