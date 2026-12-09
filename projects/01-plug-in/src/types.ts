/**
 * Types mirroring data/sequence.json. All times are in FRAMES at `fps`.
 */
export type KineticMode = "rise" | "mask" | "track";
export type Direction = "left" | "right" | "up" | "down";
export type PanelKind = "dome" | "lattice" | "district" | "wave" | "floor" | "index";

export interface CaptionSpec {
  text: string;
  /** Frame the typewriter starts. */
  from: number;
  /** Characters revealed per frame. */
  cps: number;
}

export interface WordSegment {
  text: string;
  from: number;
  duration: number;
  mode: KineticMode;
  /** Frames between consecutive letters. */
  stagger: number;
  /** Local frame (relative to `from`) where the exit animation starts. */
  exit?: number;
}

export interface IndexSegment {
  from: number;
  /** Frames each chapter title stays on screen. */
  step: number;
  mode: KineticMode;
  items: { no: string; title: string }[];
}

export interface ClimaxSegment extends WordSegment {
  tagline: string;
}

export interface PanelSpec {
  id: string;
  col: number;
  row: number;
  w: number;
  h: number;
  kind: PanelKind;
  tone: "dark" | "light";
  dir: Direction;
  from: number;
  caption?: CaptionSpec;
}

export interface Layout {
  width: number;
  height: number;
  cols: number;
  rows: number;
  band: { col: number; row: number; w: number; h: number; titleSize: number; subtitleSize: number; indexSize: number };
  panels: PanelSpec[];
}

export interface SequenceData {
  fps: number;
  rules: { from: number; duration: number };
  bandCaption: CaptionSpec;
  segments: {
    title: WordSegment;
    subtitle: WordSegment;
    index: IndexSegment;
    climax: ClimaxSegment;
  };
  layouts: Record<string, Layout>;
}

/** Props of the TitleSequence composition. */
export interface TitleSequenceProps {
  [key: string]: unknown;
  data: SequenceData;
  /** Key into data.layouts — "landscape" or "portrait". */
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
