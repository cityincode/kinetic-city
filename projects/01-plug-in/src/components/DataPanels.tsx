/**
 * The collage panels that are drawn from the planning-application dataset. They keep the
 * first cut's print language (dot screens, outlined inline lettering, typed fig. captions)
 * but every tone, bar and number comes from data/hk-records.json.
 */
import React, { useMemo } from "react";
import { interpolate, Sequence, useCurrentFrame } from "remotion";
import type { CycleSpec, HkDataset, HkRecord } from "../types";
import { cursorAt, isRejected, type Timeline } from "../timeline";
import { alpha, CAPTION_FONT, CJK_FONT, NUMERAL_FONT, PALETTE } from "../theme";
import { Halftone } from "./Halftone";
import { KineticWord } from "./KineticWord";
import { TypeOn } from "./TypeOn";
import { densityGrid } from "./RecordMap";
import { DECISION_LABEL } from "./Ledger";

// ---------------------------------------------------------------- fig. 01: density screen

/**
 * Halftone of where the applications are. Each landed record splats a Gaussian on a grid
 * over the study-area bbox; the dot screen samples it (contain-fit, north up), so the
 * harbour-front districts fill in to solid while the Peak stays dark. Site markers sit on top.
 */
export const DensityScreen: React.FC<{ width: number; height: number; tl: Timeline; ds: HkDataset; frame: number; color: string }> = ({
  width,
  height,
  tl,
  ds,
  frame,
  color,
}) => {
  const { bbox, origin } = ds.meta;
  const kx = 111320 * Math.cos((origin.lat * Math.PI) / 180);
  const ky = 110540;
  const x0 = (bbox.west - origin.lon) * kx;
  const x1 = (bbox.east - origin.lon) * kx;
  const y0 = (bbox.south - origin.lat) * ky;
  const y1 = (bbox.north - origin.lat) * ky;
  // Contain-fit with a little bleed: the bbox fills the panel height.
  const s = Math.min(width / (x1 - x0), (height * 1.0) / (y1 - y0));
  const mw = (x1 - x0) * s;
  const mh = (y1 - y0) * s;
  const ox = (width - mw) / 2;
  const oy = (height - mh) / 2;
  const gw = 48;
  const gh = Math.round((gw * mh) / mw);
  const peak = useMemo(() => densityGrid(tl, Infinity, gw, gh, x0, x1, y0, y1).max, [tl, gw, gh, x0, x1, y0, y1]);
  const grid = densityGrid(tl, frame, gw, gh, x0, x1, y0, y1).g;
  const toneFn = (u: number, v: number) => {
    // u, v are over the whole panel; map into the bbox rectangle.
    const mu = (u * width - ox) / mw;
    const mv = (v * height - oy) / mh;
    if (mu < 0 || mu > 1 || mv < 0 || mv > 1) return 0;
    const gx = mu * (gw - 1);
    const gy = mv * (gh - 1);
    const ix = Math.floor(gx);
    const iy = Math.floor(gy);
    const fx = gx - ix;
    const fy = gy - iy;
    const at = (a: number, b: number) => grid[Math.min(gh - 1, b) * gw + Math.min(gw - 1, a)] || 0;
    const d = at(ix, iy) * (1 - fx) * (1 - fy) + at(ix + 1, iy) * fx * (1 - fy) + at(ix, iy + 1) * (1 - fx) * fy + at(ix + 1, iy + 1) * fx * fy;
    return Math.min(1, Math.pow(d / peak, 0.5) * 1.45);
  };
  const marks: React.ReactElement[] = [];
  tl.records.forEach((r, i) => {
    const t = frame - tl.land[i];
    if (t < 0) return;
    const side = Math.max(4, Math.min(16, Math.sqrt(r.areaM2) * s * 1.2)) * interpolate(t, [0, 5], [2, 1], { extrapolateRight: "clamp" });
    const x = ox + (r.x - x0) * s;
    const y = oy + (y1 - r.y) * s;
    marks.push(
      isRejected(r) ? (
        <path key={i} d={`M${x - side / 2} ${y - side / 2}L${x + side / 2} ${y + side / 2}M${x + side / 2} ${y - side / 2}L${x - side / 2} ${y + side / 2}`} stroke={PALETTE.violet} strokeWidth={2.2} />
      ) : (
        <rect key={i} x={x - side / 2} y={y - side / 2} width={side} height={side} fill={PALETTE.night} stroke={PALETTE.cyan} strokeWidth={1.3} />
      ),
    );
  });
  return (
    <>
      <Halftone width={width} height={height} toneFn={toneFn} cell={10} angle={45} color={PALETTE.storm} maxRadius={1.1} />
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <g stroke={color} fill="none">
          {marks}
        </g>
        <rect x={ox} y={oy} width={mw} height={mh} fill="none" stroke={PALETTE.storm} strokeWidth={1} strokeDasharray="2 6" />
      </svg>
      <div style={{ position: "absolute", right: ox, bottom: 0, padding: "4px 8px", background: PALETTE.night, fontFamily: CAPTION_FONT, fontWeight: 600, fontSize: 13, color, letterSpacing: "0.08em" }}>
        N↑ HARBOUR · <span style={{ fontFamily: CJK_FONT }}>山頂</span> PEAK ↓
      </div>
    </>
  );
};

// ---------------------------------------------------------------- fig. 03: histogram screen

/**
 * One dot column per calendar year (angle-0 screen, pitch = column width), bar height ∝
 * applications that year, the refused share printed solid violet at the base and the approved
 * share as a mid-tone cyan screen above it. Bars grow as their year's records land.
 */
export const HistogramScreen: React.FC<{ width: number; height: number; tl: Timeline; frame: number; color: string }> = ({
  width,
  height,
  tl,
  frame,
  color,
}) => {
  const H = tl.histogram;
  const max = Math.max(...H.map((h) => h.count));
  const cell = width / H.length;
  const top = 0.22; // leave room for the caption
  const grow = H.map((h) => {
    const s = tl.slots.find((q) => q.year === h.year);
    return s ? interpolate(frame, [s.from, s.to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }) : 0;
  });
  // Same screen sampled three times (one colour each) so the dot grid stays registered.
  const sample = (u: number, v: number) => {
    if (u < 0 || u >= 1 || v > 1) return { up: 1, bar: 0, rej: 0 };
    const i = Math.floor(u * H.length);
    const up = (1 - v) / (1 - top); // 0 at the bottom edge, 1 at the top of the plot area
    return { up, bar: (H[i].count / max) * grow[i], rej: (H[i].rejected / max) * grow[i] };
  };
  const refusedTone = (u: number, v: number) => {
    const s = sample(u, v);
    return s.up < s.rej ? 1 : 0;
  };
  const approvedTone = (u: number, v: number) => {
    const s = sample(u, v);
    return s.up >= s.rej && s.up < s.bar ? 0.42 : 0;
  };
  const baseTone = (u: number, v: number) => {
    const s = sample(u, v);
    return s.up >= s.bar && s.up < 0.015 ? 0.2 : 0; // baseline
  };
  return (
    <>
      <Halftone width={width} height={height} toneFn={baseTone} cell={cell} angle={0} color={PALETTE.storm} maxRadius={1.12} />
      <Halftone width={width} height={height} toneFn={approvedTone} cell={cell} angle={0} color={PALETTE.cyan} maxRadius={1.12} />
      <Halftone width={width} height={height} toneFn={refusedTone} cell={cell} angle={0} color={PALETTE.violet} maxRadius={1.12} />
      <div style={{ position: "absolute", left: 10, right: 10, bottom: 6, display: "flex", justifyContent: "space-between", fontFamily: CAPTION_FONT, fontWeight: 600, fontSize: 13, color }}>
        {[H[0].year, H[H.length - 1].year].map((y) => (
          <span key={y} style={{ background: PALETTE.night, border: `1px solid ${PALETTE.storm}`, padding: "1px 5px" }}>
            {y}
          </span>
        ))}
      </div>
    </>
  );
};

// ---------------------------------------------------------------- fig. 04: the tally

/**
 * Outlined inline lettering counting the applications as they land (cyan: data), with the
 * refusals below in violet (extremes), struck through.
 */
export const TallyPanel: React.FC<{ width: number; height: number; tl: Timeline; frame: number; credit: string; from: number }> = ({
  width,
  height,
  tl,
  frame,
  credit,
  from,
}) => {
  const c = Math.floor(cursorAt(tl, frame));
  const landed = tl.records.slice(0, c);
  const refused = landed.filter(isRejected).length;
  const big = Math.min(height * 0.42, width * 0.26);
  const small = big * 0.44;
  const strike = interpolate(refused, [0, 1], [0, 1], { extrapolateRight: "clamp" });
  return (
    <div style={{ position: "absolute", left: width * 0.05, right: width * 0.04, top: height * 0.2, bottom: 0 }}>
      <Sequence from={from} layout="none">
        <div style={{ display: "flex", alignItems: "flex-end", gap: big * 0.12 }}>
          <div style={{ width: big * 2.05 }}>
            <KineticWord text={String(c).padStart(3, "0")} fontSize={big} mode="rise" stagger={2} align="flex-start" face={PALETTE.nightHi} line={PALETTE.cyan} fontFamily={NUMERAL_FONT} fontWeight={800} seed="tally" />
          </div>
          <div style={{ fontFamily: CAPTION_FONT, fontWeight: 600, fontSize: big * 0.16, letterSpacing: "0.08em", color: PALETTE.paper, lineHeight: 1.25, paddingBottom: big * 0.12 }}>
            PLANNING
            <br />
            APPLICATIONS
            <br />
            <span style={{ fontFamily: CJK_FONT }}>宗規劃申請</span>
          </div>
        </div>
        <div style={{ position: "relative", display: "inline-block", marginTop: big * 0.06 }}>
          <KineticWord
            text={`${String(refused).padStart(3, "0")} REFUSED`}
            fontSize={small}
            mode="rise"
            stagger={1}
            align="flex-start"
            face={PALETTE.nightHi}
            line={PALETTE.violet}
            fontWeight={800}
            tracking={0.04}
            seed="refused"
          />
          <div style={{ position: "absolute", left: -small * 0.1, top: "50%", height: Math.max(4, small * 0.09), width: `${strike * 104}%`, background: PALETTE.violet }} />
        </div>
      </Sequence>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 8, fontFamily: CAPTION_FONT, fontWeight: 500, fontSize: 12, letterSpacing: "0.08em", color: alpha(PALETTE.paper, 0.7), whiteSpace: "nowrap" }}>
        {credit}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------- cycling case-file captions

const pick = (ds: HkDataset, spec: CycleSpec): HkRecord[] => {
  const f = spec.filter;
  const all = ds.records;
  if (f === "R") return all.filter(isRejected);
  if (f === "approved") return all.filter((r) => !isRejected(r));
  if (f === "zh") return all.filter((r) => r.addressZh && r.address);
  if (f.startsWith("category:")) return all.filter((r) => r.category === f.slice(9));
  return all;
};

/** "A/H3/246 · 1996-07-12 · REJECTED\n8/F, Luen Shing Building, …\n香港…" */
export const caseFileText = (r: HkRecord) =>
  [`${r.id} · ${r.date} · ${DECISION_LABEL[r.decision] ?? r.decision} · ${r.category}`, r.address || r.addressZh, r.address ? r.addressZh : ""]
    .filter(Boolean)
    .join("\n");

/**
 * Fig. caption whose heading types once, then real case files type on one after another
 * (every `cycle.every` frames). Cases are sampled evenly through the filtered list so a
 * 12-second cut spans the decades.
 */
export const CaseFileCaption: React.FC<{
  heading: string;
  from: number;
  cps: number;
  cycle: CycleSpec;
  ds: HkDataset;
  fontSize: number;
  color: string;
  until: number;
}> = ({ heading, from, cps, cycle, ds, fontSize, color, until }) => {
  const frame = useCurrentFrame();
  const list = useMemo(() => pick(ds, cycle), [ds, cycle]);
  const start = from + Math.ceil(heading.length / cps) + 4;
  const slots = Math.max(1, Math.ceil((until - start) / cycle.every));
  const k = Math.max(0, Math.min(slots - 1, Math.floor((frame - start) / cycle.every)));
  const step = Math.max(1, Math.floor(list.length / slots));
  const r = list[((cycle.offset ?? 0) + k * step) % list.length];
  const font = `${CAPTION_FONT}, ${CJK_FONT}`;
  return (
    <div>
      <TypeOn text={heading} from={from} cps={cps} fontSize={fontSize} color={color} cursor={false} style={{ fontFamily: font }} />
      {frame >= start && r && (
        <TypeOn
          key={r.id + k}
          text={caseFileText(r)}
          from={start + k * cycle.every}
          cps={cps * 1.6}
          fontSize={fontSize * 0.82}
          color={isRejected(r) ? PALETTE.violet : color}
          strike={isRejected(r)}
          style={{ fontFamily: font, opacity: 0.92 }}
        />
      )}
    </div>
  );
};
