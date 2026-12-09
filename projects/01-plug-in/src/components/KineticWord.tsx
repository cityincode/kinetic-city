import React from "react";
import { interpolate, random, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { KineticMode } from "../types";
import { DISPLAY_FONT, EASE, PALETTE, SPRINGS } from "../theme";

export interface KineticWordProps {
  /** The word or phrase. Spaces are kept as fixed-width gaps. */
  text: string;
  /** Font size in px. All other measurements are in em, so they scale with it. */
  fontSize: number;
  /**
   * Entrance style.
   * - `rise`: each letter springs up from below with a small rotation (overshoot).
   * - `mask`: each letter slides up out of an invisible slot (hard clip at the baseline).
   * - `track`: the whole word slams in from wide tracking + oversize scale while letters
   *   flicker on in a seeded random order.
   */
  mode: KineticMode;
  /** Frames between letters. Default 2. */
  stagger?: number;
  /** Length of one letter's entrance in frames (mask/track flicker). Default 18. */
  duration?: number;
  /** Local frame at which letters start leaving. Omit to stay on screen. */
  exitAt?: number;
  /** Final letter-spacing in em. Default 0.02. */
  tracking?: number;
  /** Letter face colour. */
  face?: string;
  /** Inline (centre line) + shadow colour. */
  line?: string;
  /** Draw the offset "extruded" outline shadow. Default true. */
  shadow?: boolean;
  /** Horizontal alignment of the word inside its box. */
  align?: "flex-start" | "center" | "flex-end";
  /** Seed for the track-mode flicker order (deterministic). */
  seed?: string;
  /**
   * Glyph treatment. `inline` (default): the outlined + inline double-stroke lettering.
   * `solid`: plain `face`-coloured letters — for the condensed numeral face.
   */
  variant?: "inline" | "solid";
  /** Override the display face (default DISPLAY_FONT). */
  fontFamily?: string;
  /** Font weight. Default 700. */
  fontWeight?: number;
}

/**
 * Per-letter kinetic display word, drawn as outlined + inline (double-stroke) rounded
 * lettering. Uses the *local* frame, so wrap it in a <Sequence from={...}>.
 */
export const KineticWord: React.FC<KineticWordProps> = ({
  text,
  fontSize,
  mode,
  stagger = 2,
  duration = 18,
  exitAt,
  tracking = 0.02,
  face = PALETTE.paper,
  line = PALETTE.night,
  shadow = true,
  align = "center",
  seed = "kw",
  variant = "inline",
  fontFamily = DISPLAY_FONT,
  fontWeight = 700,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const letters = Array.from(text);

  // Track mode: one spring drives tracking + scale of the whole word.
  const slam = spring({ frame, fps, config: SPRINGS.slam });
  const wordScale = mode === "track" ? interpolate(slam, [0, 1], [1.35, 1]) : 1;
  const spacing = mode === "track" ? interpolate(slam, [0, 1], [0.5, tracking]) : tracking;

  // Seeded shuffle for flicker order (same every render).
  const order = letters.map((_, i) => i).sort((a, b) => random(`${seed}-${a}`) - random(`${seed}-${b}`));
  const rank = (i: number) => order.indexOf(i);

  return (
    <div
      style={{
        display: "flex",
        justifyContent: align,
        alignItems: "center",
        width: "100%",
        fontFamily,
        fontWeight,
        fontSize,
        lineHeight: 1,
        whiteSpace: "nowrap",
        transform: `scale(${wordScale})`,
      }}
    >
      {letters.map((ch, i) => {
        const start = (mode === "track" ? rank(i) : i) * stagger;
        const t = frame - start;
        const ex =
          exitAt === undefined
            ? 0
            : interpolate(frame - exitAt - i * Math.max(1, stagger * 0.5), [0, 12], [0, 1], {
                easing: EASE.in,
                extrapolateLeft: "clamp",
                extrapolateRight: "clamp",
              });
        const gap = i < letters.length - 1 ? `${spacing}em` : 0;

        if (ch === " ") return <span key={i} style={{ display: "inline-block", width: "0.32em", marginRight: gap }} />;

        let transform = "";
        let opacity = 1;
        if (mode === "rise") {
          const p = spring({ frame: t, fps, config: SPRINGS.letter });
          transform = `translateY(${(1 - p) * 0.9 - ex * 0.6}em) rotate(${(1 - p) * -8}deg)`;
          opacity = interpolate(t, [0, 3], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) * (1 - ex);
        } else if (mode === "mask") {
          const e = interpolate(t, [0, duration], [0, 1], {
            easing: EASE.out,
            extrapolateLeft: "clamp",
            extrapolateRight: "clamp",
          });
          transform = `translateY(${(1 - e) * 115 - ex * 115}%)`;
        } else {
          // track: hard flicker on (on/off/on) — reads as a strobe in the edit.
          opacity = t < 0 ? 0 : t < 4 ? [1, 0.15, 1, 0.4][t] : 1;
          opacity *= 1 - ex;
          transform = `translateY(${-ex * 0.5}em)`;
        }

        const glyph =
          variant === "solid" ? (
            <span style={{ color: face }}>{ch}</span>
          ) : (
            <InlineGlyph ch={ch} face={face} line={line} shadow={shadow} />
          );
        return mode === "mask" ? (
          <span
            key={i}
            style={{
              display: "inline-block",
              overflow: "hidden",
              padding: "0.08em 0.08em 0.12em",
              margin: `-0.08em calc(-0.08em + ${gap}) -0.12em -0.08em`,
            }}
          >
            <span style={{ display: "inline-block", transform }}>{glyph}</span>
          </span>
        ) : (
          <span key={i} style={{ display: "inline-block", transform, opacity, marginRight: gap }}>
            {glyph}
          </span>
        );
      })}
    </div>
  );
};

/**
 * One glyph in three stacked passes (all positioned so DOM order = paint order):
 *  1. shadow  — offset copy, `line` fill with a thin `face` outline (the "extrusion")
 *  2. body    — `face` fill + fat `face` stroke, i.e. the letter grown by a rim
 *  3. inline  — `face` fill + thin `line` stroke centred on the true outline
 * Result: a solid letter with a dark line running just inside its silhouette.
 */
const InlineGlyph: React.FC<{ ch: string; face: string; line: string; shadow: boolean }> = ({
  ch,
  face,
  line,
  shadow,
}) => {
  const abs: React.CSSProperties = { position: "absolute", left: 0, top: 0 };
  return (
    <span style={{ position: "relative", display: "inline-block" }}>
      {shadow && (
        <span
          style={{
            ...abs,
            transform: "translate(0.055em, 0.055em)",
            color: line,
            WebkitTextStroke: `0.075em ${face}`,
          }}
        >
          {ch}
        </span>
      )}
      <span style={{ position: "relative", color: face, WebkitTextStroke: `0.09em ${face}` }}>{ch}</span>
      <span style={{ ...abs, color: face, WebkitTextStroke: `0.028em ${line}` }}>{ch}</span>
    </span>
  );
};
