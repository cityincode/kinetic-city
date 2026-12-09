# 04 · TRUSSWALL: parametric ribbons · a sculpture of Saola

Chapter 04 of *KINETIC CITY*. One of four parallel readings of the same real ground:
Central → Mid-Levels → The Peak, Hong Kong Island (`shared/place.json`). This chapter reads
its **weather**: the 24 hours of Super Typhoon Saola, 12:00 HKT 1 Sep → 12:00 HKT 2 Sep 2023,
as measured by fifteen Hong Kong Observatory anemometers around Victoria Harbour.

The drawing language is the chapter's original one, kept on purpose: a labelled axonometric
sheet (X01…X40 / Y01…Y20), walls that are **ruled surfaces** (nothing but straight lines)
rendered as parallel / radial hatching, callouts, height datum, legend and title block. What changed is that every wall is now a real station and every number is
real: over 12 s the real 24 h plays, walls grow with the gusts, turn with the wind like
vanes, twist harder in gusty air, flare and lean with sustained wind, and fan into cyan when
their district's rain gauges fill. Island stations are open (C-shaped) ribbons. The tags read
`STATION / gust km/h · direction mean · rain mm` for the current 10 minutes; a quiet clock
top-left gives time, cyclone signal and HKO pressure (with a hairline pressure trace); a north
arrow and band labels orient the plan; the data credit sits bottom-left.

**Palette & type, house style "Neon and typhoon"** (`shared/HOUSE_STYLE.md`; colours are
imported from `shared/house-style.json`, nothing hard-coded). The sheet is **night**; ruling
lines, edges and type are **paper** (parallel rulings as thin paper lines, ~50 %); grid and
floor edges **storm**; radial (gusty / rainy) rulings **cyan** over a faint cyan-on-night wash:
the chapter leans cyan as its data colour. **Magenta** is scarce: only the tallest wall (smoothed
gust, held ≥ 30 min, 5 % hysteresis, ~10-frame dissolve on hand-over, 12 hand-overs in 24 h).
**Violet** (#9B6BFF) marks extremes: the top raw gust reading of each 10 min in its tag, the typhoon
signal board, and the pressure minimum on the clock trace. Wall occluders stay opaque (tinted
night, not translucent) so the painter's sort still hides what's behind. Type is **JetBrains
Mono** (`shared/fonts/JetBrainsMono-VF.ttf`, loaded by `render.mjs` via resvg `font.fontFiles`
with system fonts off, so if the file were missing, text would vanish rather than silently
fall back), all uppercase, titles tracked 0.08 em. Station tags sit on a 72 % night plate and
are lifted clear of each other by a greedy, front-to-back vertical nudge, smoothed over ±12
frames so they glide instead of popping; band labels / north arrow fade where a tag covers them.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264).
  The exact same `src/*.js` runs in the browser preview (`index.html`).
- **Only dependency:** `@resvg/resvg-js`. Data fetching uses Node's built-in `fetch`.

## Data

| | |
|---|---|
| **Dataset** | HKO real-time open-data feeds, recovered as past snapshots from the **DATA.GOV.HK Historical Archive API** (`https://api.data.gov.hk/v1/historical-archive/`) |
| **Feeds** | `https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_wind.csv` (10-min mean direction [8 points], mean speed, max gust, km/h) · `.../latest_1min_pressure.csv` (MSLP, hPa) · `https://rss.weather.gov.hk/rss/CurrentWeather.xml` (hourly bulletin: past-hour rainfall range by district, TC signal) |
| **Window** | 12:00 HKT 1 Sep 2023 → 12:00 HKT 2 Sep 2023, 145 ten-minute slots; no missing wind/pressure slots for the 15 stations used except Tate's Cairn (3 slots, interpolated for motion, shown as "n/a" in tags); 25 hourly bulletins |
| **Stations** | Central Pier, Star Ferry, North Point, Green Island, Wong Chuk Hang, Kai Tak, King's Park, Peng Chau, Cheung Chau, Lamma Island, Waglan Island, Tseung Kwan O, Sai Kung, Tate's Cairn, Sha Tin (wind); HK Observatory HQ (pressure). Coordinates: HKO *Tropical Cyclones in 2023*, Tables 1.2–1.3 (<https://www.hko.gov.hk/en/publica/tc/tc2023/table13.html>). Tsing Yi was dropped (83/145 slots N/A). |
| **Licence** | DATA.GOV.HK Terms and Conditions of Use, free for commercial and non-commercial use with attribution; IP remains with the HKSAR Government / HKO; data provided "as is". |
| **Credit on screen** | `DATA: HONG KONG OBSERVATORY / DATA.GOV.HK HISTORICAL ARCHIVE · 10-MIN WIND, MSLP, HOURLY DISTRICT RAINFALL · 1–2 SEP 2023` |
| **Retrieved** | 2026-12-08; raw snapshots cached in `data/raw/` (1.9 MB), processed `data/hk-weather.json` (committed) |

**Honest caveats.** Rainfall is not per station: each wall uses the *maximum* past-hour
rainfall reported for its HKO district, step-held from the bulletin's issue time. The TC
signal is the one stated in the latest hourly bulletin, so it can lag the real issue time by
up to an hour. Direction is the feed's 8-point compass; Calm/Variable hold the previous
direction. The archive snapshots feeds every few minutes; `fetch-data.mjs` walks the snapshot
list until each slot's *content* timestamp matches the slot.

**The plan is schematic** (stated on the sheet). The stations span ~28 × 24 km but those
around Central sit < 2 km apart, so a true-scale plan crushes them into thin needles and
leaves the sheet empty. Instead, like a transit diagram: three **latitude bands** (south side
& islands < 22.26°N · harbour shores · Kowloon/NT ≥ 22.30°N) become three rows, +Y stays
north, and within a row the real **west→east order** is kept (longitude mapped linearly, then
relaxed in 1-D to ≥ 6.9 bays). `test/hk.test.js` checks band and order for every station.

**Transform** (`scripts/make-hk.mjs`):

| visual | data | rule |
|---|---|---|
| wall height | 10-min max gust | 1 height unit = 22 km/h (the datum is in km/h) |
| rotation of the whole cell | 10-min mean direction | long axis points into the wind; bearings unwrapped so it never spins 360° |
| twist (top vs floor) | gust factor G = gust ÷ mean | `16° + 40°·(G−1)`, clamped 14–64°, sign alternates per station |
| top-ring flare + lean | 10-min mean speed | top ring scaled `1 + 0.25·mean/max`; shifted downwind by up to 12 % of the cell budget |
| cyan (radial) share | district rainfall | threshold `0.82 − 0.28·min(rain/30 mm, 1)` on the original ruling-rotation score |
| open C-ribbon | offshore station | Green Island, Peng Chau, Cheung Chau, Lamma, Waglan; gap on the lee side |
| clock hairline | HKO MSLP | 1002 → 987 → 1001 hPa over the day |

Motion values use [1 2 1] smoothing over 10-min slots and are lerped between slots; tags and
clock always show the raw value of the current slot. Floor shape variety (superellipse
exponents / Catmull-Rom) is formal, not data. The poster is the slot with the highest summed
gust: 21:50 HKT 1 Sep (Signal No. 10, HKO 987.3 hPa).

**Non-intersection.** Each cell's plan budget is half the distance to its nearest neighbour;
`make-hk.mjs` bisects the floor radius against the *actual sampled geometry* of all 145 slots
(rotation, flare, lean, twist) so the widest frame fits. `test/hk.test.js` re-checks all 360
frames, the painter's sort stays valid.

## Run / render
## Run / render

```bash
cd projects/04-trusswall
npm install

node scripts/fetch-data.mjs                      # HKO archive → data/raw/ (cached) → data/hk-weather.json
node scripts/fetch-data.mjs --offline            # re-process data/raw/ only (no network)
node scripts/make-hk.mjs                         # hk-weather.json → data/cells-hk.json (default dataset)

npm test                                          # node --test: projection + ruled-surface sampling
node scripts/render.mjs                           # renders/04-trusswall.mp4 + poster .png/.svg (cells-hk.json)
node scripts/render.mjs --poster-only             # just the poster (data.posterFrame = 147)
node scripts/render.mjs --data data/cells.json --out renders/04-trusswall-original.mp4   # original hand-placed field
node scripts/render.mjs --data data/cells-dense.json --out renders/04-trusswall-dense.mp4
node scripts/render.mjs --stills 60,147,250       # QA PNGs → renders/.frames/
node scripts/render.mjs --layers --scale 0.5 --frames 150 --start 120   # AE layer export
node scripts/render.mjs --preset plan45           # 45° planometric instead of 30°/30° iso
node scripts/serve.mjs                            # live preview → http://localhost:5174/
node scripts/make-dense.mjs [seed]                # regenerate data/cells-dense.json
```

Flags: `--data <json>` · `--out <mp4>` · `--frames N` · `--start F` · `--workers N`
(default cores−2, max 12) · `--scale s` · `--preset iso30|dimetric|plan45` ·
`--poster-frame F` · `--no-poster`.

Outputs

| file | what |
|---|---|
| `renders/04-trusswall.mp4` | 1920×1080, 30 fps, 12 s (360 f = the real 24 h), H.264 yuv420p, CRF 15 |
| `renders/04-trusswall-poster.png` | 1920×1080 still of frame 147 (21:50 HKT, peak gusts) |
| `renders/04-trusswall-poster.svg` | the same frame as a true vector drawing (open in Illustrator/Inkscape) |
| `renders/layers/L0_grid … L3_labels/frame_00000.png` | transparent PNG sequences, 960×540, 150 f (source frames 120–269) |
| `renders/layers/manifest.json` | layer contract for project 05 (`scale: 0.5`, `sourceFrameStart: 120`) |

Layers (far → near): `L0_grid` (plan grid, flat tick labels, dashed footprints, band labels, north arrow) ·
`L1_walls_back` · `L2_walls_front` · `L3_labels` (sheet border, callouts with real readings, height datum,
clock / signal / pressure readout, legend, title block, data credit). Walls are split at the depth of the plan centre; because the split is
taken from the *same* global depth-sorted list, `L1` under `L2` composites to exactly the
main render.

## Live

`live/index.html` draws the same sheet from the **last 24 h of live HKO data**, in the browser,
as plain static files (GitHub Pages: `projects/04-trusswall/live/`). No build step, no
node_modules at runtime: it imports `../src/hk-cells.js` (the data -> cells transform, shared
with `scripts/make-hk.mjs`) and `../src/scene.js` (the renderer) as ES modules, and the font from
`../../../shared/fonts/`. All paths are relative.

- **Data.** `https://raw.githubusercontent.com/cityincode/kinetic-city/live-data/hk-weather.json`
  (same schema as `data/hk-weather.json`, rolling 24 h, gaps are `null`) and `now.json` (latest
  stamp, warnings, signal, temperature, humidity, lightning, credit), both written every 10 min
  by `shared/live/collect.mjs`. The page re-fetches every 10 minutes without a reload and
  rebuilds only when the stamp changes.
- **Playback.** The window is spread over the 360-frame clock (12 s). The first pass plays the
  intro; the player then holds on the latest reading ("now") for 4 s and loops with the intro
  settled (`buildFrame(prep, f, { settled: true })`). A scrubber and a NOW button sit under the
  sheet. `?frame=N` pauses on a frame, `?archive` forces the fallback (both for testing).
- **Gaps are never filled with made-up readings.** Tags read the raw value or `N/A`. For motion
  only, interior gaps of up to 3 slots (30 min) are interpolated, as in the archive; longer gaps
  and never-collected slots draw the wall low (0.3 units) with its rulings sunk towards night
  (`series.dim`), and nobody holds the magenta ribbon while every station is missing. Pressure
  is not filled: the clock trace breaks and reads `N/A`. While less than half the window holds
  readings, leading empty slots are trimmed (at least 1 h is kept) and the sheet says
  `COLLECTING SINCE <time>`.
- **Scale.** 1 height unit is the smallest of 6 / 8 / 11 / 16 / 22 / 33 / 44 km/h that keeps the
  window's top gust under 7 units (the archive uses 22). The datum is lettered from the same
  number, so heights stay readable in km/h. Floor radii are fitted once against the whole range
  the transform can produce (every bearing, max flare, lean and twist: `envelope: true`), so the
  plan does not change size when new data arrives and walls cannot intersect whatever the wind does.
- **Lettering.** Title `LIVE · VICTORIA HARBOUR · AXONOMETRIC`; the clock shows the HKT time of
  the slot being played (the latest reading at the end of each pass); the signal board shows the
  signal number from `now.json` if one is up, else the names of the warnings in force, else
  `NO WARNINGS`; under the clock: latest reading, `UPDATED N MIN AGO` (violet after 45 min),
  temperature / humidity / lightning; the credit line comes from `now.json`.
- **Fallback.** If the live feed cannot be read on first load, the page builds the Saola archive
  from `../data/hk-weather.json` and says `LIVE FEED UNAVAILABLE · SHOWING ARCHIVE` on the sheet.
  A failed refresh after a good load keeps the live window it has (the age indicator ages).
- **Performance.** Half density and 3 bands, as in the preview: about 25 ms per frame. The
  envelope fit costs about 1 s on first load and is reused on refresh.
- **Browser support.** `scene.js` imports the house palette with an import attribute
  (`with { type: 'json' }`): Chrome/Edge 123+, Safari 17.2+, Firefox 138+.

Local check (paths mirror Pages): serve the repo root with any static server, e.g.
`npx http-server . -p 8140` from the repo root, and open
`http://localhost:8140/projects/04-trusswall/live/`. `test/live.test.js` covers the transform
(archive output unchanged, gaps kept, no wall overlap under the envelope fit, live frames render).

## Files

```
src/geometry.js   vec3 / mat3, seeded RNG, superellipse + Catmull-Rom curves, periodic noise,
                  ruled-surface sampling, ruling rotation, axonometric projector
src/svg.js        ~60-line SVG string builder (el, path, segments, text, doc, colour mix)
src/scene.js      dataset prep, timeline, grid / walls / labels layers, painter's sort
scripts/render.mjs   worker-thread pool → resvg → ffmpeg stdin; poster, stills, layers
scripts/serve.mjs    zero-dep static server for index.html (also serves ../../shared/ at /shared/ for the palette json + font)
scripts/make-dense.mjs  seeded generator for data/cells-dense.json
scripts/fetch-data.mjs  HKO feeds from the DATA.GOV.HK historical archive → data/raw/ → data/hk-weather.json
scripts/make-hk.mjs     real data → data/cells-hk.json (cells + per-slot series + clock)
data/hk-weather.json    processed observations (60 KB, committed)   data/raw/  cached snapshots
src/hk-cells.js   hk-weather.json -> cells (pure; used by make-hk.mjs and live/)
live/index.html, live/live.js   static live page (rolling 24 h from the live-data branch)
data/cells-hk.json      15 station cells (default)   data/cells.json  17 hand-placed   data/cells-dense.json  28 generated
index.html        live preview: frame scrubber, azimuth, twist ×, breath, dataset, density
test/geometry.test.js   10 tests · test/hk.test.js  4 tests (no overlap in any frame, gust fidelity, band/order geography, determinism)
```

## How it works

**1 · Data → cells.** `data/cells.json` defines the grid (`nx`, `ny`), the view (preset,
base azimuth, orbit range), hatch settings and a list of cells. Each cell has a plan
centre `c`, radii `r`, height `h`, `twist` (degrees), optional `shape` (`superellipse` |
`catmull`), `exp`/`topExp`, `flare`, `rot`, `gap`. Anything omitted falls back to
`defaults`. Every random number (curve noise, Catmull-Rom control jitter, growth order) comes
from a seeded mulberry32 RNG, and every motion is a function of the frame index, so a frame
renders byte-identically every time (there's a test for that).

**2 · Two closed curves per cell.** The *floor* curve is a superellipse
`|x/a|ⁿ + |y/b|ⁿ = 1` (n=2 ellipse, n→∞ rectangle, n≈1 diamond) or a closed Catmull-Rom
spline through jittered points, multiplied by a smooth *periodic* noise (a few seeded sine
harmonics, so `noise(0) = noise(1)` and the curve closes without a seam). The *top* curve is
the same idea but scaled by `flare`, with its own exponent (default 1.15 → rounded diamond),
rotated by `topRot + twist`, optionally shifted.

**3 · Ruled surface.** For `t = i/N` we take `A = floor(t)` at z=0 and `B = top(t)` at
z=h; the segment A→B is one *ruling*. The wall is the union of all rulings, i.e.
`S(t, v) = (1−v)·A(t) + v·B(t)`. Because the top ring is rotated relative to the floor, the
rulings lean, and a ring of leaning straight lines pinches into a hyperboloid-like waist:
every curve you see is made of straight lines (that's what makes it a buildable "truss
wall"). `N` is proportional to the floor perimeter (`hatch.density` rulings per grid unit).
A `gap: [t0, t1]` leaves part of the perimeter open, producing a C-shaped ribbon with N+1
rulings and dark end edges.

**4 · Parallel vs radial.** `rulingRotation()` measures how fast the ruling *direction*
turns per unit of floor arc length (angle between neighbouring rulings ÷ their spacing). On
a cylinder/cone it is ~0 (parallel field); where the surface twists it is large (rulings
fan). That score, normalised per cell, plus a travelling Gaussian band (the "colour sweep")
plus a little hash dither, is thresholded per ruling: above → cyan and drawn at double
density (an interpolated half-ruling), below → parallel (paper; magenta on the strongest-gust wall).

**5 · Axonometric projection matrix.** One 3×3 matrix per frame: `P = V · Rz(azimuth)`.
For the orthographic presets

```
      ⎡ 1     0       0    ⎤   row 0: screen right
V  =  ⎢ 0   sin e   cos e  ⎥   row 1: screen up
      ⎣ 0   cos e  −sin e  ⎦   row 2: depth (bigger = farther)
```

with elevation `e = asin(tan 30°) ≈ 35.26°` for `iso30` (at azimuth 45° both plan axes leave
the origin at exactly 30°, the 30°/30° isometric; the unit test checks this) or 45° for
`dimetric`. `plan45` is the planometric/military oblique `V = [[1,0,0],[0,k,1],[0,1,−1]]`:
the plan is only rotated, verticals stay vertical at true length. Screen coords are
`sx = cx + s·row0·p`, `sy = cy − s·row1·p`. Scale `s` and centre are fitted **once** to the
union of bounds over the whole orbit, so the drawing never zooms. Because projection is
linear, a point v of the way up a ruling projects to v of the way along the projected
segment, growth, bands and half-rulings are lerped directly in screen space. The same matrix
lays text flat on the plan: tick labels use an SVG `matrix(a b c d e f)` built from the
projected X and Y unit vectors.

**6 · Painter's algorithm.** Each wall is diced into patches of `strip` rulings ×
`bands` height bands. A patch is emitted as: an opaque night-tinted filled polygon (the occluder),
then its paper / cyan hatch segments, then its edge curves (paper or cyan top edge, storm floor edge).
All patches of all cells are sorted by mean corner depth, far → near, and concatenated, so
nearer ribbons paint over farther ones. Small patches keep the sort robust where walls of
neighbouring cells interlock; it cannot resolve surfaces that actually *intersect*, so cell
sizes/flare in the data are chosen so neighbours never touch (the dense generator enforces
this by spacing). Each patch draws only its *own* rulings (the shared border ruling belongs
to the next patch) so seams don't double up.

**6b · Data clock (cells-hk.json).** A cell may carry a `series` (one value per 10-min slot
for `h`, `rot`, `twist`, `topScale`, `shift`, `thr`). `slotOf(frame)` maps frame 0…359 onto
slot 0…144; `cellAt(cell, slot)` lerps those values and returns an ordinary cell, so the
ruled-surface, colour and painter's code is unchanged. Floor curve and ruling count N stay
fixed (rotation doesn't change perimeter), which keeps the hatch from shimmering. In live mode
the radial score is the original one; only its threshold comes from rainfall, and the
travelling colour band and breathing are switched off, colour and twist come from the data.

**7 · Animation (12 s @ 30 fps).** *(cells-hk: grid draws in over 1.8 s, walls rise ruling by ruling in a
0.5–4.9 s wave while the 24 h clock already runs; same ±12.5° orbit.)*
- 0–2.6 s: grid lines draw in with per-line staggered `stroke-dasharray = L` /
  `stroke-dashoffset = L·(1−ease(p))`, where L is the line's projected length that frame;
  tick labels fade in behind them; dashed footprints appear.
- 1.5–8.9 s: cells start in a diagonal wave from X01/Y01. Inside a cell the growth front
  travels around the perimeter: ruling j grows with `easeOutQuart(g·(1+s) − s·j/N)` so walls
  rise ruling by ruling.
- whole clip: azimuth = base ± 12.5° (`easeInOutCubic`), breathing twist
  `breath · sin(2πt/6 s)` (eased in), colour band sweeping across the plan.
- callouts pop once each cell is complete; title block, legend and datum fade in early.

**8 · Frame piping.** `scripts/render.mjs` is both the coordinator and the worker
(`worker_threads`). Each worker owns its own prepared dataset and resvg; the main thread
hands out frame indices with a bounded look-ahead, re-orders the returned PNG buffers and
writes them strictly in order to `ffmpeg -f image2pipe -c:v png -i -` (respecting stdin
back-pressure), which encodes `libx264 -pix_fmt yuv420p -crf 15 -tune animation`. No frame
files touch the disk. ~0.9 s per frame per core; ~30–40 s for the whole clip on 12 workers.

## What is reusable

- `geometry.js`, drop-in axonometric projector (`makeProjector`) with depth, closed
  curve toolkit, seeded RNG, ruled-surface sampler. Zero deps, browser + Node.
- `svg.js`, string SVG builder with precision control; good for any generative print/plot.
- `render.mjs`, generic "deterministic frame function → parallel resvg → ffmpeg pipe"
  harness plus the layer-export/manifest contract; swap `buildFrame` for another scene.

## Things to try

- `--preset plan45` for a 45° planometric sheet, or `dimetric` for a steeper look.
- In `cells.json` set `"topExp": 0.8` (concave astroid tops with cusps), `"flare": 1.6`, or
  `"twist": 90` on one cell to see the hyperboloid waist collapse to a point.
- `"shape": "catmull"` + higher `"noise"` for organic, irregular cells.
- `hatch.density` 30+ and `hatch.bands` 8 for a print-resolution poster SVG.
- `hatch.radialThreshold` 0.4 → mostly cyan; 0.95 → almost all parallel.
- `node scripts/make-dense.mjs 123` → a different dense field; then render it.
- Draw the floor *and* top curves as a second, perpendicular hatch family
  (lerp between rulings at fixed v) for a woven, double-ruled look.
- Replace the centroid painter's sort with a BSP/patch splitting pass to allow
  intersecting cells (the reference drawings' shared walls).
