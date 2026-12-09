import React from "react";
import { interpolate } from "remotion";
import { EASE, PALETTE } from "../theme";

export interface PerspectiveFloorProps {
  width: number;
  height: number;
  /** Frames since the panel appeared. */
  t: number;
  color?: string;
  /** Override the cross-line scroll (in grid lines). Default: 0.9 lines/s of `t`. */
  scroll?: number;
}

/**
 * One-point-perspective "endless grid": rays fan from a vanishing point, cross-lines are
 * spaced by 1/z so they bunch at the horizon and scroll towards the camera over time.
 * A wireframe sphere hovers above the plane, its meridians rotating.
 */
export const PerspectiveFloor: React.FC<PerspectiveFloorProps> = ({ width, height, t, color = PALETTE.paper, scroll: scrollOverride }) => {
  const vx = width * 0.5;
  const hy = height * 0.36;
  const build = interpolate(t, [0, 40], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const lines: React.ReactElement[] = [];

  // Rays from the vanishing point to points spread along (and well beyond) the bottom edge.
  const rays = 22;
  for (let r = 0; r <= rays; r++) {
    const bx = -width * 1.2 + (r / rays) * width * 3.4;
    const ex = vx + (bx - vx) * build;
    const ey = hy + (height - hy) * build;
    lines.push(<line key={`r${r}`} x1={vx} y1={hy} x2={ex} y2={ey} />);
  }
  // Cross lines: depth z in [1, 24], screen y = horizon + k / z. Scroll by shifting z.
  const scroll = scrollOverride ?? (t / 30) * 0.9;
  for (let n = 0; n < 24; n++) {
    const z = 1 + ((n - scroll) % 24 + 24) % 24;
    const y = hy + ((height - hy) * 1.1) / z;
    if (y > height || y < hy + 1) continue;
    if ((y - hy) / (height - hy) > build) continue;
    lines.push(<line key={`c${n}`} x1={0} y1={y} x2={width} y2={y} strokeWidth={Math.min(2.2, 0.6 + 3 / z)} />);
  }
  lines.push(<line key="h" x1={0} y1={hy} x2={width * build} y2={hy} strokeWidth={2} />);

  // Wireframe sphere.
  const R = height * 0.17;
  const sx = width * 0.68;
  const sy = hy - R * 0.25;
  const spin = t * 0.035;
  const sphere: React.ReactElement[] = [];
  for (let m = 0; m < 6; m++) {
    const a = spin + (m * Math.PI) / 6;
    sphere.push(<ellipse key={`m${m}`} cx={sx} cy={sy} rx={Math.abs(Math.cos(a)) * R} ry={R} />);
  }
  for (let p = -2; p <= 2; p++) {
    const yy = sy + (p / 3) * R;
    const rr = Math.sqrt(R * R - (yy - sy) ** 2);
    sphere.push(<ellipse key={`p${p}`} cx={sx} cy={yy} rx={rr} ry={rr * 0.18} />);
  }
  const sphereIn = interpolate(t, [18, 40], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
      <g stroke={color} strokeWidth={1.2} fill="none">
        {lines}
      </g>
      <g
        stroke={color}
        strokeWidth={1.6}
        fill={PALETTE.night}
        opacity={sphereIn}
        transform={`translate(0 ${(1 - sphereIn) * -40})`}
      >
        <circle cx={sx} cy={sy} r={R} strokeWidth={2.4} />
        <g fill="none">{sphere}</g>
        <line x1={sx} y1={sy + R} x2={sx} y2={hy + (height - hy) * 0.35} strokeDasharray="4 5" />
      </g>
    </svg>
  );
};
