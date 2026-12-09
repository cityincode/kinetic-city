import React from "react";
import { interpolate, random, spring, useVideoConfig } from "remotion";
import { MONO_FONT, PALETTE, SPRINGS } from "../theme";

export interface StampProps {
  text: string;
  /** Frames since the stamp should hit (negative = not yet). */
  t: number;
  color?: string;
  /** Solid block in `color` with `paper`-coloured text (true) or outlined box (false). */
  filled?: boolean;
  fontSize?: number;
  /** Seed for the slight hand-stamped rotation. */
  seed?: string;
  /** Background behind outlined text (for filled: the text colour). */
  paper?: string;
  style?: React.CSSProperties;
}

/**
 * A rubber stamp: a boxed mono label that hits the page — oversize and transparent on
 * frame 0, then a stiff spring settles it to scale 1 at a small seeded tilt.
 */
export const Stamp: React.FC<StampProps> = ({
  text,
  t,
  color = PALETTE.paper,
  filled = false,
  fontSize = 14,
  seed = "stamp",
  paper = PALETTE.night,
  style,
}) => {
  const { fps } = useVideoConfig();
  if (t < 0) return null;
  const hit = spring({ frame: t, fps, config: SPRINGS.stamp });
  const scale = interpolate(hit, [0, 1], [1.7, 1]);
  const opacity = interpolate(t, [0, 1.5], [0.25, 1], { extrapolateRight: "clamp" });
  const tilt = (random(seed) - 0.5) * 5;
  return (
    <span
      style={{
        display: "inline-block",
        fontFamily: MONO_FONT,
        fontWeight: 600,
        fontSize,
        lineHeight: 1,
        letterSpacing: "0.06em",
        padding: `${fontSize * 0.28}px ${fontSize * 0.45}px ${fontSize * 0.22}px`,
        border: `${Math.max(1.5, fontSize * 0.12)}px solid ${color}`,
        color: filled ? paper : color,
        background: filled ? color : "transparent",
        transform: `rotate(${tilt}deg) scale(${scale})`,
        opacity,
        whiteSpace: "nowrap",
        ...style,
      }}
    >
      {text}
    </span>
  );
};
