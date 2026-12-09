import React from "react";
import { interpolate, random } from "remotion";
import { EASE, PALETTE } from "../theme";

export interface LatticeProps {
  width: number;
  height: number;
  /** Frames since the panel appeared — drives the build-up. */
  t: number;
  /** Module counts along the two plan axes and vertically. */
  nx?: number;
  ny?: number;
  nz?: number;
  seed?: string;
  color?: string;
  background?: string;
}

/**
 * An isometric "plug-in" space frame that assembles itself: hollow tube members
 * (a fat light stroke under a thin dark one — the same double-stroke trick as the
 * lettering) grow bottom-up in a seeded order, then box-shaped capsules drop into
 * random bays. Pure SVG, deterministic.
 */
export const Lattice: React.FC<LatticeProps> = ({
  width,
  height,
  t,
  nx = 5,
  ny = 4,
  nz = 4,
  seed = "lattice",
  color = PALETTE.paper,
  background = PALETTE.night,
}) => {
  const c30 = Math.cos(Math.PI / 6);
  // Module size: fit the iso bounding box into ~80% x 74% of the panel.
  const s = Math.min((width * 0.86) / ((nx + ny) * c30), (height * 0.8) / (nz + (nx + ny) * 0.5));
  const ox = width / 2 + ((nx - ny) * c30 * s) / -2;
  const oy = height * 0.5 + (nz * s) / 2 - ((nx + ny) * 0.5 * s) / 2 + s * 0.2;
  const iso = (i: number, j: number, k: number) => ({
    x: ox + (i - j) * c30 * s,
    y: oy + (i + j) * 0.5 * s - k * s,
  });

  type Member = { a: [number, number, number]; b: [number, number, number]; depth: number; at: number };
  const members: Member[] = [];
  const add = (a: [number, number, number], b: [number, number, number]) => {
    const key = `${seed}${a.join()}${b.join()}`;
    if (random(key) < 0.18) return; // knock out some members: reads as "unfinished"
    const depth = a[0] + a[1] + b[0] + b[1] + (a[2] + b[2]) * 0.6;
    const at = Math.min(a[2], b[2]) * 9 + random(key + "t") * 16; // bottom levels first
    members.push({ a, b, depth, at });
  };
  for (let k = 0; k <= nz; k++)
    for (let i = 0; i <= nx; i++)
      for (let j = 0; j <= ny; j++) {
        if (i < nx) add([i, j, k], [i + 1, j, k]);
        if (j < ny) add([i, j, k], [i, j + 1, k]);
        if (k < nz) add([i, j, k], [i, j, k + 1]);
      }
  members.sort((m, n) => m.depth - n.depth);

  // Capsules: unit boxes in random bays, dropping in after the frame is mostly built.
  const pods: { i: number; j: number; k: number; at: number }[] = [];
  for (let k = 0; k < nz; k++)
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) {
        const r = random(`${seed}pod${i}${j}${k}`);
        // r < 0.34 → a capsule; arrival times spread over the whole clip so the
        // structure keeps "plugging in" while the titles play.
        if (r < 0.34) pods.push({ i, j, k, at: 30 + (r / 0.34) * 300 });
      }

  const tube = Math.max(6, s * 0.15);
  const elements: { depth: number; el: React.ReactElement }[] = [];

  members.forEach((m, idx) => {
    const p = interpolate(t - m.at, [0, 12], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    if (p <= 0) return;
    const A = iso(...m.a);
    const B = iso(...m.b);
    const x2 = A.x + (B.x - A.x) * p;
    const y2 = A.y + (B.y - A.y) * p;
    elements.push({
      depth: m.depth,
      el: (
        <g key={`m${idx}`}>
          <line x1={A.x} y1={A.y} x2={x2} y2={y2} stroke={color} strokeWidth={tube} strokeLinecap="round" />
          <line x1={A.x} y1={A.y} x2={x2} y2={y2} stroke={background} strokeWidth={tube - 3.2} strokeLinecap="round" />
        </g>
      ),
    });
  });

  pods.forEach((pd, idx) => {
    const p = interpolate(t - pd.at, [0, 14], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
    if (p <= 0) return;
    const drop = (1 - p) * s * 2.2;
    const inset = 0.14;
    const [i0, i1, j0, j1, k0, k1] = [pd.i + inset, pd.i + 1 - inset, pd.j + inset, pd.j + 1 - inset, pd.k + inset, pd.k + 1 - inset];
    const P = (i: number, j: number, k: number) => {
      const q = iso(i, j, k);
      return `${q.x},${q.y - drop}`;
    };
    const top = [P(i0, j0, k1), P(i1, j0, k1), P(i1, j1, k1), P(i0, j1, k1)].join(" ");
    const left = [P(i0, j1, k1), P(i1, j1, k1), P(i1, j1, k0), P(i0, j1, k0)].join(" ");
    const right = [P(i1, j0, k1), P(i1, j1, k1), P(i1, j1, k0), P(i1, j0, k0)].join(" ");
    elements.push({
      depth: (pd.i + pd.j + 1) * 2 + (pd.k + 0.5) * 1.2 + 0.5,
      el: (
        <g key={`p${idx}`} opacity={Math.min(1, p * 3)} stroke={color} strokeWidth={2} strokeLinejoin="round">
          <polygon points={top} fill={color} />
          <polygon points={left} fill={background} />
          <polygon points={right} fill="url(#latticeHatch)" />
        </g>
      ),
    });
  });

  elements.sort((a, b) => a.depth - b.depth);
  return (
    <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
      <defs>
        <pattern id="latticeHatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(-30)">
          <rect width="6" height="6" fill={background} />
          <rect width="6" height="2.4" fill={color} />
        </pattern>
      </defs>
      {elements.map((e) => e.el)}
    </svg>
  );
};
