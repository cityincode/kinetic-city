import React, { useMemo } from "react";
import { AbsoluteFill, interpolate, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { Cell, RegisterProps } from "./types";
import { CJK_FONT, EASE, MONO_FONT, NUMERAL_FONT, PALETTE, SPRINGS, TITLE_TRACKING } from "./theme";
import { buildTimeline, fillTemplate } from "./timeline";
import { KineticWord } from "./components/KineticWord";
import { GridPanel } from "./components/GridPanel";
import { TypeOn } from "./components/TypeOn";
import { Wipe } from "./components/Wipe";
import { GridRules } from "./components/GridRules";
import { Ledger } from "./components/Ledger";
import { RecordMap } from "./components/RecordMap";
import { YearCounter } from "./components/YearCounter";

/**
 * Chapter 01 as a reading of Central → The Peak through its paperwork: every s.16
 * planning application decided there since 1976. The component owns no timings or
 * texts of its own: choreography comes from `data` (data/sequence.json), content and
 * rhythm from `records` (data/hk-records.json) via buildTimeline().
 */
export const RegisterSequence: React.FC<RegisterProps> = ({ data, records, layout }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const L = data.layouts[layout];
  const cw = L.width / L.cols;
  const ch = L.height / L.rows;
  const rect = (c: Cell) => ({ x: c.col * cw, y: c.row * ch, w: c.w * cw, h: c.h * ch });
  const tl = useMemo(() => buildTimeline(records, data.ledger.from, data.ledger.to), [records, data.ledger.from, data.ledger.to]);
  const { climax } = data;
  const freezeAt = data.ledger.to;

  // Climax hit: a small scale punch on the whole sheet when the tally lands.
  const hit = frame - (climax.from + 8);
  const punch = hit >= 0 ? 1 + 0.018 * (1 - spring({ frame: hit, fps, config: SPRINGS.slam })) : 1;

  const H = rect(L.header);
  const Lg = rect(L.ledger);
  const M = rect(L.map);
  const Y = rect(L.years);
  const B = rect(L.band);
  const credit = `${records.meta.credit} · RETRIEVED ${records.meta.retrieved} · ${records.summary.count} RECORDS`;

  return (
    <AbsoluteFill style={{ background: PALETTE.night, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${punch})` }}>
        <GridRules width={L.width} height={L.height} cols={L.cols} rows={L.rows} from={data.rules.from} duration={data.rules.duration} />

        {/* ---------------- register ---------------- */}
        <GridPanel {...Lg} from={L.ledger.from} dir={L.ledger.dir} background={PALETTE.night} rule={PALETTE.storm}>
          <Ledger
            width={Lg.w}
            height={Lg.h}
            tl={tl}
            frame={frame}
            rowHeight={L.ledger.rowHeight}
            fontSize={L.ledger.fontSize}
            columns={L.ledger.columns}
            cps={data.ledger.cps}
            freezeAt={freezeAt}
          />
        </GridPanel>

        {/* ---------------- plan of the applications ---------------- */}
        <GridPanel {...M} from={L.map.from} dir={L.map.dir} background={PALETTE.nightLo} rule={PALETTE.storm}>
          <RecordMap width={M.w} height={M.h} tl={tl} ds={records} frame={frame} freezeAt={freezeAt} />
        </GridPanel>

        {/* ---------------- year clock + histogram ---------------- */}
        <GridPanel {...Y} from={L.years.from} dir={L.years.dir} background={PALETTE.night} rule={PALETTE.storm}>
          <YearCounter width={Y.w} height={Y.h} tl={tl} frame={frame} yearSize={L.years.yearSize} freezeAt={freezeAt} credit={credit} />
        </GridPanel>

        {/* ---------------- header strip ---------------- */}
        <GridPanel {...H} from={L.header.from} dir={L.header.dir} background={PALETTE.nightHi} rule={PALETTE.storm} duration={18}>
          <AbsoluteFill style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: `0 ${H.h * 0.4}px` }}>
            <TypeOn
              text={L.shortHeader ? data.header.short : data.header.left.text}
              from={data.header.left.from}
              cps={data.header.left.cps}
              fontSize={H.h * 0.3}
              color={PALETTE.paper}
              style={{ fontFamily: `${MONO_FONT}, ${CJK_FONT}`, letterSpacing: "0.06em", overflow: "hidden" }}
            />
            {layout === "landscape" && (
              <div style={{ fontFamily: MONO_FONT, fontWeight: 600, fontSize: H.h * 0.3, letterSpacing: `${TITLE_TRACKING}em`, color: PALETTE.magenta, whiteSpace: "nowrap" }}>
                {data.header.right}
              </div>
            )}
          </AbsoluteFill>
        </GridPanel>

        {/* ---------------- climax: the tally ---------------- */}
        <div style={{ position: "absolute", left: B.x, top: B.y, width: B.w, height: B.h, overflow: "hidden" }}>
          <Wipe from={climax.from} duration={12} dir="up" kind="cover" slats={4} slatStagger={2} color={PALETTE.nightLo} />
          {/* magenta hairline drawn across the top edge of the band */}
          <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: 3 }}>
            <Wipe from={climax.from + 4} duration={14} dir="right" kind="cover" color={PALETTE.magenta} />
          </div>
          <Sequence from={climax.from + 8} layout="none">
            <Tally B={B} titleSize={L.band.titleSize} lineSize={L.band.lineSize} data={data} records={records} />
          </Sequence>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Night band: "544 APPLICATIONS" rises as a magenta sign, "149 REFUSED" in violet is struck through, footnotes type on. */
const Tally: React.FC<{
  B: { w: number; h: number };
  titleSize: number;
  lineSize: number;
  data: RegisterProps["data"];
  records: RegisterProps["records"];
}> = ({ B, titleSize, lineSize, data, records }) => {
  const frame = useCurrentFrame();
  const c = data.climax;
  const pad = titleSize * 0.22;
  const strikeP = interpolate(frame, [14, 26], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
  const strikeText = fillTemplate(c.strike, records);
  // JetBrains Mono is ~1.35x wider than the condensed face the band was laid out for: fit the
  // title to the band width (advance 0.6em + tracking per glyph) so the layout is unchanged.
  const titleText = fillTemplate(c.title, records);
  const fit = Math.min(titleSize, (B.w - pad * 2.8) / (titleText.length * (0.6 + 0.02) + 0.1));
  const strikeSize = fit * 0.62;
  return (
    <AbsoluteFill style={{ padding: `${pad * 0.9}px ${pad * 1.4}px`, justifyContent: "flex-start" }}>
      <KineticWord
        text={titleText}
        fontSize={fit}
        mode={c.mode}
        stagger={1}
        variant="solid"
        fontFamily={NUMERAL_FONT}
        fontWeight={800}
        face={PALETTE.magenta}
        align="flex-start"
        tracking={0.01}
      />
      <div style={{ position: "relative", alignSelf: "flex-start", marginTop: titleSize * 0.02 }}>
        <Sequence from={6} layout="none">
          <KineticWord
            text={strikeText}
            fontSize={strikeSize}
            mode="rise"
            stagger={1}
            variant="solid"
            fontFamily={NUMERAL_FONT}
            fontWeight={800}
            face={PALETTE.violet}
            align="flex-start"
            tracking={0.02}
          />
        </Sequence>
        <div
          style={{
            position: "absolute",
            left: -strikeSize * 0.08,
            top: "52%",
            height: Math.max(4, strikeSize * 0.075),
            width: `calc(${strikeP * 100}% + ${strikeSize * 0.16 * strikeP}px)`,
            background: PALETTE.paper,
          }}
        />
      </div>
      <div style={{ marginTop: lineSize * 0.6 }}>
        {c.lines.map((l, i) => (
          <TypeOn
            key={i}
            text={fillTemplate(l, records)}
            from={16 + i * 8}
            cps={2.5}
            fontSize={lineSize}
            color={PALETTE.paper}
            style={{ fontFamily: `${MONO_FONT}, ${CJK_FONT}`, fontWeight: 600, letterSpacing: `${TITLE_TRACKING}em` }}
          />
        ))}
      </div>
    </AbsoluteFill>
  );
};
