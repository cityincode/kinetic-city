import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import type { Direction } from "../types";
import { EASE, PALETTE } from "../theme";

export interface WipeProps {
  /** Frame the wipe starts. */
  from: number;
  /** Total frames. Default 16. */
  duration?: number;
  /** Direction of travel. */
  dir?: Direction;
  color?: string;
  /**
   * `through`: a bar sweeps across — covers, then uncovers from the same leading edge
   *            (use it to hide a cut between two states).
   * `cover`:   the colour sweeps in and stays (a fill).
   */
  kind?: "through" | "cover";
  /** Split the bar into N slats that run with a small stagger (venetian wipe). Default 1. */
  slats?: number;
  /** Frames of delay between slats. Default 2. */
  slatStagger?: number;
}

/**
 * Solid-colour transition that fills its parent (position it inside the element to wipe).
 * Each slat's leading and trailing edges are two eased interpolations of the same clock,
 * offset in time — the gap between them is the visible bar.
 */
export const Wipe: React.FC<WipeProps> = ({
  from,
  duration = 16,
  dir = "right",
  color = PALETTE.paper,
  kind = "through",
  slats = 1,
  slatStagger = 2,
}) => {
  const frame = useCurrentFrame();
  const horizontal = dir === "left" || dir === "right";
  const bars: React.ReactElement[] = [];

  for (let s = 0; s < slats; s++) {
    const t = frame - from - s * slatStagger;
    const half = kind === "through" ? duration / 2 : duration;
    const opts = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
    const lead = interpolate(t, [0, half], [0, 100], { ...opts, easing: EASE.inOut });
    const trail = kind === "through" ? interpolate(t, [half, duration], [0, 100], { ...opts, easing: EASE.inOut }) : 0;
    if (lead <= trail) continue;

    // Express the bar as [start%, end%] along the travel axis, flipped for left/up.
    const forward = dir === "right" || dir === "down";
    const a = forward ? trail : 100 - lead;
    const b = forward ? lead : 100 - trail;
    const slatSize = 100 / slats;
    const style: React.CSSProperties = horizontal
      ? { left: `${a}%`, width: `${b - a}%`, top: `${s * slatSize}%`, height: `${slatSize + 0.2}%` }
      : { top: `${a}%`, height: `${b - a}%`, left: `${s * slatSize}%`, width: `${slatSize + 0.2}%` };
    bars.push(<div key={s} style={{ position: "absolute", background: color, ...style }} />);
  }
  return <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>{bars}</div>;
};
