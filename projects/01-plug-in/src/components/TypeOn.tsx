import React from "react";
import { useCurrentFrame } from "remotion";
import { CAPTION_FONT, PALETTE } from "../theme";

export interface TypeOnProps {
  /** Caption text; `\n` makes a new line. */
  text: string;
  /** Frame typing starts. */
  from: number;
  /** Characters per frame (1 = 30 chars/s at 30 fps). Default 1.5. */
  cps?: number;
  fontSize?: number;
  color?: string;
  /** Show a block cursor while typing and blink it for a moment after. Default true. */
  cursor?: boolean;
  uppercase?: boolean;
  /** Strike through the typed characters (only the visible ones). */
  strike?: boolean;
  style?: React.CSSProperties;
}

/**
 * Typewriter caption in the geometric sans. The visible character count is a pure
 * function of the frame — `floor((frame - from) * cps)` — so scrubbing is exact.
 * Hidden characters are kept in the DOM (transparent) so layout never reflows.
 */
export const TypeOn: React.FC<TypeOnProps> = ({
  text,
  from,
  cps = 1.5,
  fontSize = 20,
  color = PALETTE.paper,
  cursor = true,
  uppercase = false,
  strike = false,
  style,
}) => {
  const frame = useCurrentFrame();
  const t = frame - from;
  if (t < 0) return null;
  const shown = Math.min(text.length, Math.floor(t * cps));
  const done = shown >= text.length;
  const doneAt = text.length / cps;
  // Cursor: solid while typing, blinks 3 times (8-frame period) after, then disappears.
  const cursorOn = cursor && (!done || (t - doneAt < 48 && Math.floor((t - doneAt) / 8) % 2 === 0));

  return (
    <div
      style={{
        fontFamily: CAPTION_FONT,
        fontWeight: 500,
        fontSize,
        lineHeight: 1.22,
        letterSpacing: "0.02em",
        color,
        whiteSpace: "pre",
        textTransform: uppercase ? "uppercase" : "none",
        ...style,
      }}
    >
      <span style={{ textDecoration: strike ? "line-through" : undefined, textDecorationThickness: "0.09em" }}>{text.slice(0, shown)}</span>
      {cursorOn && (
        <span
          style={{
            display: "inline-block",
            width: "0.55em",
            height: "0.95em",
            marginLeft: "0.08em",
            verticalAlign: "-0.12em",
            background: color,
          }}
        />
      )}
      <span style={{ color: "transparent" }}>{text.slice(shown)}</span>
    </div>
  );
};
