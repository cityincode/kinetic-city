import React, { useMemo } from "react";
import { interpolate } from "remotion";
import type { HkDataset } from "../types";
import { isRejected, type Timeline } from "../timeline";
import { CJK_FONT, EASE, MONO_FONT, PALETTE } from "../theme";
import { Halftone } from "./Halftone";

export interface RecordMapProps {
  width: number;
  height: number;
  tl: Timeline;
  ds: HkDataset;
  frame: number;
  /** Stop adding records after this frame. */
  freezeAt?: number;
}

const G = 56; // density grid resolution (cells across the longer side)

/**
 * Plan of the study area drawn only from the applications themselves, no basemap.
 * Each record is a square at its site centroid, side ∝ √(site area); approvals are cyan outlines, refusals violet.
 * Underneath, a halftone screens the kernel density of every application landed so far,
 * so the harbour-front districts fill into a solid tone while the Peak stays night.
 */
export const RecordMap: React.FC<RecordMapProps> = ({ width, height, tl, ds, frame, freezeAt }) => {
  const f = freezeAt === undefined ? frame : Math.min(frame, freezeAt);
  const { bbox, origin } = ds.meta;
  const kx = 111320 * Math.cos((origin.lat * Math.PI) / 180);
  const ky = 110540;
  const x0 = (bbox.west - origin.lon) * kx;
  const x1 = (bbox.east - origin.lon) * kx;
  const y0 = (bbox.south - origin.lat) * ky;
  const y1 = (bbox.north - origin.lat) * ky;
  const pad = 46;
  const s = Math.min((width - pad * 2) / (x1 - x0), (height - pad * 2) / (y1 - y0)); // px per metre
  const mw = (x1 - x0) * s;
  const mh = (y1 - y0) * s;
  const ox = (width - mw) / 2;
  const oy = (height - mh) / 2;
  const px = (x: number) => ox + (x - x0) * s;
  const py = (y: number) => oy + (y1 - y) * s; // north up

  // --- density grid: Gaussian splat (σ ≈ 1.2 cells) of each landed record, fading in over 10 frames
  const gw = G;
  const gh = Math.round((G * mh) / mw);
  const peak = useMemo(() => densityGrid(tl, Infinity, gw, gh, x0, x1, y0, y1).max, [tl, gw, gh, x0, x1, y0, y1]);
  const grid = densityGrid(tl, f, gw, gh, x0, x1, y0, y1).g;
  const toneFn = (u: number, v: number) => {
    const gx = u * (gw - 1);
    const gy = v * (gh - 1);
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const at = (a: number, b: number) => grid[Math.min(gh - 1, b) * gw + Math.min(gw - 1, a)] || 0;
    const d = at(ix, iy) * (1 - fx) * (1 - fy) + at(ix + 1, iy) * fx * (1 - fy) + at(ix, iy + 1) * (1 - fx) * fy + at(ix + 1, iy + 1) * fx * fy;
    return Math.pow(d / peak, 0.55) * 0.95;
  };

  // --- marks
  const marks: React.ReactElement[] = [];
  const pulses: React.ReactElement[] = [];
  let latest = -1;
  tl.records.forEach((r, i) => {
    const t = f - tl.land[i];
    if (t < 0) return;
    latest = i;
    const side = Math.max(5, Math.min(24, Math.sqrt(r.areaM2) * s * 1.2));
    const pop = interpolate(t, [0, 5], [2.2, 1], { easing: EASE.out, extrapolateRight: "clamp" });
    const rej = isRejected(r);
    const sz = side * pop;
    marks.push(
      <rect
        key={r.id + i}
        x={px(r.x) - sz / 2}
        y={py(r.y) - sz / 2}
        width={sz}
        height={sz}
        fill={rej ? PALETTE.violet : PALETTE.night}
        stroke={rej ? PALETTE.violet : PALETTE.cyan}
        strokeWidth={1.4}
      />,
    );
    if (t < 16) {
      const p = t / 16;
      pulses.push(
        <circle
          key={"p" + i}
          cx={px(r.x)}
          cy={py(r.y)}
          r={8 + p * 46}
          fill="none"
          stroke={rej ? PALETTE.violet : PALETTE.cyan}
          strokeWidth={2}
          opacity={1 - p}
        />,
      );
    }
  });

  const label: React.CSSProperties = {
    position: "absolute",
    fontFamily: `${MONO_FONT}, ${CJK_FONT}`,
    fontSize: 13,
    fontWeight: 500,
    letterSpacing: "0.1em",
    color: PALETTE.paper,
    whiteSpace: "nowrap",
  };
  const cur = latest >= 0 ? tl.records[latest] : null;
  const scaleM = 500;

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <div style={{ position: "absolute", left: ox, top: oy, width: mw, height: mh }}>
        <Halftone width={mw} height={mh} toneFn={toneFn} cell={9} angle={45} color={PALETTE.storm} maxRadius={1.15} />
      </div>
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <rect x={ox} y={oy} width={mw} height={mh} fill="none" stroke={PALETTE.storm} strokeWidth={1} strokeDasharray="2 5" />
        {cur && (
          <g stroke={PALETTE.cyan} strokeWidth={1} opacity={0.7}>
            <line x1={ox} x2={ox + mw} y1={py(cur.y)} y2={py(cur.y)} />
            <line y1={oy} y2={oy + mh} x1={px(cur.x)} x2={px(cur.x)} />
          </g>
        )}
        {marks}
        {pulses}
        {/* scale bar */}
        <g stroke={PALETTE.paper} strokeWidth={2}>
          <line x1={ox + mw - scaleM * s} x2={ox + mw} y1={oy + mh + 18} y2={oy + mh + 18} />
          <line x1={ox + mw - scaleM * s} x2={ox + mw - scaleM * s} y1={oy + mh + 13} y2={oy + mh + 23} />
          <line x1={ox + mw} x2={ox + mw} y1={oy + mh + 13} y2={oy + mh + 23} />
        </g>
      </svg>
      <div style={{ ...label, left: ox, top: oy - 24 }}>N↑ HARBOUR · {bbox.north.toFixed(3)}°N</div>
      <div style={{ ...label, left: ox, top: oy + mh + 10 }}>THE PEAK 山頂 · {bbox.south.toFixed(3)}°N</div>
      <div style={{ ...label, left: ox + mw - scaleM * s - 70, top: oy + mh + 10 }}>{scaleM} m</div>
      {cur && (
        <div
          style={{
            ...label,
            left: Math.min(px(cur.x) + 10, ox + mw - 250),
            top: Math.max(oy + 4, py(cur.y) - 26),
            background: PALETTE.night,
            color: PALETTE.cyan,
            border: `1px solid ${PALETTE.cyanLo}`,
            padding: "2px 6px",
            fontSize: 14,
          }}
        >
          {cur.id} · {cur.plan}
        </div>
      )}
    </div>
  );
};

/** Gaussian splat of landed records onto a gw×gh grid (row-major, v=0 is north). */
export function densityGrid(tl: Timeline, frame: number, gw: number, gh: number, x0: number, x1: number, y0: number, y1: number) {
  const g = new Float32Array(gw * gh);
  const sigma = 1.2;
  const R = 3;
  tl.records.forEach((r, i) => {
    const t = frame - tl.land[i];
    if (t < 0) return;
    const w = Math.min(1, t / 10);
    const cx = ((r.x - x0) / (x1 - x0)) * (gw - 1);
    const cy = ((y1 - r.y) / (y1 - y0)) * (gh - 1);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const ix = Math.round(cx) + dx;
        const iy = Math.round(cy) + dy;
        if (ix < 0 || iy < 0 || ix >= gw || iy >= gh) continue;
        const d2 = (ix - cx) ** 2 + (iy - cy) ** 2;
        g[iy * gw + ix] += w * Math.exp(-d2 / (2 * sigma * sigma));
      }
  });
  let max = 0;
  for (const v of g) max = Math.max(max, v);
  return { g, max: max || 1 };
}
