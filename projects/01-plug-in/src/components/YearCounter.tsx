import React from "react";
import { interpolate } from "remotion";
import { slotAt, type Timeline, type YearSlot } from "../timeline";
import { alpha, CJK_FONT, EASE, MONO_FONT, NUMERAL_FONT, PALETTE } from "../theme";

/**
 * The numerals were sized for a condensed grotesk; JetBrains Mono digits are ~1.3x wider,
 * so they are drawn at this fraction of `yearSize` to keep the same footprint in the layout.
 */
const MONO_SCALE = 0.78;

export interface YearCounterProps {
  width: number;
  height: number;
  tl: Timeline;
  frame: number;
  yearSize: number;
  /** Stop advancing after this frame. */
  freezeAt?: number;
  /** Small credit line along the bottom edge. */
  credit: string;
}

/**
 * The clock of the piece. A big year (odometer: changed digits roll up in 3 frames;
 * a year where >40% of applications were refused prints in violet), the year's count and refusals,
 * and a histogram with one bar per calendar year, gap years stay empty on purpose.
 * Bars are stacked: refused (violet) at the base, approved (storm) above; the current year is cyan.
 */
export const YearCounter: React.FC<YearCounterProps> = ({ width, height, tl, frame, yearSize, freezeAt, credit }) => {
  const f = freezeAt === undefined ? frame : Math.min(frame, freezeAt);
  const slot = slotAt(tl, f);
  const started = f >= tl.slots[0].from;
  const pad = Math.round(width * 0.035);
  const histH = height * 0.3;
  const histTop = height - histH - 46;
  const maxCount = Math.max(...tl.histogram.map((h) => h.count));
  const bw = (width - pad * 2) / tl.histogram.length;
  const info: React.CSSProperties = { fontFamily: `${MONO_FONT}, ${CJK_FONT}`, fontWeight: 500, color: PALETTE.paper, letterSpacing: "0.06em" };
  const progressIn = (year: number) => {
    const s = tl.slots.find((q) => q.year === year);
    if (!s) return f >= tl.slots[0].from && year < slot.year ? 1 : 0;
    return interpolate(f, [s.from, s.to], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  };

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      {/* big year: a split-flap / odometer, only the digits that change roll */}
      <div style={{ position: "absolute", left: pad, top: height * 0.04, height: yearSize * 1.05, width: width * 0.62, overflow: "hidden" }}>
        {started && <Odometer slot={slot} prev={tl.slots[tl.slots.indexOf(slot) - 1]} f={f} size={yearSize} />}
      </div>
      {started && (
        <div style={{ position: "absolute", right: pad, top: height * 0.1, textAlign: "right", ...info }}>
          <div style={{ fontFamily: NUMERAL_FONT, fontWeight: 800, fontSize: yearSize * 0.42 * MONO_SCALE, lineHeight: 1, color: PALETTE.cyan }}>{slot.count}</div>
          <div style={{ fontSize: 15 }}>APPLICATIONS 宗申請</div>
          <div style={{ fontFamily: NUMERAL_FONT, fontWeight: 800, fontSize: yearSize * 0.26 * MONO_SCALE, lineHeight: 1.1, color: PALETTE.violet, marginTop: 6 }}>{slot.rejected}</div>
          <div style={{ fontSize: 15, color: PALETTE.violet }}>REFUSED 拒絕</div>
        </div>
      )}
      {/* histogram */}
      <svg width={width} height={height} style={{ position: "absolute", inset: 0 }}>
        <line x1={pad} x2={width - pad} y1={histTop + histH} y2={histTop + histH} stroke={PALETTE.paper} strokeWidth={1.5} />
        {tl.histogram.map((h, i) => {
          const p = progressIn(h.year);
          const x = pad + i * bw;
          const full = (h.count / maxCount) * histH;
          const rej = (h.rejected / maxCount) * histH;
          const cur = started && h.year === slot.year;
          return (
            <g key={h.year}>
              <line x1={x + bw / 2} x2={x + bw / 2} y1={histTop + histH} y2={histTop + histH + 5} stroke={PALETTE.storm} strokeWidth={1} />
              {p > 0 && h.count > 0 && (
                <>
                  <rect x={x + 1} width={bw - 2} y={histTop + histH - full * p} height={full * p} fill={cur ? PALETTE.cyan : PALETTE.stormHi} />
                  <rect x={x + 1} width={bw - 2} y={histTop + histH - rej * p} height={rej * p} fill={PALETTE.violet} />
                </>
              )}
            </g>
          );
        })}
      </svg>
      {tl.histogram
        .filter((h, i) => i === 0 || h.year % 10 === 0 || i === tl.histogram.length - 1)
        .map((h) => (
          <div
            key={h.year}
            style={{
              position: "absolute",
              left: pad + (h.year - tl.histogram[0].year) * bw + bw / 2 - 30,
              width: 60,
              textAlign: "center",
              top: histTop + histH + 6,
              fontSize: 12,
              ...info,
            }}
          >
            {h.year}
          </div>
        ))}
      <div
        style={{
          position: "absolute",
          left: pad,
          right: pad,
          bottom: 4,
          fontFamily: MONO_FONT,
          fontSize: 11,
          letterSpacing: "0.08em",
          color: alpha(PALETTE.paper, 0.7),
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        {credit}
      </div>
    </div>
  );
};

/** Four-digit roller. Each digit that differs from the previous slot's year rolls up. */
const Odometer: React.FC<{ slot: YearSlot; prev?: YearSlot; f: number; size: number }> = ({ slot, prev, f, size }) => {
  const cur = String(slot.year);
  const old = prev ? String(prev.year) : cur;
  const e = interpolate(f - slot.from, [0, 3], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const color = slot.rejected / slot.count > 0.4 ? PALETTE.violet : PALETTE.paper;
  return (
    <div style={{ display: "flex", fontFamily: NUMERAL_FONT, fontWeight: 800, fontSize: size * MONO_SCALE, lineHeight: 1.05, color }}>
      {cur.split("").map((d, i) => {
        const changed = d !== old[i];
        return (
          <span key={i} style={{ position: "relative", display: "inline-block", overflow: "hidden", height: "1.05em" }}>
            <span style={{ display: "block", transform: `translateY(${changed ? (1 - e) * 100 : 0}%)` }}>{d}</span>
            {changed && e < 1 && (
              <span style={{ position: "absolute", left: 0, top: 0, transform: `translateY(${-e * 100}%)`, color: PALETTE.storm }}>{old[i]}</span>
            )}
          </span>
        );
      })}
    </div>
  );
};
