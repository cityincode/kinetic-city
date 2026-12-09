import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { EASE, PALETTE } from "../theme";

export interface GridRulesProps {
  width: number;
  height: number;
  cols: number;
  rows: number;
  from: number;
  /** Frames for the whole set of rules to draw on. */
  duration: number;
  color?: string;
}

/**
 * Hairline construction grid + registration ticks. Each rule draws from its start edge
 * with a per-line stagger, so the grid "surveys" itself before panels land on it.
 */
export const GridRules: React.FC<GridRulesProps> = ({ width, height, cols, rows, from, duration, color = PALETTE.gridGrey }) => {
  const frame = useCurrentFrame();
  const cw = width / cols;
  const ch = height / rows;
  const lines: React.ReactElement[] = [];
  const total = cols + rows;
  const per = duration * 0.55;
  const step = (duration - per) / total;
  const prog = (n: number) =>
    interpolate(frame - from - n * step, [0, per], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });

  for (let r = 1; r < rows; r++) {
    const p = prog(r);
    const ltr = r % 2 === 0;
    lines.push(<line key={`h${r}`} x1={ltr ? 0 : width} y1={r * ch} x2={ltr ? width * p : width * (1 - p)} y2={r * ch} />);
  }
  for (let c = 1; c < cols; c++) {
    const p = prog(rows + c);
    lines.push(<line key={`v${c}`} x1={c * cw} y1={0} x2={c * cw} y2={height * p} />);
  }
  // Registration crosses at every intersection, popping on after the rules.
  const ticks: React.ReactElement[] = [];
  const tickP = prog(total);
  const k = 7 * tickP;
  for (let r = 1; r < rows; r++)
    for (let c = 1; c < cols; c++) {
      const x = c * cw;
      const y = r * ch;
      ticks.push(<path key={`t${r}_${c}`} d={`M${x - k} ${y}H${x + k}M${x} ${y - k}V${y + k}`} />);
    }

  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
      <g stroke={color} strokeWidth={1} opacity={0.55}>
        {lines}
      </g>
      <g stroke={color} strokeWidth={1.5}>
        {ticks}
      </g>
    </svg>
  );
};
