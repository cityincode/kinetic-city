# 02: CROWD · isometric megastructure · Central → Mid-Levels

Chapter 02 of **KINETIC CITY**. The same flat isometric line drawing as the first
version, stacked decks with railings, triangulated roofs and canopies, geodesic domes, lattice
towers, banded conveyor tubes, thousands of tiny figures, now in the series' **"Neon and
typhoon"** house style (`shared/HOUSE_STYLE.md`): night `#0E1A2B` ground, dark `night_hi` deck
and roof fills with paper `#EDEAE2` edge lines, storm-grey columns and furniture, a magenta
escalator and a few magenta tower roofs/domes, cyan for detector-driven things (covered-bridge
tubes, the odd highlighted figure, HUD curves), violet for "now" and each detector's daily peak.
Colours are imported from `shared/house-style.json` (`src/materials.js › PAL`); the HUD and
credit are set in JetBrains Mono (`shared/fonts/`). But the
megastructure is no longer invented: it is laid over the **real ground of Central, Hong Kong**.
Podium decks stand where OpenStreetMap has buildings and stack as high as those buildings are
tall; the walkway decks (magenta_lo fascia) are Central's real elevated footbridges; the banded tubes are its
real covered footbridges and the Central–Mid-Levels Escalator; the ground steps up in terraces
following the Lands Department terrain model, from the harbour wall to Mid-Levels. Over 12 s the
camera climbs the escalator while one real day (Tue 17 Nov 2026) passes; the crowd swells and
thins with the **vehicle counts** of four Transport Department road detectors (a labelled proxy:
there is no open hourly pedestrian count for Central).

![poster](renders/02-crowd-poster.png)

## Live

**https://cityincode.github.io/kinetic-city/projects/02-crowd/live/** is the same city running in
real time. Instead of a 12 s fast-forward day:

- the clock is the current time in Hong Kong (HKT) and the escalator follows its real timetable;
- each zone's crowd follows the **latest reading** of its Transport Department detector, fetched
  from `https://raw.githubusercontent.com/cityincode/kinetic-city/live-data/hk-traffic.json`
  (plus `now.json` and `hk-weather.json`), which the `live-data` GitHub Action
  (`shared/live/collect.mjs`) refreshes every 10 minutes. The page refetches every 10 minutes
  without a reload and the figures ease toward each new value over a few seconds;
- **REPLAY LAST 24 H** scrubs the 10-minute readings of the rolling window in 30 s.

Honesty rules (`src/live-data.js › resolve()`): a value is shown as `LIVE hh:mm` when it is in the
latest reading, `LAST LIVE hh:mm` when that detector had no valid value in the latest reading but
did in the last 24 h, and `ARCHIVE TUE 17 NOV` (violet) when there is no live value at all; then
the archived day in `data/hk-traffic.json` is used at the current hour. If no detector has live
data (feed down, or collection has not started), the HUD says **ARCHIVE DAY · LIVE FEED
UNAVAILABLE**. Gaps stay gaps in the sparklines (cyan = live readings, dotted = archived day).
The numbers are still vehicles per hour, a proxy for the rhythm of the street, not a count of people.

Weather is read, not invented: HKO warnings in force are listed in violet; when HKO's last hourly
rainfall for Central & Western is above 0 mm a faint cyan rain hatch crosses the city (stronger
with more rain); when HKO reports lightning over Hong Kong and Kowloon there is a faint flash every
20-40 s (only the on/off is data, the timing is decorative).

Build (output is committed, Pages serves it as plain files; all paths are relative):

```bash
npm run build:live    # live-src/index.html + src/live.js -> live/   (vite.live.config.js)
npm run dev:live      # dev server, opens http://localhost:5173/live-src/
#   live/?offline     # skip the fetch: shows the archive fallback
```

The live page does not use `src/main.js`, `src/hud.js` or `vite.config.js`, and `npm run render` is
unchanged: the offline render stays deterministic.

## Data

| What | Source | Licence / terms | Used for |
|---|---|---|---|
| Buildings (footprint, `height`, `building:levels`, `building`), highways (incl. `bridge`, `layer`, `covered`, `conveying`), coastline, piers, parks | **© OpenStreetMap contributors**, via Overpass API (`overpass-api.de`) for the `shared/place.json` bbox | ODbL 1.0, attribution required | podium decks + their height, footbridge decks, covered-bridge tubes, the escalator tube, flyovers, harbour edge, parks |
| 5 m Digital Terrain Model (`Whole_HK_DTM_5m.zip`, ESRI ASCII grid, HK1980 Grid) | **Lands Department, HKSAR**, DATA.GOV.HK dataset `hk-landsd-openmap-5m-grid-dtm` | DATA.GOV.HK Terms and Conditions (free use with attribution) | the terraces (ground level of every cell) and the slope of the escalator tube |
| Traffic Speed, Volume and Road Occupancy, raw 30-s data (`rawSpeedVol-all.xml`) + detector locations (`traffic_speed_volume_occ_info.csv`) | **Transport Department, HKSAR**, dataset `hk-td-sm_4-traffic-data-strategic-major-roads`, past versions via the DATA.GOV.HK **historical archive API** | DATA.GOV.HK Terms and Conditions | hourly vehicles/hr → `data/footfall.csv` → crowd density, tube speed, HUD |
| Escalator timetable (downhill 06:00–10:00, uphill 10:00–24:00, closed 00:00–06:00) | Transport Department published operating hours |, | direction the escalator tube's bands scroll |

Retrieved 2026-12-08 (OSM snapshot timestamp is stored in `data/hk-central.json`).

**What the numbers are.** `data/footfall.csv` keeps the old interface (`hour,zone_a..zone_d`) but now
holds **vehicles per hour** (all lanes, both counted only when every lane reported `valid=Y`) for
Tuesday 2026-11-17 at:

| zone | detector | road |
|---|---|---|
| A | AID03103 | Connaught Road West near Sun Yat Sen Memorial Park – Northbound |
| B | AID04105 | Connaught Road West Flyover near Central Police Station – Eastbound |
| C | AID04218 | Connaught Road West Flyover near Shun Tak Centre – Westbound |
| D | TDSIEC10001 | Harcourt Road near Tim Mei Avenue – Eastbound |

Each hour is estimated from 6 archived snapshots (≈ :00, :10 … :50; each snapshot holds two
30-s periods): `veh/h = Σ volume / Σ seconds × 3600`. These are the closest open detectors to the
study area; they count **vehicles, not people**. The HUD says so (`VEHICLES / HR · TD DETECTORS`,
`… FIGURES ∝ VEH/HR (PROXY)`), and the figures are a drawing of that rhythm, not a pedestrian count.
Every cell is assigned to the detector nearest to it (a Voronoi split in metres); the HUD minimap
shows those four catchments.

**How the code transforms the ground** (`scripts/fetch-data.mjs` → `data/hk-central.json`, `src/place.js`, `src/world.js`):
- lon/lat → local metres per `shared/place.json`; the DTM is read in HK1980 Grid via the
  WGS84→HK80 datum shift + Transverse Mercator (checked to ≈1 m against TD's own detector
  coordinates), averaged to a 10 m grid; sea = right-hand side of the OSM coastline.
- The plan is rotated by the dominant bearing of Central's building edges (15°, measured from an
  edge-length histogram) so the street grid runs with the isometric axes; the viewer sits over
  the harbour, north-north-west of Central.
- One cell = 2 units = 6 m. Each cell gets a ground level = real height / 21 m (one deck level),
  so the Mid-Levels slope becomes terraces (up to 21 levels toward the Peak).
- Building footprints are rasterised; real height (or levels × 3.2 m) sets how many decks stack
  up (`<24 m`: 1, `<60`: 2, `<120`: 3, else 4). A morphological closing merges buildings less than
  ~24 m apart into block podiums ("simplified/clustered"); each higher level steps back a cell.
  Buildings ≥ 150 m also get a lattice tower (height compressed). Unknown height → 1 deck.
- Public roads carve 6–18 m gaps between podiums; elevated footways (`bridge`/`layer≥1`) become
  the magenta_lo-fascia walkway decks one level above the street, covered ones (≥ 40 m) and the
  escalator become banded tubes, flyovers become bare decks, parks become storm-grey hex groves.
- The building type (`apartments`, `commercial`, `school`…) only biases the deck colour and the
  furniture mix on top (more pavilions on residential decks, more canopies/stalls on commercial,
  domes on civic). The furniture itself is still seeded and invented, it is the drawing, not data.

Refresh / reproduce:

```bash
node scripts/fetch-data.mjs            # downloads what's missing into data/raw/ (≈40 MB, git-ignored), then processes
node scripts/fetch-data.mjs --process  # rebuild data/hk-*.json + footfall.csv from data/raw only
```

The renderer only reads `data/hk-central.json`, `data/hk-traffic.json` and `data/footfall.csv`
(committed), so `npm run render` works offline.

## Tech

- **three.js** (r187) with a custom posterised toon `ShaderMaterial`, fat screen-space lines
  (`LineSegments2`) and inverted-hull outlines
- **Vite** for dev server and build
- **Puppeteer** (headless Chrome, GPU through ANGLE/D3D11) for frame capture → **FFmpeg** (libx264)

## Run / render

```bash
cd projects/02-crowd
npm install                       # three, vite, puppeteer (Puppeteer downloads its own Chrome)

npm run dev                       # live preview at http://localhost:5173 (loops the 360 frames)
#   ?frame=165                    # freeze one frame        ?seed=42   # another city

npm run render                    # renders/02-crowd.mp4 + renders/02-crowd-poster.png  (~2.5 min)
node scripts/render.mjs --poster-only --poster-frame 165
node scripts/render.mjs --stills 0,30,60,165,300      # review PNGs -> renders/.frames/
npm run render:layers             # renders/layers/<layer>/frame_00000.png + manifest.json
node scripts/render.mjs --layers --layer-scale 1 --layer-frames 150   # full-res, fewer frames
```

Output: `renders/02-crowd.mp4`, 1920×1080, 30 fps, 360 frames (12.0 s), H.264 High, yuv420p, CRF 19 (`--crf N` to change).

### Layers (for 05-ASSEMBLY)

| layer | depth | content |
|---|---|---|
| `L0_ground` | 0.0 | harbour, terraced ground, terrace/harbour-wall lines |
| `L1_decks` | 0.35 | podium / footbridge / flyover decks, railings, columns, pavilion walls, seat/stall/park fields |
| `L2_crowd` | 0.55 | all figures |
| `L3_tubes_roofs` | 0.8 | roofs, canopies, domes, lattice towers, escalator + covered-bridge tubes |
| `L4_hud` | 1.0 | clock / vehicles-per-hour card, data credit line |

Exported as transparent PNGs, **every frame (360) at 960×540**, `manifest.json` records
`"scale": 0.5` (scale ×2 in AE). Each layer is rendered with all *other* layers drawn as
invisible depth-only occluders, so a layer only contains the pixels that are really visible
in the final frame: stacking L0→L4 with normal blending reproduces the full image, and
parallax offsets reveal (transparent → night) gaps instead of wrong overlaps.

## How it works

**0. Tubes.** Band scrolling is the integral of a speed over all earlier frames (recomputed
per frame, so still frame-pure): the escalator scrolls downhill 06–10, uphill 10–24, stops at
night; covered-bridge tubes scroll at a speed proportional to their zone's density.

**1. Isometric camera.** An `OrthographicCamera` sits on the `(1,1,1)` diagonal of its target
and looks back down it. That gives a 45° azimuth and an elevation of `atan(1/√2) = 35.264°`,
the "true isometric" angle where the X, Y and Z axes are foreshortened equally, parallel lines
stay parallel and nothing shrinks with distance. With that camera a world point projects to
screen right `u = (x − z)/√2` and screen up `v = (−x + 2y − z)/√6`. `world.js` uses exactly
these two formulas to skip generating anything the camera will never see. The camera target
eases from the Central harbourfront to the top of the escalator (both computed from the OSM
escalator line, `camAt()` in `world.js`), rising with the terraces; `zoom` goes 1.0 → 1.08.
Generation is culled to what the camera will see along that path, and every module's build delay
is the time it first comes on screen, so the city assembles just ahead of the climb.

**2. Real layout, seeded details.** See *Data* above for how the OSM / DTM layers become
decks, tubes and terraces (`world.js` sections 1–5). Everything that is not data (which
furniture sits on a deck, crowd lanes, colours within a category) still comes from a seeded RNG.
`rng.js` is mulberry32: a 32-bit integer hash that turns a seed into a
reproducible stream of numbers. The world is a 210×210 grid of 2-unit (6 m) cells; deck levels
are 7 units apart and counted from the real terrain, and per level an occupancy map records
which deck owns each cell:
- podium decks come from the building raster, cut into rectangles by `rects()` (from each free
  cell take the largest rectangle ≥ 3×3 cells, ≤ 19×19), with a 1-cell gap between neighbours;
  footbridge and flyover masks are cut the same way (thin rectangles allowed);
- each deck drops columns to whatever is below it (a lower deck, a terrace, the harbour floor);
- towers (real ≥ 150 m buildings), tubes (real covered bridges + escalator) and then
  *furniture* are placed per deck with the old "try-and-check" loop: pavilions (walls + dark
  roof), geodesic domes, canopies on posts, seat/stall fields, and empty plazas for the crowd.

Roofs and canopies are a single function `surface()`: sample a height function `h(u,v)` (hip,
vault, folded plate, saddle, pillow) on a grid, split each quad into two triangles with
alternating diagonals and add vertical skirts. Every triangle edge becomes a thin paper line,
which is what gives the triangulated "geodesic" canopies. Domes are the upper half of a
subdivided icosahedron. Tubes follow the real OSM polylines (straight runs with quadratic
Bézier fillets at the corners), fed into a `CatmullRomCurve3` + `TubeGeometry`; the shader
paints alternating bands and dark (night_lo) rings using the arc-length `uv.x × length`, and scrolls them
(`uOffset` = integral of speed, see 0.) so the conveyors move.

**3. The flat line look.** One `ShaderMaterial` shades everything: `dot(normal, light)` is
quantised to steps, so top faces are exactly the palette colour and the two visible sides
get two darker tones, mixed toward night_lo rather than black (no gradients, no lights in the scene). Deck tops add a world-space
anti-aliased grid. Box edges are collected per module into one `LineSegments2` (screen-space
quads, so the line width is constant in pixels); meshes use `polygonOffset` so lines win
the depth test. Smooth tubes get an inverted hull (back faces pushed out along the normal,
drawn paper), and the small seat/stall boxes an instanced scaled night_lo copy.

**4. Instancing.** Every figure (2 legs + capsule + head, ~300 triangles) is one instance of a
single `InstancedMesh`, ~16,000 agents, one draw call. Each frame we write a 4×4 matrix per
visible agent straight into `instanceMatrix.array` (position, facing, scale, walking bob), pack
visible agents to the front and set `mesh.count`. Agents are generated on free cells: *walkers*
get a lane (extend from a cell along X or Z until something blocks it) and ping-pong along it;
*clusters* are Gaussian clumps that stand and sway.

**5. CSV → density.** `data/footfall.csv` has 24 hourly rows of real vehicle counts for zones
A–D (one TD detector each; a cell belongs to its nearest detector, see the HUD minimap). Frame `n` maps to the hour
`(5 + 24·n/360) mod 24`, the day starts at 05:00. Values between hours come from a cyclic
Catmull-Rom spline (smooth, passes through every data point) and are divided by the global
maximum so zones stay comparable. Every agent has a fixed random threshold in 0..0.85; it is
on screen when its zone's density exceeds the threshold (with a 0.05 soft fade that scales it
in/out). So density 0.5 shows roughly the half of the zone's agents with the lowest
thresholds, and the same agents keep their places as the day goes on, no popping or
re-shuffling. The HUD (Canvas2D → `CanvasTexture` on a quad, drawn in a second pixel-space
scene inside the same WebGL canvas, so captures include it) plots each zone's 24-h curve
with a playhead.

**6. Deterministic frame capture.** No `Date`, `performance.now()` or accumulated state:
`renderFrame(n)` derives `t = n/30`, the hour, densities, intro progress
(`clamp((t − delay)/duration)` per module, with a drop / extrude / tube-grow easing), crowd
matrices and the camera directly from `n`. Live preview just calls it with a frame counter in
`requestAnimationFrame`. `scripts/render.mjs` builds with Vite, serves `dist/` with
`vite preview`, opens it in headless Chrome at 1920×1080 with a 2× supersampled drawing
buffer (`preserveDrawingBuffer: true`), and for n = 0…359 calls `captureFrame(n)`, which
renders, downsamples to 1920×1080 in a 2D canvas and returns `toDataURL('image/png')`. The
PNGs are piped to `ffmpeg -f image2pipe … -c:v libx264 -pix_fmt yuv420p`. Same seed + same
CSV ⇒ identical frames, in any order.

## Reusable bits

- `src/materials.js`, posterised toon shader (instancing aware, optional floor grid / bands),
  inverted-hull material, pixel-width line materials.
- `world.js › surface()`, triangulated parametric roof/canopy generator.
- `src/footfall.js`, CSV → cyclic spline sampler.
- `scripts/fetch-data.mjs`, Overpass + LandsD DTM crop (streamed from the zip) + DATA.GOV.HK historical-archive sampler; WGS84→HK1980 grid helper.
- `world.js › rects()`, greedy rectangle cover of a cell mask (how real footprints become decks).
- `scripts/render.mjs`, generic "Vite page → Puppeteer → FFmpeg" capture with a depth-masked
  layer exporter; any page that exposes `captureFrame(n)` / `captureLayer(n, name)` works.

## Things to try

- `?seed=7` (or change `SEED` in `main.js`) for different furniture on the same real city.
- Another day: change `DATE` in `scripts/fetch-data.mjs` (e.g. a Sunday) and re-run it.
- Other detectors: `DETECTORS` in `fetch-data.mjs` (IDs from `data/raw/td-detectors.csv`).
- `stackOf()` / `TOWER_MIN_H` in `world.js` for how real heights map to decks and towers;
  `STEP` for the terrace height; the closing radius in section 3a for more/less clustering.
- `FURNITURE` in `world.js`: furniture mix per building category.
- Camera: `CAM_L0`, `CAM_L1`, `VIEW_HALF_H` in `world.js`; try `ISO = (1, 0.8, 1)` in `main.js` for a dimetric view.
- Toon steps: the `floor(s * 6.0 + 0.5) / 6.0` line in the shader (3.0 = harsher, 12.0 = softer).
- Line weights: `LINES.heavy/light` base widths (in 1080p pixels).
