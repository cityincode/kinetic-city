import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { Direction } from "../types";
import { EASE, PALETTE } from "../theme";

export interface GridPanelProps {
  /** Pixel rectangle of the panel (usually computed from grid cells). */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Frame the wipe starts. */
  from: number;
  /** Direction the wipe TRAVELS: `right` reveals from the left edge towards the right. */
  dir: Direction;
  /** Wipe length in frames. Default 22. */
  duration?: number;
  /** Panel background. */
  background?: string;
  /** Hairline frame colour (drawn inside the clip so it wipes with the panel). */
  rule?: string;
  children?: React.ReactNode;
  style?: React.CSSProperties;
}

/**
 * A rectangular collage cell that wipes in on a hard edge. The clip edge travels
 * in `dir` with an expo-out bezier while the content counter-slides a little
 * (a cheap parallax that makes the wipe feel physical).
 */
export const GridPanel: React.FC<GridPanelProps> = ({
  x,
  y,
  w,
  h,
  from,
  dir,
  duration = 22,
  background = PALETTE.night,
  rule = PALETTE.paper,
  children,
  style,
}) => {
  const frame = useCurrentFrame();
  const p = interpolate(frame - from, [0, duration], [0, 1], {
    easing: EASE.out,
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  if (p <= 0) return null;

  const hidden = `${(1 - p) * 100}%`;
  // inset(top right bottom left): hide the side the panel travels towards.
  const clip = {
    right: `inset(0 ${hidden} 0 0)`, // moves rightwards: reveal grows from left edge
    left: `inset(0 0 0 ${hidden})`,
    down: `inset(0 0 ${hidden} 0)`,
    up: `inset(${hidden} 0 0 0)`,
  }[dir];
  const slide = (1 - p) * 18; // %
  const shift = {
    right: `translateX(${-slide}%)`,
    left: `translateX(${slide}%)`,
    down: `translateY(${-slide}%)`,
    up: `translateY(${slide}%)`,
  }[dir];

  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        clipPath: clip,
        overflow: "hidden",
        background,
        ...style,
      }}
    >
      <div style={{ position: "absolute", inset: 0, transform: shift }}>{children}</div>
      <div style={{ position: "absolute", inset: 0, border: `1.5px solid ${rule}` }} />
    </div>
  );
};
