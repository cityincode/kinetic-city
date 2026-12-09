/**
 * Shared design tokens: palette (from ART_DIRECTION.md), fonts and easing curves.
 * Everything visual pulls from here so a restyle is a one-file change.
 */
import { Easing } from "remotion";
import { loadFont as loadRighteous } from "@remotion/google-fonts/Righteous";
import { loadFont as loadJost } from "@remotion/google-fonts/Jost";

export const PALETTE = {
  paper: "#F4F1EA",
  ink: "#111111",
  coral: "#E8546A",
  coralLight: "#F28C98",
  gridGrey: "#B9B9B9",
} as const;

// Both fonts are SIL Open Font License 1.1 (Google Fonts). loadFont() registers the
// @font-face and blocks rendering (delayRender) until the files are ready.
const righteous = loadRighteous("normal", { weights: ["400"], subsets: ["latin"] });
const jost = loadJost("normal", { weights: ["400", "500", "600"], subsets: ["latin"] });

/** Rounded display face — used for the outlined/inline lettering. */
export const DISPLAY_FONT = righteous.fontFamily;
/** Geometric sans — captions, labels, index numbers. */
export const CAPTION_FONT = jost.fontFamily;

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
} as const;
