/**
 * Types mirroring data/sequence.json (choreography) and data/hk-records.json (the
 * dataset). All times are in FRAMES at `fps`.
 */
export type KineticMode = "rise" | "mask" | "track";
export type Direction = "left" | "right" | "up" | "down";

export interface CaptionSpec {
  text: string;
  /** Frame the typewriter starts. */
  from: number;
  /** Characters revealed per frame. */
  cps: number;
}

/** A rectangle on the layout grid, in cells. */
export interface Cell {
  col: number;
  row: number;
  w: number;
  h: number;
}

export interface RegisterPanelSpec extends Cell {
  /** Frame the panel wipes in. */
  from: number;
  dir: Direction;
}

export interface RegisterLayout {
  width: number;
  height: number;
  cols: number;
  rows: number;
  shortHeader?: boolean;
  header: RegisterPanelSpec;
  ledger: RegisterPanelSpec & { rowHeight: number; fontSize: number; columns: "full" | "compact" };
  map: RegisterPanelSpec;
  years: RegisterPanelSpec & { yearSize: number };
  band: Cell & { titleSize: number; lineSize: number };
}

export interface RegisterData {
  fps: number;
  /** Which processed dataset this sequence reads (informational; imported in Root.tsx). */
  dataset: string;
  rules: { from: number; duration: number };
  /** `short` replaces `left.text` in layouts that set `shortHeader` (narrow formats). */
  header: { left: CaptionSpec; short: string; right: string };
  /**
   * The ledger run. Every year that has records gets an equal slot of frames between
   * `from` and `to`; the year's records land evenly inside its slot. So the COUNT of
   * applications in a year sets the tempo: 34 stamps in one slot rattle, 2 stamps thud.
   */
  ledger: { from: number; to: number; cps: number };
  climax: {
    from: number;
    duration: number;
    mode: KineticMode;
    /** `{count}`, `{rejected}`, `{first}`, `{last}` are filled from the dataset summary. */
    title: string;
    strike: string;
    lines: string[];
  };
  layouts: Record<string, RegisterLayout>;
}

// ---------------------------------------------------------------- dataset

export interface HkRecord {
  id: string;
  plan: string;
  year: number;
  date: string;
  decision: string;
  final: string | null;
  reviewed: boolean;
  /** s.17B appeal outcome: DM dismissed, AB abandoned. */
  appeal?: string | null;
  use: string;
  useZh: string;
  category: string;
  address: string;
  addressZh: string;
  lon: number;
  lat: number;
  x: number;
  y: number;
  areaM2: number;
}

export interface HkDataset {
  meta: {
    title: string;
    source: string;
    sourceUrl: string;
    credit: string;
    retrieved: string;
    bbox: { west: number; south: number; east: number; north: number };
    origin: { lon: number; lat: number };
  };
  summary: {
    count: number;
    firstYear: number;
    lastYear: number;
    years: Record<string, number>;
    decisions: Record<string, number>;
    categories: Record<string, number>;
    rejected: number;
    overturnedOnReview: number;
  };
  records: HkRecord[];
}

/** Props of the PlugInRegister composition. */
export interface RegisterProps {
  [key: string]: unknown;
  data: RegisterData;
  records: HkDataset;
  /** Key into data.layouts — "landscape" or "portrait". */
  layout: string;
}

/** Total length derived from the JSON: the climax is the last segment. */
export const registerDuration = (d: RegisterData): number =>
  Math.max(d.ledger.to, d.climax.from + d.climax.duration);

// ---------------------------------------------------------------- collage (main PlugIn)
// Mirrors data/sequence.json — the first-cut collage grid, now fed by the dataset.

export type PanelKind = "density" | "histogram" | "tally" | "lattice" | "floor" | "index";

export interface CycleSpec {
  /** Frames each case file stays before the next one types on. */
  every: number;
  /** Which records to cycle: "all", "R" (refused), "approved", "zh" (has Chinese), or "category:HOTEL". */
  filter: string;
  /** Start somewhere else in the filtered list (so panels don't show the same case). */
  offset?: number;
}

export interface PanelCaption extends CaptionSpec {
  /** When present, the caption cycles real case files under its `text` heading. */
  cycle?: CycleSpec;
}

export interface PanelSpec extends Cell {
  id: string;
  kind: PanelKind;
  tone: "dark" | "light";
  dir: Direction;
  from: number;
  caption?: PanelCaption;
}

export interface WordSegment {
  text: string;
  from: number;
  duration: number;
  mode: KineticMode;
  stagger: number;
  exit?: number;
}

export interface Layout {
  width: number;
  height: number;
  cols: number;
  rows: number;
  band: Cell & { titleSize: number; subtitleSize: number; indexSize: number };
  panels: PanelSpec[];
}

export interface SequenceData {
  fps: number;
  dataset: string;
  rules: { from: number; duration: number };
  /** Frames over which the 544 records "land" (drives density map, histogram, tally count). */
  records: { from: number; to: number };
  credit: string;
  bandCaption: CaptionSpec;
  segments: {
    title: WordSegment;
    subtitle: WordSegment;
    index: { from: number; step: number; mode: KineticMode; items: { no: string; title: string }[] };
    climax: WordSegment & { tagline: string };
  };
  layouts: Record<string, Layout>;
}

/** Props of the TitleSequence (collage) composition. */
export interface TitleSequenceProps {
  [key: string]: unknown;
  data: SequenceData;
  records: HkDataset;
  layout: string;
}

/** Total length derived from the JSON: the latest segment end wins. */
export const sequenceDuration = (d: SequenceData): number => {
  const s = d.segments;
  return Math.max(
    s.title.from + s.title.duration,
    s.subtitle.from + s.subtitle.duration,
    s.index.from + s.index.items.length * s.index.step,
    s.climax.from + s.climax.duration,
  );
};
