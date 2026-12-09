import React from "react";
import { interpolate } from "remotion";
import { CAPTION_FONT, EASE, PALETTE } from "../theme";

export interface ChapterIndexProps {
  width: number;
  height: number;
  items: { no: string; title: string }[];
  /** Index of the highlighted row, or -1. */
  active: number;
  /** Frames since the panel appeared (rows slide in staggered). */
  t: number;
  /** Highlight fill (storm normally, magenta at the climax). */
  highlight?: string;
  /** Text colour on the highlighted row. */
  highlightText?: string;
}

/**
 * Small table-of-contents block. The active row inverts (storm slab; magenta slab at the climax),
 * which makes the big flashing chapter titles in the band read as an index.
 */
export const ChapterIndex: React.FC<ChapterIndexProps> = ({ width, height, items, active, t, highlight = PALETTE.storm, highlightText = PALETTE.paper }) => {
  const pad = width * 0.07;
  const rowH = (height - pad * 2.2) / (items.length + 0.6);
  const fs = Math.min(rowH * 0.5, width * 0.095);
  return (
    <div style={{ position: "absolute", inset: 0, padding: pad, paddingTop: pad * 1.6 + rowH * 0.6, fontFamily: CAPTION_FONT }}>
      {items.map((it, i) => {
        const p = interpolate(t - 20 - i * 5, [0, 16], [0, 1], { easing: EASE.out, extrapolateLeft: "clamp", extrapolateRight: "clamp" });
        const on = i === active;
        return (
          <div
            key={it.no}
            style={{
              height: rowH,
              display: "flex",
              alignItems: "center",
              gap: fs * 0.8,
              borderTop: `1.5px solid ${PALETTE.paper}`,
              background: on ? highlight : "transparent",
              color: on ? highlightText : PALETTE.paper,
              paddingLeft: fs * 0.3,
              transform: `translateX(${(1 - p) * -40}px)`,
              opacity: p,
            }}
          >
            <span style={{ fontWeight: 500, fontSize: fs * 0.7, letterSpacing: "0.08em" }}>{it.no}</span>
            <span style={{ fontWeight: 600, fontSize: fs, letterSpacing: "0.06em" }}>{it.title}</span>
          </div>
        );
      })}
    </div>
  );
};
