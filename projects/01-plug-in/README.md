# 01 — PLUG-IN · kinetic type title sequence

![poster](renders/01-plug-in-poster.png)

## Concept

The opening titles for **SUPERSTRUCTURE — Cities That Never Were**, a fictional exhibition
of speculative architecture. The look nods to 1970s xeroxed architecture-group posters:
a rigid black grid of collage panels with hairline rules, coarse dot-screen "photos",
technical line drawings, and fat rounded display lettering with an inline (double-stroke).
Every image is generated in code; there are no bitmaps or stock assets.

Beat sheet (30 fps, 360 frames = 12 s; all numbers live in `data/sequence.json`):

| Frames | Beat |
|---|---|
| 0–26 | Construction grid surveys itself: hairline rules draw on, registration crosses pop |
| 2–50 | Six collage panels + the title band wipe in on the grid, captions type on |
| 28–150 | **SUPERSTRUCTURE** — letters spring up one by one (`rise`), then fall away |
| 148–224 | **CITIES THAT NEVER WERE** — letters slide out of a slot (`mask`) behind a slatted wipe |
| 222–294 | Chapter index: PLUG-IN / CROWD / SHARDS / TRUSSWALL strobe on every 18 frames (`track`), the index panel highlights in sync |
| 294–360 | Climax: coral floods the band, 2-frame full-frame inversion + scale punch, title slams back in, tagline types |

## Tech

Remotion 4.0.549 (React 19 + TypeScript). Fonts via `@remotion/google-fonts`:
**Righteous** (display) and **Jost** (captions) — both SIL Open Font License 1.1.
Palette from `ART_DIRECTION.md`: Paper `#F4F1EA`, Ink `#111111`, Coral `#E8546A` (climax only), Grid-grey `#B9B9B9`.

## How to run / render

```bash
cd projects/01-plug-in
npm install
npm run studio        # live preview + props editor at http://localhost:3000
npm run render        # → renders/01-plug-in.mp4   (1920x1080, 30 fps, H.264, yuv420p, 12 s)
npm run still         # → renders/01-plug-in-poster.png (frame 345)
npm run render:square # → renders/01-plug-in-square.mp4 (1080x1350, the "PlugInSquare" comp)
npm run typecheck
```

Equivalent raw commands:

```bash
npx remotion render src/index.ts PlugIn renders/01-plug-in.mp4 --codec=h264 --pixel-format=yuv420p
npx remotion still  src/index.ts PlugIn renders/01-plug-in-poster.png --frame=345
npx remotion still  src/index.ts PlugIn out/check.png --frame=262   # inspect any frame
```

The first render downloads Chrome Headless Shell into `node_modules/.remotion`, and fonts are
fetched from Google Fonts at render time (network needed).

**Deep Windows paths:** if the project sits in a path so long that the bundled binaries exceed
MAX_PATH (`spawn ... ENOENT` or `read ENOTCONN`), copy
`node_modules/.remotion/chrome-headless-shell/.../chrome-headless-shell-win64` and
`node_modules/@remotion/compositor-win32-x64-msvc` to a short folder and set
`REMOTION_BROWSER_EXECUTABLE=<dir>/chrome-headless-shell.exe` and
`REMOTION_BINARIES_DIRECTORY=<dir>`; `remotion.config.ts` picks them up.

## Files

```
data/sequence.json          every timing, text and panel rectangle (two layouts)
remotion.config.ts          codec/pixel format/CRF defaults
src/index.ts                registerRoot
src/Root.tsx                two <Composition>s + calculateMetadata (duration from JSON)
src/TitleSequence.tsx       the choreography: maps JSON → components
src/types.ts                JSON types + sequenceDuration()
src/theme.ts                palette, fonts, bezier curves, spring presets
src/components/
  KineticWord.tsx           per-letter display word, modes rise | mask | track
  GridPanel.tsx             wipe-in collage cell
  Halftone.tsx              procedural dot screen (dome / wave / district / radial fields)
  TypeOn.tsx                typewriter caption
  Wipe.tsx                  solid / slatted colour transition
  Lattice.tsx               self-assembling isometric plug-in space frame
  PerspectiveFloor.tsx      one-point endless grid + wireframe sphere
  GridRules.tsx             construction grid + registration ticks
  ChapterIndex.tsx          table-of-contents panel
```

## How it works

### 1. Everything is a pure function of the frame

Remotion renders each frame independently by calling the React tree with
`useCurrentFrame()`. Nothing uses wall-clock time or `Math.random()`: randomness comes from
Remotion's seeded `random(seed)` or a sine hash in `Halftone.tsx`, so frame 200 is identical on
every machine and renders can be split across 8 parallel browser tabs.

Two primitives produce all motion:

- **`interpolate(frame, [a, b], [from, to], { easing, extrapolate…: "clamp" })`** — maps a frame
  window to a value. The easing is a custom cubic-bezier from `theme.ts`:
  `EASE.out = bezier(0.16, 1, 0.3, 1)` (fast attack, long glide — panel wipes, mask reveals),
  `EASE.in = bezier(0.7, 0, 0.84, 0)` (exits), `EASE.inOut = bezier(0.87, 0, 0.13, 1)` (wipes).
- **`spring({ frame, fps, config })`** — a damped-spring simulation that goes 0 → 1 with
  overshoot. `SPRINGS.letter` (damping 13) gives the bouncy letter rise; `SPRINGS.slam`
  (damping 18, stiffness 220) gives the heavy tracking-collapse in `track` mode and the camera punch.

**Stagger** is just a per-letter frame offset: letter *i* evaluates its animation at
`t = frame − i × stagger`. In `track` mode the offset uses a seeded shuffle of the letter
indices, so letters strobe on in a random-but-repeatable order.

### 2. JSON drives frame ranges

`data/sequence.json` is imported in `Root.tsx` and passed as `defaultProps`. `calculateMetadata`
reads those props and returns `durationInFrames = sequenceDuration(data)` (the latest
`from + duration` among the segments; for the index it is `from + items.length × step`), plus
`fps`, `width`, `height` from the chosen layout. Change a number in the JSON and the composition
length follows; you can also override props from the CLI (`--props=path.json`) or the Studio panel.

Inside `TitleSequence.tsx` each segment becomes a `<Sequence from={seg.from} durationInFrames={seg.duration}>`.
A `<Sequence>` shifts time, so the components inside count from 0 — that's why
`KineticWord` takes `exitAt` as a *local* frame. The index is a loop that creates one
`<Sequence>` per chapter at `index.from + n × step`. The highlighted row in the index panel is
computed from the same numbers: `floor((frame − index.from) / step)`.

Layouts are grids: a panel `{col, row, w, h}` becomes pixels via `col × width/cols`. The
`landscape` (12×8 on 1920×1080) and `portrait` (6×10 on 1080×1350) blocks feed the same
component, which is how `PlugInSquare` exists with zero extra code.

### 3. The inline lettering

`KineticWord` renders each glyph three times, stacked (`InlineGlyph`):

1. **shadow** — offset by 0.055em, ink fill, thin paper stroke → the outlined "extrusion";
2. **body** — paper fill + a fat paper `-webkit-text-stroke` → the letter grown by a rim;
3. **inline** — paper fill + thin ink stroke centred on the real outline → the dark line
   running just inside the silhouette.

All sizes are in `em`, so the effect scales with `fontSize`. Swapping `face`/`line` colours inverts it.

### 4. The halftone

`Halftone` walks a grid rotated by `angle` (45° like a print screen), samples a tone field
`f(u, v, phase) ∈ [0, 1]` at each point and draws an SVG circle with
`r = maxRadius × cell/2 × √tone` — area of ink ∝ tone, which is how litho halftones work.
Fields: `dome` (Lambert-shaded hemisphere with an orbiting light over a value-noise gravel plain),
`wave` (two travelling sines interfering), `district` (hash-chosen city blocks, streets and a sine river,
panning), `radial`. `phase = frame / 30` animates them.

### Component API

| Component | Key props |
|---|---|
| `<KineticWord>` | `text, fontSize, mode: "rise"\|"mask"\|"track", stagger, duration, exitAt?, tracking, face, line, shadow, align, seed` |
| `<GridPanel>` | `x, y, w, h, from, dir: "left"\|"right"\|"up"\|"down", duration, background, rule, children` — clip-path wipe + 18% counter-slide |
| `<Halftone>` | `width, height, field, phase, cell, angle, color, maxRadius, seed` |
| `<TypeOn>` | `text, from, cps, fontSize, color, cursor, uppercase` — chars shown = `floor((frame − from) × cps)` |
| `<Wipe>` | `from, duration, dir, color, kind: "through"\|"cover", slats, slatStagger` |

## Reusable

All five core components are layout-agnostic and frame-local, so they drop into any Remotion
project; `theme.ts` is the only coupling. `TitleSequence` itself is reusable for another
show by editing only the JSON (texts, chapter list, timings, panel grid).

## Things to try

1. In `sequence.json`, change `segments.title.mode` to `"mask"` or `"track"` — no code changes.
2. Add a fifth chapter to `segments.index.items`; the video gets 18 frames longer automatically.
3. Set `stagger` to 0 for a unison hit, or 4 for a slow cascade.
4. Swap `face`/`line` colours on the climax `KineticWord` (ink face, paper line) for a negative title.
5. Lower `cell` in a `<Halftone>` to 6 for a fine screen, or set `maxRadius` to 1.4 so dots merge into a solid.
6. Make `SPRINGS.letter.damping` 6 for rubbery letters, 30 for no overshoot.
7. Change `EASE.out` to `Easing.bezier(0.5, 0, 0.5, 1)` and compare how the panel wipes feel.
8. Build a third layout (e.g. 1080×1920, 6×14 grid) in the JSON and register a `PlugInStory` composition.
9. Replace Righteous with Monoton (`@remotion/google-fonts/Monoton`, also OFL) in `theme.ts`.
10. Add a new tone field to `FIELDS` in `Halftone.tsx` (e.g. concentric rings) and a matching panel `kind`.
