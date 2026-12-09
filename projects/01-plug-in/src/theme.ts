/**
 * Shared design tokens: palette, fonts and easing curves.
 * Everything visual pulls from here so a restyle is a one-file change.
 *
 * Palette + type follow the series house style "Neon and typhoon"
 * (../../shared/HOUSE_STYLE.md). Hex values are NOT duplicated here: they are read from
 * ../../shared/house-style.json so every chapter changes together.
 */
import { Easing } from "remotion";
import { loadFont as loadJetBrainsMono } from "@remotion/google-fonts/JetBrainsMono";
import { getInfo as notoTcInfo, loadFont as loadNotoTC } from "@remotion/google-fonts/NotoSansTC";
import records from "../data/hk-records.json";
import house from "../../../shared/house-style.json";

const P = house.palette;
const T = house.tints;

/**
 * Night is the ground, paper is line + type (never a big fill), storm is neutral structure,
 * magenta is the scarce primary accent (<= ~10% of frame), cyan marks data, amber marks
 * extremes (here: refused applications) and "now".
 */
export const PALETTE = {
  night: P.night,
  nightHi: T.night_hi,
  nightLo: T.night_lo,
  paper: P.paper,
  storm: P.storm,
  stormHi: T.storm_hi,
  magenta: P.magenta,
  magentaLo: T.magenta_lo,
  cyan: P.cyan,
  cyanLo: T.cyan_lo,
  amber: P.amber,
} as const;

/** `#RRGGBB` + alpha 0..1 → `rgba()` (for hairlines and tinted rows). */
export const alpha = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};

/** House rule for titles: uppercase, 0.08em tracking. */
export const TITLE_TRACKING = 0.08;

// All fonts are SIL Open Font License 1.1 (Google Fonts). loadFont() registers the
// @font-face and blocks rendering (delayRender) until the files are ready.
const jbMono = loadJetBrainsMono("normal", { weights: ["400", "500", "600", "700", "800"], subsets: ["latin"] });

/**
 * Noto Sans TC is split by Google into ~100 numbered unicode-range chunks. Instead of
 * downloading all of them we collect every Han character this composition can show
 * (the Chinese fields of the dataset + our own labels) and load only the chunks whose
 * unicode-range contains one of them.
 */
export const STATIC_ZH = "中環山頂至宗規劃申請拒絕批准附帶條件日期個案編號地點用途決定城市規劃委員會覆核年份→";
const usedHan = new Set<number>();
for (const s of [STATIC_ZH, ...records.records.flatMap((r) => [r.useZh, r.addressZh])])
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 0x2e80) usedHan.add(cp);
  }
const inRange = (range: string, cp: number) =>
  range.split(",").some((part) => {
    const [a, b] = part.trim().replace("U+", "").split("-");
    const lo = parseInt(a, 16);
    const hi = b ? parseInt(b, 16) : lo;
    return cp >= lo && cp <= hi;
  });
const tcRanges = notoTcInfo().unicodeRanges as Record<string, string>;
export const NOTO_TC_CHUNKS = Object.keys(tcRanges).filter(
  (k) => k.startsWith("[") && [...usedHan].some((cp) => inRange(tcRanges[k], cp)),
);
const notoTc = loadNotoTC("normal", { weights: ["500", "700"], subsets: NOTO_TC_CHUNKS as "chinese-traditional"[], ignoreTooManyRequestsWarning: true });

/** House Latin face (JetBrains Mono) — one family for every Latin role below. */
export const LATIN_FONT = jbMono.fontFamily;
/** Display titles (KineticWord default). */
export const DISPLAY_FONT = LATIN_FONT;
/** Small labels and typed captions. */
export const CAPTION_FONT = LATIN_FONT;
/** Big numerals, years and tallies (drawn at weight 800). */
export const NUMERAL_FONT = LATIN_FONT;
/** Register / typewriter rows. */
export const MONO_FONT = LATIN_FONT;
/** Traditional Chinese (Hong Kong) — addresses, uses and bilingual labels. */
export const CJK_FONT = notoTc.fontFamily;

/** Custom cubic-bezier curves (same numbers you'd type into an AE/CSS graph editor). */
export const EASE = {
  /** Fast start, long glide — the house "arrive" curve. */
  out: Easing.bezier(0.16, 1, 0.3, 1),
  /** Slow start, hard finish — for exits. */
  in: Easing.bezier(0.7, 0, 0.84, 0),
  /** Symmetric, snappy — for wipes. */
  inOut: Easing.bezier(0.87, 0, 0.13, 1),
} as const;

/** Spring presets used by spring(). Lower damping = more overshoot. */
export const SPRINGS = {
  letter: { damping: 13, mass: 0.6, stiffness: 140 },
  slam: { damping: 18, mass: 0.9, stiffness: 220 },
  stamp: { damping: 14, mass: 0.4, stiffness: 320 },
} as const;
