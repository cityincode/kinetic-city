import React from "react";
import { AbsoluteFill, Sequence, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { PanelSpec, SequenceData, TitleSequenceProps } from "./types";
import { CAPTION_FONT, PALETTE, SPRINGS } from "./theme";
import { KineticWord } from "./components/KineticWord";
import { GridPanel } from "./components/GridPanel";
import { Halftone } from "./components/Halftone";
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
export const TitleSequence: React.FC<TitleSequenceProps> = ({ data, layout }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const L = data.layouts[layout];
  const cw = L.width / L.cols;
  const ch = L.height / L.rows;
  const { title, subtitle, index, climax } = data.segments;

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

  return (
    <AbsoluteFill style={{ background: PALETTE.ink, overflow: "hidden" }}>
      <AbsoluteFill style={{ transform: `scale(${punch})` }}>
        {/* Construction grid sits UNDER the panels: visible while the collage assembles. */}
        <GridRules width={L.width} height={L.height} cols={L.cols} rows={L.rows} from={data.rules.from} duration={data.rules.duration} />
        <AbsoluteFill style={{ filter: invert ? "invert(1)" : undefined }}>
          {L.panels.map((p) => (
            <Panel key={p.id} spec={p} cw={cw} ch={ch} frame={frame} data={data} active={active} coral={atClimax && !invert} />
          ))}
        </AbsoluteFill>

        {/* ---------------- Title band ---------------- */}
        <GridPanel x={bx} y={by} w={bw} h={bh} from={2} dir="right" duration={26}>
          <Sequence durationInFrames={subtitle.from} layout="none">
            <BandLabel right="SEQ. 01 — TITLES" size={labelSize} t={data.bandCaption} />
          </Sequence>

          <Sequence from={title.from} durationInFrames={title.duration}>
            <Centered>
              <KineticWord text={title.text} fontSize={band.titleSize} mode={title.mode} stagger={title.stagger} exitAt={title.exit} seed="title" />
            </Centered>
          </Sequence>

          <Sequence from={subtitle.from} durationInFrames={subtitle.duration}>
            <Centered>
              <KineticWord
                text={subtitle.text}
                fontSize={band.subtitleSize}
                mode={subtitle.mode}
                stagger={subtitle.stagger}
                exitAt={subtitle.exit}
                tracking={0.06}
                seed="sub"
              />
            </Centered>
          </Sequence>
          <Wipe from={subtitle.from - 8} duration={16} dir="right" slats={3} color={PALETTE.paper} />

          {index.items.map((item, n) => (
            <Sequence key={item.no} from={index.from + n * index.step} durationInFrames={index.step}>
              <Centered>
                <KineticWord text={item.title} fontSize={band.indexSize} mode={index.mode} stagger={1} tracking={0.08} seed={item.title} />
              </Centered>
              <IndexLabel no={item.no} total={index.items.length} size={labelSize} />
            </Sequence>
          ))}
          <Wipe from={index.from - 6} duration={12} dir="down" slats={6} slatStagger={1} color={PALETTE.paper} />

          {/* Climax: coral floods the band, the title slams back in. */}
          <Wipe from={climax.from - 2} duration={10} dir="right" kind="cover" slats={2} slatStagger={2} color={PALETTE.coral} />
          <Sequence from={climax.from + 4}>
            <Centered>
              <KineticWord text={climax.text} fontSize={band.titleSize} mode={climax.mode} stagger={climax.stagger} seed="climax" />
            </Centered>
            <BandLabel
              right="CH. 01 / PLUG-IN"
              size={labelSize}
              t={{ text: climax.tagline, from: 8, cps: 1.6 }}
              color={PALETTE.ink}
            />
          </Sequence>
        </GridPanel>

      </AbsoluteFill>
    </AbsoluteFill>
  );
};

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
    <TypeOn text={t.text} from={t.from} cps={t.cps} fontSize={size} color={color} style={{ letterSpacing: "0.14em" }} />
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
  coral: boolean;
}> = ({ spec, cw, ch, frame, data, active, coral }) => {
  const w = spec.w * cw;
  const h = spec.h * ch;
  const light = spec.tone === "light";
  const bg = light ? PALETTE.paper : PALETTE.ink;
  const fg = light ? PALETTE.ink : PALETTE.paper;
  const t = frame - spec.from;
  const phase = frame / 30;

  let art: React.ReactNode = null;
  switch (spec.kind) {
    case "dome":
      art = <Halftone width={w} height={h} field="dome" phase={phase} cell={11} color={fg} />;
      break;
    case "district":
      art = <Halftone width={w} height={h} field="district" phase={phase} cell={10} color={fg} seed={7} />;
      break;
    case "wave":
      art = <Halftone width={w} height={h} field="wave" phase={phase} cell={14} angle={15} color={fg} />;
      break;
    case "lattice":
      art = <Lattice width={w} height={h} t={t} color={fg} background={bg} />;
      break;
    case "floor":
      art = <PerspectiveFloor width={w} height={h} t={t} color={fg} />;
      break;
    case "index":
      art = (
        <ChapterIndex
          width={w}
          height={h}
          items={data.segments.index.items}
          active={active}
          t={t}
          highlight={coral ? PALETTE.coral : PALETTE.paper}
        />
      );
      break;
  }

  const capSize = Math.round(ch * 0.135);
  return (
    <GridPanel x={spec.col * cw} y={spec.row * ch} w={w} h={h} from={spec.from} dir={spec.dir} background={bg} rule={PALETTE.paper}>
      {art}
      {spec.caption && (
        <div style={{ position: "absolute", left: 0, top: 0, background: bg, padding: `${capSize * 0.7}px ${capSize}px ${capSize * 0.5}px` }}>
          <TypeOn text={spec.caption.text} from={spec.caption.from} cps={spec.caption.cps} fontSize={capSize} color={fg} />
        </div>
      )}
    </GridPanel>
  );
};

