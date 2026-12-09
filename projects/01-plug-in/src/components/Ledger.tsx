import React from "react";
import { interpolate } from "remotion";
import type { HkRecord } from "../types";
import { cursorAt, isRejected, type Timeline } from "../timeline";
import { alpha, CJK_FONT, EASE, MONO_FONT, PALETTE } from "../theme";
import { Stamp } from "./Stamp";

export interface LedgerProps {
  width: number;
  height: number;
  tl: Timeline;
  frame: number;
  rowHeight: number;
  fontSize: number;
  /** `full`: date · case · site · use · decision. `compact`: date · site · decision. */
  columns: "full" | "compact";
  /** Characters per frame for the address typewriter. */
  cps: number;
  /** Stop advancing after this frame (the register "freezes" at the climax). */
  freezeAt?: number;
}

export const DECISION_LABEL: Record<string, string> = {
  A: "APPROVED",
  AC: "APPROVED+COND",
  AX: "TEMP. APPROVED",
  AM: "TEMP. APPROVED",
  PAC: "PART APPROVED",
  R: "REJECTED",
  P: "PENDING",
};

/**
 * The register: one row per planning application, printed bottom-up in decision-date
 * order. Its scroll position is `cursorAt(frame)`: the continuous landed-record count,
 * so the page runs fast through busy years and crawls through quiet ones.
 *
 * Row anatomy (local time t = frame − landing frame):
 *   t ≥ 0   date + case number print instantly, address types on at `cps`
 *   t ≥ 2   use category stamp hits
 *   t ≥ 4   decision stamp hits (violet block for REJECTED)
 *   t 5–13  rejected rows get an violet strike-through drawn left → right
 *   t ≥ 13  if the refusal was overturned on s.17 review, a cyan "→AC" tag is pinned on
 */
export const Ledger: React.FC<LedgerProps> = ({ width, height, tl, frame, rowHeight, fontSize, columns, cps, freezeAt }) => {
  const f = freezeAt === undefined ? frame : Math.min(frame, freezeAt);
  const c = cursorAt(tl, f);
  const pad = Math.round(fontSize * 1.4);
  const headH = Math.round(rowHeight * 1.1);
  const bodyTop = headH;
  const bodyH = height - headH;
  const visible = Math.ceil(bodyH / rowHeight) + 1;
  const newest = Math.floor(c) - 1;
  const cols = columnWidths(width - pad * 2, fontSize, columns);

  const rows: React.ReactElement[] = [];
  for (let i = Math.max(0, newest - visible); i <= newest; i++) {
    const y = bodyH - (c - i) * rowHeight - rowHeight * 0.15;
    if (y < -rowHeight) continue;
    rows.push(
      <Row
        key={tl.records[i].id + i}
        r={tl.records[i]}
        t={frame - tl.land[i]}
        y={y}
        h={rowHeight}
        fontSize={fontSize}
        cols={cols}
        cps={cps}
        isNewest={i === newest}
        pad={pad}
        width={width}
      />,
    );
  }

  const label: React.CSSProperties = { fontFamily: `${MONO_FONT}, ${CJK_FONT}`, fontWeight: 500, fontSize: fontSize * 0.72, letterSpacing: "0.12em" };
  return (
    <div style={{ position: "absolute", inset: 0, color: PALETTE.paper }}>
      {/* column heads */}
      <div
        style={{
          position: "absolute",
          left: pad,
          right: pad,
          top: 0,
          height: headH,
          display: "flex",
          alignItems: "flex-end",
          paddingBottom: fontSize * 0.45,
          borderBottom: `2px solid ${PALETTE.paper}`,
          ...label,
        }}
      >
        {cols.map((col) => (
          <div key={col.key} style={{ width: col.w, flex: col.w ? undefined : 1 }}>
            {col.head}
          </div>
        ))}
      </div>
      {/* body: rows fade out toward the top edge like paper feeding out of a printer */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: bodyTop,
          height: bodyH,
          overflow: "hidden",
          WebkitMaskImage: "linear-gradient(to bottom, transparent 0%, black 22%, black 100%)",
        }}
      >
        {rows}
      </div>
    </div>
  );
};

type Col = { key: string; head: string; w: number };
const columnWidths = (inner: number, fs: number, mode: "full" | "compact"): Col[] => {
  const ch = fs * 0.6; // JetBrains Mono advance = 0.6em
  if (mode === "compact")
    return [
      { key: "date", head: "DATE 日期", w: ch * 11.5 },
      { key: "site", head: "SITE 地點", w: 0 },
      { key: "dec", head: "DECISION 決定", w: ch * 16 },
    ];
  return [
    { key: "date", head: "DATE 日期", w: ch * 11.5 },
    { key: "case", head: "CASE 個案編號", w: ch * 13 },
    { key: "site", head: "SITE 地點", w: 0 },
    { key: "use", head: "USE 用途", w: ch * 14 },
    { key: "dec", head: "DECISION 決定", w: ch * 16.5 },
  ];
};

const Row: React.FC<{
  r: HkRecord;
  t: number;
  y: number;
  h: number;
  fontSize: number;
  cols: Col[];
  cps: number;
  isNewest: boolean;
  pad: number;
  width: number;
}> = ({ r, t, y, h, fontSize, cols, cps, isNewest, pad, width }) => {
  const rej = isRejected(r);
  const addrShown = Math.min(r.address.length, Math.floor(Math.max(0, t) * cps));
  const zhOn = r.addressZh && addrShown >= r.address.length;
  const strike = rej
    ? interpolate(t, [5, 13], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" })
    : 0;
  const overturned = rej && r.final && r.final !== "R";
  const stampFs = fontSize * 0.68;
  const twoLine = Boolean(zhOn);

  const cell = (col: Col): React.ReactNode => {
    switch (col.key) {
      case "date":
        return <span style={{ fontWeight: 500 }}>{r.date}</span>;
      case "case":
        return <span style={{ fontWeight: 600 }}>{r.id}</span>;
      case "site":
        return (
          <div style={{ overflow: "hidden", whiteSpace: "nowrap", paddingRight: fontSize }}>
            <div style={{ overflow: "hidden", textOverflow: "clip" }}>{r.address.slice(0, addrShown)}</div>
            {zhOn && (
              <div style={{ fontFamily: CJK_FONT, fontWeight: 500, fontSize: fontSize * 0.74, lineHeight: 1.15, opacity: 0.78 }}>
                {r.addressZh}
              </div>
            )}
          </div>
        );
      case "use":
        return <Stamp text={r.category} t={t - 2} fontSize={stampFs} color={PALETTE.stormHi} seed={r.id + "u"} />;
      case "dec":
        return (
          <span style={{ display: "inline-flex", gap: fontSize * 0.4, alignItems: "center" }}>
            <Stamp
              text={DECISION_LABEL[r.decision] ?? r.decision}
              t={t - 4}
              fontSize={stampFs}
              filled={rej}
              color={rej ? PALETTE.violet : PALETTE.paper}
              seed={r.id + "d"}
            />
            {overturned && (
              <Stamp text={`→${r.final}`} t={t - 13} fontSize={stampFs * 0.9} filled color={PALETTE.cyan} paper={PALETTE.night} seed={r.id + "o"} />
            )}
          </span>
        );
    }
    return null;
  };

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        width,
        top: y,
        height: h,
        display: "flex",
        alignItems: "center",
        padding: `0 ${pad}px`,
        fontFamily: `${MONO_FONT}, ${CJK_FONT}`,
        fontSize,
        lineHeight: twoLine ? 1.12 : 1.2,
        borderBottom: `1px solid ${alpha(PALETTE.storm, 0.45)}`,
        background: isNewest ? alpha(PALETTE.cyan, 0.16) : undefined,
      }}
    >
      {isNewest && <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: pad * 0.45, background: PALETTE.cyan }} />}
      {cols.map((col) => (
        <div key={col.key} style={{ width: col.w || undefined, flex: col.w ? undefined : 1, minWidth: 0 }}>
          {cell(col)}
        </div>
      ))}
      {strike > 0 && (
        <div
          style={{
            position: "absolute",
            left: pad * 0.6,
            top: h / 2 - 1.5,
            height: 3,
            width: (width - pad * 1.2) * strike,
            background: PALETTE.violet,
          }}
        />
      )}
    </div>
  );
};
