import React from "react";
import { PALETTE } from "../theme";

export type HalftoneField = "radial" | "dome" | "wave" | "district";

export interface HalftoneProps {
  width: number;
  height: number;
  /** Which procedural tone field to screen. Ignored when `toneFn` is given. */
  field?: HalftoneField;
  /**
   * Custom tone field (u, v in 0..1 → 0..1). Lets a caller screen DATA instead of noise —
   * e.g. a density map of planning applications.
   */
  toneFn?: (u: number, v: number) => number;
  /** Animation phase — pass a frame-derived number (e.g. frame / 30). Deterministic. */
  phase?: number;
  /** Dot pitch in px (screen frequency). Default 12. */
  cell?: number;
  /** Screen angle in degrees (classic print uses 45). Default 45. */
  angle?: number;
  /** Dot colour. */
  color?: string;
  /** Max dot radius as a fraction of half the pitch (>1 lets dots merge). Default 1.05. */
  maxRadius?: number;
  /** Seed for the noise field. */
  seed?: number;
}

/**
 * Procedural dot screen: samples a greyscale field on a rotated grid and draws one SVG
 * circle per sample with radius ∝ sqrt(tone), so the *area* of ink tracks the tone —
 * exactly how an offset-litho halftone works. No bitmaps involved.
 */
export const Halftone: React.FC<HalftoneProps> = ({
  width,
  height,
  field = "radial",
  toneFn,
  phase = 0,
  cell = 12,
  angle = 45,
  color = PALETTE.paper,
  maxRadius = 1.05,
  seed = 1,
}) => {
  const a = (angle * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const cx = width / 2;
  const cy = height / 2;
  // Enough grid steps to cover the rectangle after rotation.
  const reach = Math.ceil(Math.hypot(width, height) / 2 / cell) + 1;
  const tone: Field = toneFn ? (u, v) => toneFn(u, v) : FIELDS[field];
  const rMax = (cell / 2) * maxRadius;

  const dots: React.ReactElement[] = [];
  for (let i = -reach; i <= reach; i++) {
    for (let j = -reach; j <= reach; j++) {
      const x = cx + (i * cos - j * sin) * cell;
      const y = cy + (i * sin + j * cos) * cell;
      if (x < -cell || y < -cell || x > width + cell || y > height + cell) continue;
      const v = tone(x / width, y / height, phase, seed, width / height);
      if (v < 0.04) continue;
      const r = rMax * Math.sqrt(Math.min(1, v));
      dots.push(<circle key={`${i}_${j}`} cx={x.toFixed(1)} cy={y.toFixed(1)} r={r.toFixed(2)} />);
    }
  }
  return (
    <svg width={width} height={height} style={{ position: "absolute", left: 0, top: 0 }}>
      <g fill={color}>{dots}</g>
    </svg>
  );
};

// ---------------------------------------------------------------------------
// Tone fields: (u, v) in 0..1, return 0 (no ink) … 1 (solid).

type Field = (u: number, v: number, phase: number, seed: number, aspect: number) => number;

const hash = (x: number, y: number, s: number) => {
  const n = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5453;
  return n - Math.floor(n);
};
const smooth = (t: number) => t * t * (3 - 2 * t);
/** Bilinear value noise — cheap and fully deterministic. */
const vnoise = (x: number, y: number, s: number) => {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = smooth(x - xi);
  const yf = smooth(y - yi);
  const a = hash(xi, yi, s);
  const b = hash(xi + 1, yi, s);
  const c = hash(xi, yi + 1, s);
  const d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf;
};
const fbm = (x: number, y: number, s: number) =>
  vnoise(x, y, s) * 0.55 + vnoise(x * 2.1, y * 2.1, s + 1) * 0.3 + vnoise(x * 4.3, y * 4.3, s + 2) * 0.15;

const FIELDS: Record<HalftoneField, Field> = {
  radial: (u, v, phase, _s, aspect) => {
    const d = Math.hypot((u - 0.5) * aspect, v - 0.5);
    return Math.max(0, 1 - d * (1.6 + 0.2 * Math.sin(phase * 2)));
  },
  // A lit hemisphere sitting on a gravel plain.
  dome: (u, v, phase, seed, aspect) => {
    const horizon = 0.7;
    const dx = ((u - 0.5) * aspect) / 0.62;
    const dy = (v - horizon) / 0.52;
    const rr = dx * dx + dy * dy;
    if (v < horizon && rr < 1) {
      const nz = Math.sqrt(1 - rr);
      // Light orbits slowly → the shading on the dome drifts.
      const lx = Math.cos(phase * 0.6 + 2.4);
      const l = { x: lx * 0.6, y: -0.6, z: 0.55 };
      const len = Math.hypot(l.x, l.y, l.z);
      const lambert = Math.max(0, (dx * l.x + dy * l.y + nz * l.z) / len);
      return 0.08 + 0.92 * lambert;
    }
    if (v >= horizon) {
      const g = fbm(u * 14 + phase * 0.4, v * 22, seed);
      return Math.max(0, (g - 0.35) * 1.6) * (0.5 + (v - horizon) * 1.6);
    }
    // Sky: faint vertical gradient.
    return Math.max(0, 0.3 - v * 0.62);
  },
  // Two travelling sine fronts interfering — a "weather wall".
  wave: (u, v, phase, _s, aspect) => {
    const a = Math.sin((u * aspect * 9 + v * 3) - phase * 3.2);
    const b = Math.sin((u * aspect * 2 - v * 11) + phase * 2.1);
    return 0.5 + 0.3 * a + 0.2 * b;
  },
  // Aerial plan of an unplanned district: a street grid of blocks (courtyards, parks,
  // subdivided plots, picked per block by hash) cut by a meandering river; pans slowly.
  district: (u, v, phase, seed, aspect) => {
    const X = u * aspect * 4.2 + phase * 0.18;
    const Y = v * 3.6;
    const riverY = 1.9 + 0.8 * Math.sin(X * 0.8 + 1.3);
    const dr = Math.abs(Y - riverY);
    if (dr < 0.2) return 0.04;
    if (dr < 0.27) return 0.95; // embankment
    const bx = Math.floor(X);
    const by = Math.floor(Y);
    const fx = X - bx;
    const fy = Y - by;
    if (fx < 0.09 || fy < 0.09) return 0.85; // streets
    const h = hash(bx, by, seed);
    if (h < 0.22) return 0.2 + 0.55 * fbm(X * 7, Y * 7, seed); // park
    if (h < 0.6) {
      const inner = fx > 0.3 && fx < 0.79 && fy > 0.3 && fy < 0.79;
      return inner ? 0.5 : 0.1; // courtyard block
    }
    const sx = (fx * 3) % 1;
    const sy = (fy * 2) % 1;
    return sx < 0.1 || sy < 0.1 ? 0.55 : 0.12 + 0.2 * h; // subdivided plots
  },
};
