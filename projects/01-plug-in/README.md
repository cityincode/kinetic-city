# 01 — PLUG-IN · the paperwork of Central → The Peak

![poster](renders/01-plug-in-poster.png)

## Concept

Chapter 01 reads the shared ground (`shared/place.json`: Central → Mid-Levels → The Peak)
through its **paperwork**: every application for planning permission under s.16 of the
Town Planning Ordinance whose site lies in the study area — 544 real case files, 1976–2026.

**Main cut — `PlugIn` (collage).** The opening titles keep the first cut's xeroxed
architecture-group poster language — a black grid of collage panels with hairline rules, coarse
dot screens, outlined inline display lettering in a title band, a chapter index — but the
collage is now *made of the data*:

**Look: series house style "Neon and typhoon"** (`../../shared/HOUSE_STYLE.md`). Night `#0E1A2B`
ground, paper linework and type, storm for structure (grid, halftone screens), cyan for data
(approved sites, histogram, tally), amber for the extreme (refused applications), magenta only for
the lit title sign at the climax and the active chapter. `src/theme.ts` imports the hex values from
`shared/house-style.json` (nothing is duplicated). All Latin type is JetBrains Mono (titles
uppercase, 0.08em tracking), Chinese is Noto Sans TC. Composition, timing and data are unchanged
from the earlier paper/coral cut; only palette and type moved.

| Panel | Was (first cut) | Now |
|---|---|---|
| fig. 01 | procedural dome halftone | dot screen of the **density of the 544 application sites** (no basemap); squares = sites (size ∝ √area), ✕ = refused |
| fig. 02 | lattice, static caption | lattice kept; caption **cycles real case files** (case no. · date · decision · use / address / 中文地址) |
| fig. 03 | "district" noise halftone | **dot-matrix histogram**: one dot column per year 1976–2026, solid = refused, mid-tone = approved |
| fig. 04 | wave halftone | **the tally** in the outlined inline lettering, counting up as records land: `544` / ~~`149 REFUSED`~~ + data credit |
| fig. 05 | endless grid | grid now scrolls one line per 16 landed records (races through the 1990s); caption cycles **refused** cases, struck through |
| index | chapter index | unchanged |

The band captions are filled from the dataset summary (`{count}`, `{rejected}`, `{first}`…).
Records "land" between frames 4 and 290 with an equal slot per year, so the busy early 1990s
pour in and the 2020s trickle — that tempo drives fig. 01/03/04/05.

**Alternate cut — `PlugInRegister`** (`renders/01-plug-in-register.mp4`, timings in
`data/register.json`). A register that prints itself: each record lands as a row of mono kinetic type
(date, case number, address EN + 中文, rubber-stamped use and decision); refusals are struck through
in amber, refusals overturned on s.17 review get a cyan `→AC` tag; a plan from the site centroids, a
year odometer and stacked histogram keep time; it ends on **544 APPLICATIONS / ~~149 REFUSED~~**.

Beat sheet of the main cut (30 fps, 360 frames = 12 s; numbers in `data/sequence.json`):

| Frames | Beat |
|---|---|
| 0–26 | Construction grid surveys itself; six panels + the band wipe in; captions type on; records start landing |
| 28–150 | **SUPERSTRUCTURE** letters spring up, fall away; density screen, histogram and tally fill as records land |
| 148–224 | **CITIES THAT NEVER WERE** slides out of a slot |
| 222–294 | Chapter index strobes PLUG-IN / CROWD / SHARDS / TRUSSWALL; last records land at 290 |
| 294–360 | Band drops to deep night, title relights as a magenta sign, inversion hit, title slams back, tagline `544 CASE FILES — 149 REFUSED — CENTRAL TO THE PEAK` types |

## Data

| | |
|---|---|
| Dataset | **Planning Applications under s.12A, s.16, s.17 and s.17B of the Town Planning Ordinance** — Town Planning Board, HKSAR |
| Catalogue | <https://data.gov.hk/en-data/dataset/tpd-tpb1-planning-applications-under-12a-16-17-17b> (CSDI dataset `7fc6e859-48a7-5a94-bb71-b1c08145d7fd`) |
| Endpoint used | `https://www.ozp.tpb.gov.hk/arcgis2/rest/services/DATA/APP_AMEND_CSDI/FeatureServer/{2,3}/query` (layer 2 `APP_PAST` decided s.16 applications, layer 3 `APP_CRT` current) |
| Licence / terms | DATA.GOV.HK Terms and Conditions of Use — free reuse including commercial, with attribution to the Government / Town Planning Board and DATA.GOV.HK; TPB's terms for digital planning data apply |
| Retrieved | 2026-12-08 (stored in `data/hk-records.json → meta.retrieved`) |
| On-screen credit | `DATA: TOWN PLANNING BOARD, HKSAR · DATA.GOV.HK / CSDI · RETRIEVED 2026-12-08` (bottom of fig. 04 in the collage; bottom of the year panel in the register) |

**What it is:** record-level, real. Each row is one s.16 application polygon intersecting the
`shared/place.json` bbox whose centroid lies inside it (564 intersect — 563 decided + 1 current — and 544 are kept). Nothing is
invented. It is *not* Buildings Department building plans / occupation permits / demolition
consents — those are not published record-level for this area; planning applications are the
closest open "paperwork" dataset with addresses, dates, uses and decisions.

**Fields used:** `CASE_NO`, `SCHM_CODE` (outline zoning plan), `APLY_USE` (applied use,
English + Chinese), `LOCAT_ADDR` (address, English + Chinese), `S16_DECI` / `S16_D_DATE`
(Board decision + date), `S17_DECI` (review), `APL_DECI` (appeal), `Shape__Area` (site area, m²;
the service's aliases for `Shape__Area` / `Shape__Length` are swapped — we use the area field),
and the site polygon geometry (WGS84).

**Transformations** (`scripts/fetch-data.mjs`):
- bbox query (envelope intersect), paged, cached to `data/raw/tpb-*.json` (≈1 MB), 1 s between requests, generic User-Agent;
- centroid of each site polygon (shoelace) → local metres via the `place.json` projection;
- bilingual fields split at the first Han character; the placeholder 「暫時只能提供英文版本」 ("Chinese version not yet available") is removed, so ~170 records have Chinese text, the rest English only;
- address shortened: lot numbers (`IL 2304`, `ILs 577 sA …`) and trailing ", Hong Kong" dropped, ≤ 70 chars;
- `category` is **our own keyword classification** of the free-text use (MASSAGE, EATING, HOTEL, UTILITY, RELAXATION of height/plot-ratio restrictions, INSTITUTION, COMMERCIAL, RESIDENTIAL, OTHER) — first matching rule wins;
- `decision` = Board's s.16 decision code (A, AC, AX, AM, PAC = approved variants, R = rejected); `final` = s.17 review outcome if reviewed (16 refusals were overturned on review); appeals here were only dismissed (7) or abandoned (9), so they never change the outcome;
- year counts, decision and category tallies written to `summary`.

Refresh with `npm run fetch-data -- --refresh` (otherwise the cached raw files are reused).
Rendering reads only `data/hk-records.json` (≈200 KB, committed) and works offline for data.

## Tech

Remotion 4.0.549 (React 19 + TypeScript). Fonts via `@remotion/google-fonts`, all SIL OFL 1.1:
**JetBrains Mono** (every Latin role: titles, captions, register, numerals at weight 800) and
**Noto Sans TC** (Chinese).

Noto Sans TC is split by Google into ~100 unicode-range chunks; `theme.ts` collects every Han
character in the dataset plus our labels and loads only the chunks that contain one of them.

## How to run / render

```bash
cd projects/01-plug-in
npm install
npm run fetch-data    # → data/raw/*.json + data/hk-records.json (cached; add -- --refresh to re-download)
npm run studio        # live preview + props editor at http://localhost:3000
npm run render        # → renders/01-plug-in.mp4        (1920x1080, 30 fps, H.264, yuv420p, 12 s)
npm run render:square # → renders/01-plug-in-square.mp4 (1080x1350, the "PlugInSquare" comp)
npm run render:register # → renders/01-plug-in-register.mp4 (alternate cut, "PlugInRegister")
npm run still         # → renders/01-plug-in-poster.png (frame 345)
npm run typecheck
```

Equivalent raw commands:

```bash
npx remotion render src/index.ts PlugIn renders/01-plug-in.mp4 --codec=h264 --pixel-format=yuv420p
npx remotion still  src/index.ts PlugIn renders/01-plug-in-poster.png --frame=345
npx remotion still  src/index.ts PlugIn out/check.png --frame=120   # inspect any frame
```

The first render downloads Chrome Headless Shell into `node_modules/.remotion`; fonts are
fetched from Google Fonts at render time (network needed for fonts, not for data).

**Deep Windows paths:** if the project sits in a path so long that the bundled binaries exceed
MAX_PATH (`spawn ... ENOENT` or `read ENOTCONN`), copy
`node_modules/.remotion/chrome-headless-shell/.../chrome-headless-shell-win64` and
`node_modules/@remotion/compositor-win32-x64-msvc` to a short folder and set
`REMOTION_BROWSER_EXECUTABLE=<dir>/chrome-headless-shell.exe` and
`REMOTION_BINARIES_DIRECTORY=<dir>`; `remotion.config.ts` picks them up.

## Files

```
scripts/fetch-data.mjs      download (cached, polite) + clean + classify → data/hk-records.json
data/hk-records.json        544 processed records + summary + source metadata (committed)
data/raw/                   raw FeatureServer responses (cache)
data/sequence.json          main collage: timings, texts (templated), panel kinds + rectangles (two layouts)
data/register.json          alternate register cut: timings, texts, panel rectangles
remotion.config.ts          codec/pixel format/CRF defaults + MAX_PATH overrides
src/Root.tsx                PlugIn, PlugInSquare (collage) + PlugInRegister(Square); JSON files as props
src/TitleSequence.tsx       the collage: maps sequence.json → panels, band, index, climax
src/RegisterSequence.tsx    the register cut
src/timeline.ts             dataset → time: year slots, landing frame per record, cursorAt()
src/types.ts                JSON types + sequenceDuration()
src/theme.ts                palette, fonts (data-driven CJK subset), bezier curves, springs
src/components/
  DataPanels.tsx            collage data panels: DensityScreen, HistogramScreen, TallyPanel, CaseFileCaption
  Ledger.tsx                the register: scroll = landed-record cursor, rows type + stamp + strike
  Stamp.tsx                 rubber stamp (spring hit, seeded tilt)
  RecordMap.tsx             plan from site centroids + density halftone + landing pulses
  YearCounter.tsx           odometer year, per-year count/refusals, stacked histogram, credit
  KineticWord.tsx           per-letter word, modes rise | mask | track; variants inline | solid
  Halftone.tsx              dot screen of a tone field — procedural fields or a custom toneFn
  TypeOn.tsx                typewriter text
  GridPanel.tsx             wipe-in panel
  Wipe.tsx                  solid / slatted colour transition
  GridRules.tsx             construction grid + registration ticks
  Lattice.tsx               self-assembling isometric plug-in frame (fig. 02)
  PerspectiveFloor.tsx      endless grid + sphere (fig. 05); optional `scroll` override
  ChapterIndex.tsx          table-of-contents panel
```

## How it works

### 1. Everything is a pure function of the frame

Remotion renders each frame independently by calling the React tree with
`useCurrentFrame()`. Nothing uses wall-clock time or `Math.random()`: stamp tilts use
Remotion's seeded `random(seed)` keyed on the case number, so frame 200 is identical on
every machine and renders can be split across parallel browser tabs.

Motion comes from two primitives: `interpolate(frame, [a, b], [from, to], {easing, clamp})`
with custom beziers from `theme.ts` (`EASE.out = bezier(0.16, 1, 0.3, 1)` etc.), and
`spring({frame, fps, config})` — `SPRINGS.stamp` (stiff, damping 14) is the stamp hit,
`SPRINGS.letter` the rising tally letters, `SPRINGS.slam` the final camera punch.

### 2. The collage panels (`DataPanels.tsx`)

- **Density screen:** each landed record adds a Gaussian (σ = 1.2 cells) to a 48-cell grid over the
  bbox; `Halftone`'s `toneFn` samples it bilinearly, `tone = min(1, 1.45·√(d / finalPeak))`, dot radius
  ∝ √tone. Normalised by the *final* peak, so the screen fills in over the 12 s.
- **Histogram screen:** an angle-0 dot screen whose pitch equals one year's column; a dot is solid if it
  sits under that year's refused height, mid-tone under its total height. Bars grow during their year slot.
- **Tally:** `floor(cursorAt(frame))` records landed so far, and how many of those were refused, rendered
  with `KineticWord` (inline lettering) — the digits are just the text prop changing every frame.
- **Case-file captions:** a heading types once, then cases from a filter (`zh`, `R`, `category:HOTEL`…)
  sampled evenly through the list type on every `cycle.every` frames; refused cases are struck through.

### 3. Data → time (`timeline.ts`)

```
years      = distinct years with records (39)
slotFrames = (ledger.to − ledger.from) / years.length        ≈ 6.26
land[i]    = ledger.from + k·slotFrames + (j / n_k)·slotFrames   // j-th of n_k records in year k
```

`cursorAt(frame)` is the continuous number of landed records: integer part = landed count,
fraction = progress toward the next landing. The register's scroll offset is
`cursor × rowHeight`, so its speed *is* the stamp tempo. The year panel uses `slotAt(frame)`.

### 4. A row's life (register cut) (`Ledger.tsx`)

With `t = frame − land[i]`: date and case number print at `t = 0`; the address types at
`cps` characters/frame (`floor(t × cps)`), the Chinese address appears when it finishes; the
use stamp hits at `t = 2`, the decision stamp at `t = 4` (an amber block for REJECTED); for
refusals an amber strike-through draws across the row over `t = 5…13`; if the refusal was
overturned on review a cyan `→AC` tag hits at `t = 13`. Only the ~25 rows on screen are
rendered. A CSS mask fades rows out toward the top like paper feeding out of a printer.

### 5. The plan (`RecordMap.tsx`, register cut)

Site centroids (metres from the `place.json` origin) are scaled to fit the bbox in the panel,
north up. Each landed record is a square with side ∝ √(site area), amber if refused (cyan outline if not), with a
16-frame ring pulse when it lands; the newest one gets cyan crosshairs and its case number.
Under the marks, a 56-cell grid accumulates a Gaussian splat (σ = 1.2 cells) per landed record;
`Halftone` samples it bilinearly through its new `toneFn` prop
(`tone = (density / finalPeak)^0.55`) and draws one dot per screen cell with `r ∝ √tone`
(ink area ∝ tone, as in offset litho). The normaliser is the *final* peak, so the screen fills
in over the 12 seconds rather than re-normalising every frame.

### 6. Year clock and tally (register cut)

`YearCounter` rolls only the digits that changed (1999→2000 rolls all four, 2000→2001 just
one) and prints the year in amber when more than 40 % of its applications were refused. The
histogram has one bar per calendar year from 1976 — the 1977–1988 gap stays empty, because
the dataset has no decisions in those years. The climax strings in `sequence.json` are
templates (`{count}`, `{rejected}`, `{first}`, `{last}`) filled from `summary`, so a refreshed
dataset rewrites the tally.

## Reusable

`Ledger` + `timeline.ts` turn any dated record list into a printing register; `Stamp`,
`KineticWord` (now with a `solid` variant and font override), `Halftone` (now with `toneFn`
for data fields), `TypeOn`, `GridPanel`, `Wipe` and `GridRules` are layout-agnostic and
frame-local. The `landscape` and `portrait` blocks in `sequence.json` feed the same component.

## Things to try

1. Change `records.from/to` in `sequence.json` (or `ledger.from/to` in `register.json`): every year slot stretches; the busiest years stay busiest.
2. Replace equal year slots with slots ∝ count in `buildTimeline` — the tempo becomes constant and the rhythm disappears (worth seeing why the equal slot is the point).
3. Set `ledger.cps` to 2: addresses no longer finish in the 1990s; only the quiet years become readable.
4. Colour map squares by `category` instead of decision.
5. Change the bbox in `shared/place.json` and re-run `npm run fetch-data -- --refresh`.
6. Raise the `0.55` exponent in `RecordMap` for a harder, more contrasty density screen.
