import React, { useMemo } from "react";
import { AbsoluteFill, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { HkDataset, PanelSpec, SequenceData, TitleSequenceProps } from "./types";
import { buildTimeline, cursorAt, fillTemplate, type Timeline } from "./timeline";
import { CaseFileCaption, DensityScreen, HistogramScreen, TallyPanel } from "./components/DataPanels";
import { CAPTION_FONT, CJK_FONT, PALETTE, SPRINGS, TITLE_TRACKING } from "./theme";
import { KineticWord } from "./components/KineticWord";
import { GridPanel } from "./components/GridPanel";
import { TypeOn } from "./components/TypeOn";
import { Wipe } from "./components/Wipe";
import { Lattice } from "./components/Lattice";
import { PerspectiveFloor } from "./components/PerspectiveFloor";
import { GridRules } from "./components/GridRules";
import { ChapterIndex } from "./components/ChapterIndex";

/**
 * The whole title sequence. It owns no timings of its own: every frame number comes
 * from `data` (data/sequence.json) and every rectangle from `data.layouts[layout]`,
 * so the same component renders the 16:9 and the 4:5 cut.
 */
export const TitleSequence: React.FC<TitleSequenceProps> = ({ data, records, layout }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const L = data.layouts[layout];
  const cw = L.width / L.cols;
  const ch = L.height / L.rows;
  const { title, subtitle, index, climax } = data.segments;
  // The 544 records land between records.from and records.to (equal frames per year, so the
  // busy early-1990s pour in and the 2020s trickle); it drives density, histogram, tally, floor.
  const tl = useMemo(() => buildTimeline(records, data.records.from, data.records.to), [records, data.records.from, data.records.to]);
  const fill = (s: string) => fillTemplate(s, records);

  // Climax hit: 2-frame full inversion of the collage + a scale punch on the frame.
  const hit = frame - (climax.from + 6);
  const invert = hit >= 0 && hit < 2;
  const punch = frame >= climax.from ? 1 + 0.025 * (1 - spring({ frame: hit, fps, config: SPRINGS.slam })) : 1;

  // Which chapter is highlighted in the index panel.
  const idx = Math.floor((frame - index.from) / index.step);
  const inIndex = idx >= 0 && idx < index.items.length;
  const atClimax = frame >= climax.from;
  const active = atClimax ? 0 : inIndex ? idx : -1;

  const band = L.band;
  const bx = band.col * cw;
  const by = band.row * ch;
  const bw = band.w * cw;
  const bh = band.h * ch;
  const labelSize = Math.round(ch * 0.13);
  // Band words are sized in the JSON for the old display face; the mono house face is wider,
  // so cap each word at the size that fits the band (0.6em advance + house tracking per glyph).
  const fit = (text: string, size: number) => Math.min(size, (bw * 0.94) / (Array.from(text).length * (0.6 + TITLE_TRACKING) + 0.15));

  return (
    <AbsoluteFill style={{ background: PALETTE.night, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${punch})` }}>
        {/* Construction grid sits UNDER the panels: visible while the collage assembles. */}
        <GridRules width={L.width} height={L.height} cols={L.cols} rows={L.rows} from={data.rules.from} duration={data.rules.duration} />
        {/* invert + 180° hue turn = lightness flips but hues stay on-palette (cyan stays cyan, violet violet) */}
        <AbsoluteFill style={{ filter: invert ? "invert(1) hue-rotate(180deg)" : undefined }}>
          {L.panels.map((p) => (
            <Panel key={p.id} spec={p} cw={cw} ch={ch} frame={frame} data={data} active={active} lit={atClimax && !invert} tl={tl} ds={records} fill={fill} />
          ))}
        </AbsoluteFill>

        {/* ---------------- Title band ---------------- */}
        <GridPanel x={bx} y={by} w={bw} h={bh} from={2} dir="right" duration={26} rule={atClimax ? PALETTE.magenta : PALETTE.paper}>
          <Sequence durationInFrames={subtitle.from} layout="none">
            <BandLabel right="SEQ. 01 · 中環至山頂" size={labelSize} t={{ ...data.bandCaption, text: fill(data.bandCaption.text) }} />
          </Sequence>

          <Sequence from={title.from} durationInFrames={title.duration}>
            <Centered>
              <KineticWord text={title.text} fontSize={fit(title.text, band.titleSize)} mode={title.mode} stagger={title.stagger} exitAt={title.exit} tracking={TITLE_TRACKING} {...TUBE} seed="title" />
            </Centered>
          </Sequence>

          <Sequence from={subtitle.from} durationInFrames={subtitle.duration}>
            <Centered>
              <KineticWord
                text={subtitle.text}
                fontSize={fit(subtitle.text, band.subtitleSize)}
                mode={subtitle.mode}
                stagger={subtitle.stagger}
                exitAt={subtitle.exit}
                tracking={TITLE_TRACKING}
                {...TUBE}
                seed="sub"
              />
            </Centered>
          </Sequence>
          <Wipe from={subtitle.from - 8} duration={16} dir="right" slats={3} color={PALETTE.storm} />

          {index.items.map((item, n) => (
            <Sequence key={item.no} from={index.from + n * index.step} durationInFrames={index.step}>
              <Centered>
                <KineticWord text={item.title} fontSize={fit(item.title, band.indexSize)} mode={index.mode} stagger={1} tracking={TITLE_TRACKING} {...TUBE} seed={item.title} />
              </Centered>
              <IndexLabel no={item.no} total={index.items.length} size={labelSize} />
            </Sequence>
          ))}
          <Wipe from={index.from - 6} duration={12} dir="down" slats={6} slatStagger={1} color={PALETTE.storm} />

          {/* Climax: the band drops to deep night and the title slams back in as a lit magenta sign. */}
          <Wipe from={climax.from - 2} duration={10} dir="right" kind="cover" slats={2} slatStagger={2} color={PALETTE.nightLo} />
          <Sequence from={climax.from + 4}>
            <Centered>
              <KineticWord text={climax.text} fontSize={fit(climax.text, band.titleSize)} mode={climax.mode} stagger={climax.stagger} tracking={TITLE_TRACKING} {...LIT} seed="climax" />
            </Centered>
            <BandLabel
              right="CH. 01 / PLUG-IN"
              size={labelSize}
              t={{ text: fill(climax.tagline), from: 8, cps: 1.6 }}
              color={PALETTE.paper}
            />
          </Sequence>
        </GridPanel>

      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Unlit sign: night letters drawn by a paper hairline, with a thin paper extrusion. */
const TUBE = { face: PALETTE.night, line: PALETTE.paper } as const;
/** Lit sign (climax only): magenta letters, night inline, night extrusion. */
const LIT = { face: PALETTE.magenta, line: PALETTE.nightLo } as const;

const Centered: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ justifyContent: "center", alignItems: "center", paddingTop: "1.5%" }}>{children}</AbsoluteFill>
);

/** Thin caption strip along the top of the band: typed text left, static tag right. */
const BandLabel: React.FC<{
  right: string;
  size: number;
  t: { text: string; from: number; cps: number };
  color?: string;
}> = ({ right, size, t, color = PALETTE.paper }) => (
  <AbsoluteFill style={{ padding: `${size * 0.8}px ${size * 1.4}px`, flexDirection: "row", justifyContent: "space-between" }}>
    <TypeOn text={t.text} from={t.from} cps={t.cps} fontSize={size} color={color} style={{ letterSpacing: "0.14em", fontFamily: `${CAPTION_FONT}, ${CJK_FONT}` }} />
    <div style={{ fontFamily: CAPTION_FONT, fontWeight: 600, fontSize: size, letterSpacing: "0.14em", color }}>{right}</div>
  </AbsoluteFill>
);

const IndexLabel: React.FC<{ no: string; total: number; size: number }> = ({ no, total, size }) => (
  <AbsoluteFill
    style={{
      padding: `${size * 0.8}px ${size * 1.4}px`,
      flexDirection: "row",
      justifyContent: "space-between",
      fontFamily: CAPTION_FONT,
      fontWeight: 600,
      fontSize: size,
      letterSpacing: "0.14em",
      color: PALETTE.paper,
    }}
  >
    <div>CHAPTER {no}</div>
    <div>
      {no} / {String(total).padStart(2, "0")}
    </div>
  </AbsoluteFill>
);

/** One collage cell: picks its artwork by `kind`, adds its typed caption. */
const Panel: React.FC<{
  spec: PanelSpec;
  cw: number;
  ch: number;
  frame: number;
  data: SequenceData;
  active: number;
  lit: boolean;
  tl: Timeline;
  ds: HkDataset;
  fill: (s: string) => string;
}> = ({ spec, cw, ch, frame, data, active, lit, tl, ds, fill }) => {
  const w = spec.w * cw;
  const h = spec.h * ch;
  const light = spec.tone === "light";
  // "light" cut-outs are a raised night tone (paper is never a big fill in the house style).
  const bg = light ? PALETTE.nightHi : PALETTE.night;
  const fg = PALETTE.paper;
  const t = frame - spec.from;
  const capSize = Math.round(ch * 0.135);

  let art: React.ReactNode = null;
  switch (spec.kind) {
    case "density":
      art = <DensityScreen width={w} height={h} tl={tl} ds={ds} frame={frame} color={fg} />;
      break;
    case "histogram":
      art = <HistogramScreen width={w} height={h} tl={tl} frame={frame} color={fg} />;
      break;
    case "tally":
      art = <TallyPanel width={w} height={h} tl={tl} frame={frame} credit={fill(data.credit)} from={spec.from + 6} />;
      break;
    case "lattice":
      art = <Lattice width={w} height={h} t={t} color={fg} background={bg} />;
      break;
    case "floor":
      // The grid scrolls one line per ~16 landed records: it races through the 1990s.
      art = <PerspectiveFloor width={w} height={h} t={t} color={fg} scroll={cursorAt(tl, frame) / 16} />;
      break;
    case "index":
      art = (
        <ChapterIndex
          width={w}
          height={h}
          items={data.segments.index.items}
          active={active}
          t={t}
          highlight={lit ? PALETTE.magenta : PALETTE.storm}
          highlightText={lit ? PALETTE.night : PALETTE.paper}
        />
      );
      break;
  }

  return (
    <GridPanel x={spec.col * cw} y={spec.row * ch} w={w} h={h} from={spec.from} dir={spec.dir} background={bg} rule={PALETTE.paper}>
      {art}
      {spec.caption && (
        <div style={{ position: "absolute", left: 0, top: 0, background: bg, padding: `${capSize * 0.7}px ${capSize}px ${capSize * 0.5}px` }}>
          {spec.caption.cycle ? (
            <CaseFileCaption
              heading={fill(spec.caption.text)}
              from={spec.caption.from}
              cps={spec.caption.cps}
              cycle={spec.caption.cycle}
              ds={ds}
              fontSize={capSize}
              color={fg}
              until={data.segments.climax.from}
            />
          ) : (
            <TypeOn text={fill(spec.caption.text)} from={spec.caption.from} cps={spec.caption.cps} fontSize={capSize} color={fg} style={{ fontFamily: `${CAPTION_FONT}, ${CJK_FONT}` }} />
          )}
        </div>
      )}
    </GridPanel>
  );
};

