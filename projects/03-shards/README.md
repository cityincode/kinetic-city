# 03: SHARDS · exploded city

Chapter 03 of **KINETIC CITY: Hong Kong in real data**, now a parallel reading of one
real place: **Central → Mid-Levels → The Peak, Hong Kong Island** (`shared/place.json`).

Drawn in the series house style, **Neon and typhoon** (`shared/HOUSE_STYLE.md`): a night
harbour and night sky with a faint magenta glow at the horizon, storm-grey blades lit by the
city, paper hairlines, sparing violet and magenta data accents, cyan data lines, flying
fragments, grain, a rolled camera trucking right and rising. Type is JetBrains Mono. The
shards are the record:
Every slab is one real building from the Lands Department building register, with its
surveyed footprint, base level and roof level. The faceted storm-grey massif is the real 5 m
terrain model, rising from the harbour to The Peak (552 mPD). The night plane is
Victoria Harbour, cut by the real (OSM) coastline of the reclamation, drawn in cyan.

The "explosion" is now a reading of the record. At first only the building plans lie on
the hill. Then the 1,872 structures with **no occupation permit on record** rise as a wave
climbing from the waterfront (Two IFC goes first). After that the 3,716 permitted
buildings rise **in the order of their Occupation Permit year, 1948 → 2026**, and a small
counter shows the year. As each building lands it lifts off its plot (by 12 % of its height
plus 6 m) and tips down the real fall line of the ground beneath it. Towers on the steep
Mid-Levels splay, and flat reclamation stays upright. Splinters break off the facades and
fly out, and the roof plates of the tallest towers peel away toward the lens.

| | |
|---|---|
| Tech | Python 3.10, numpy (all geometry maths, vectorised), Pillow (rasterising), ffmpeg (H.264); data fetch with stdlib `urllib` only |
| Output | `renders/03-shards.mp4`: 1920×1080, 30 fps, 12 s, H.264, yuv420p |
| Poster | `renders/03-shards-poster.png` (t = 10 s) |
| Layers | `renders/layers/L0_sky … L4_fg/frame_00000.png` + `manifest.json` |
| Data | `data/hk-buildings.json` (5,588 buildings), `data/hk-terrain.json` (30 m DTM grid + coastline), `data/city.json` (art direction) |

## Data

All fetching is in `src/shards/fetch.py`. Every request sends `User-Agent:
kinetic-city-portfolio/1.0`. Calls are spaced at least 1 s apart, and everything is
cached in `data/raw/` (git-ignored, ~44 MB). The renderer only reads the two small
processed files, so it works offline. Retrieved 2026-12-08.

| Dataset | Source / URL | Licence / terms | Fields used |
|---|---|---|---|
| **Building** (LandsD iB1000 building register) | CSDI portal WFS `landsd_rcd_1637211194312_35158` (`csdi:Building`), listed on DATA.GOV.HK as *hk-landsd-openmap-landsd-building* | DATA.GOV.HK Terms and Conditions of Use (free reuse with attribution: "Lands Department, HKSAR") | footprint polygon, `BaseHeight`, `TopHeight` (mPD), `Storeys`, `BuildingBlockType`, `BuildingNameEN` |
| **Occupation permits** (same WFS) | `csdi:BuildingRelateOPStructure` → `csdi:OPStructure` → `csdi:OP` (paged, 10,000 rows per call) | as above | `OPDate` (earliest permit per building) |
| **Digital Terrain Model, 5 m** | LandsD, `https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip` (28.7 MB; HK1980 Grid ASCII) | DATA.GOV.HK terms | elevation, mPD |
| **Coordinate conversion** | Geodetic Survey of HK, `https://www.geodetic.gov.hk/transform/v2/` (9 control points) | DATA.GOV.HK terms | WGS84 → HK1980 Grid |
| **Coastline** | OpenStreetMap `natural=coastline` via Overpass API | © OpenStreetMap contributors, ODbL | way geometry |

**Counts and honesty.** The bbox holds 5,588 LandsD buildings. 5,229 have surveyed
`TopHeight − BaseHeight`. None needed the `storeys × 3.2 m` estimate (that path exists in
the code and would be marked `storeys_x3.2`). For 359 structures (open-sided shelters,
temporary structures and one tower) LandsD publishes no height or storey count. These are
**assumed** to be one 3.2 m storey, marked `assumed_1_storey`, and drawn translucent with
a paper outline so they read as uncertain. 3,716 buildings (66 %) link to an Occupation
Permit date. The other 1,872 are not dated by us. "No permit on record" does **not** mean
"old": it covers pre-1950s fabric, government buildings and structures exempt from OPs.

**How the code transforms them.**
* Lon/lat → local metres with the shared equirectangular projection. Each footprint
  becomes an **oriented bounding box** (minimum-area rectangle over the convex hull), giving
  `cx, cy, length, width, angle`. The slab stands on `BaseHeight` and is `TopHeight −
  BaseHeight` tall (vertical exaggeration 1.0).
* The DTM is streamed out of the zip; only the rows and columns of our window are parsed.
  It is placed with an affine fit to the 9 geodetic control points (residual 0.26 m) and
  bilinearly resampled to a 30 m grid (93 × 104 samples, −2 … 551 mPD). Sea is 0.
* The coastline is clipped to the bbox (Kowloon is dropped) and simplified to 2 m. Each
  building's distance to it orders the first, undated wave.
* The **lean** comes from the ground. The grid is blurred about 90 m and its gradient gives
  the fall line and slope, and every building tips by `slope × 1.0` down that line.
* Colour: storm greys (storm, storm/night_hi and storm/storm_hi mixes, night_hi) are dealt
  per building by seeded dice. Two accents come from the data instead: permits before 1960
  (298 buildings) are **violet**, permits from 2022 on (64 buildings) are **magenta**. All
  colours are read from `shared/house-style.json` (see Palette below).
* **Shard style** (`shard_style` in `data/city.json`, a drawing convention like vertical
  exaggeration): every shard is still one real building at its real position, in its
  real orientation, lifting at its real permit year, and taller buildings are still
  taller. But each is drawn as a blade. It is thinned across its short side to
  18–42 %, and stretched upward 1.25× for the lowest up to 2.3× for the tallest
  (×√(h / h_max)). Some towers over 40 m taper, all shear slightly, and the whole field
  fans out up to 22° away from a point in the harbour, on top of half its real fall-line
  lean. Set `shard_style` to `null` to see the buildings at true proportions.
* **Not data** (drawing conventions, seeded): the lift height, the ±3° lean noise, the
  3,200 facade splinters and 46 air hairlines (each anchored to a real building), the
  flight of the roof plates, and the per-shard tint.

Credit in the render (small, bottom-left): `DATA: LANDS DEPARTMENT, HKSAR (BUILDINGS,
OCCUPATION PERMITS, 5 M DTM) · © OPENSTREETMAP CONTRIBUTORS (COASTLINE) · 2026`.

## Run

From `projects/03-shards/` (Windows PowerShell shown; in bash use `PYTHONPATH=src python …`):

```powershell
pip install -r requirements.txt          # numpy + Pillow; ffmpeg must be on PATH
$env:PYTHONPATH = "src"

python -m shards.cli fetch               # download into data/raw/ (cached) + write data/hk-*.json
python -m shards.cli fetch --offline     # only re-process the cached raw files
python -m shards.cli fetch --refresh     # re-download everything

python -m shards.cli                     # poster + full video (≈5 min on 18 workers)
python -m shards.cli --poster            # poster only
python -m shards.cli --still 4.5 --scale 0.5          # one quick preview still at t = 4.5 s
python -m shards.cli --layers            # depth-plane PNG sequences (960×540, scale 0.5)
python -m shards.cli --layers --scale 1 --grain       # full-size layers with grain baked in
python -m shards.cli --workers 8 --frames 90          # fewer processes / a short test cut

python -m pytest tests                   # or: python tests/test_geometry.py
```

Output is deterministic. All randomness comes from the seed in `city.json`, through named
streams (`rng.py`), and the grain is seeded per frame index.

## Files

```
src/shards/
  fetch.py     download (urllib, cached, rate-limited) + processing -> data/hk-*.json
  geo.py       lon/lat -> local metres -> scene, oriented boxes, polyline distance,
               Douglas-Peucker, marching-squares contours
  rng.py       named, seeded numpy streams (scene) + frame-indexed streams (grain)
  camera.py    pinhole camera, rotations, easing curves, keyframed Hermite camera track
  geometry.py  slab solids, planar fragments, face normals, near-plane clipping,
               the Terrain sampler (bilinear height, fall line) and its triangle mesh
  layers.py    the five depth planes and the manifest writer
  render.py    Scene (buildings, terrain, splinters, plates, hairlines from the data),
               per-frame animation, painter, supersampling, grain, captions
  cli.py       argparse entry point (incl. `fetch`), process pool, ffmpeg pipe, layer export
data/city.json            everything art-directable
data/hk-buildings.json    processed LandsD buildings (committed, ~680 KB)
data/hk-terrain.json      processed 30 m DTM + coastline (committed, ~45 KB)
tests/test_geometry.py
```

## How it works

### 1. From real coordinates to the scene

`geo.py` uses the same projection as every chapter:
`x = (lon − 114.155) · 111320 · cos(22.2775°)` (east) and `y = (lat − 22.2775) · 110540`
(north), in metres, with z in mPD. The viewer stands in the harbour looking **south** up
the hill, so the scene axes (camera convention +x right, +y up, +z away) are
`X = −east, Y = mPD, Z = −north`. Facing south, west is on your right, so The Peak sits to
the right of Central and further away. `tests/test_geometry.py` pins this with Two IFC
and Victoria Peak.

A footprint's long side at angle `a` (from east toward north) becomes a slab yaw of
`π − a`, which lines the slab's local x axis up with the flipped direction `(−cos a, −sin a)`.

### 2. Building the scene (once)

* **Terrain** (`geometry.build_terrain_mesh`): the 30 m grid is triangulated. Each cell is
  split along the diagonal with the smaller height difference, so ridges stay crisp. Cells
  entirely at sea level are dropped, because the harbour is the backdrop plane. Facets get
  night massif shading: flat Lambert night_hi (shadow) → storm → a storm/storm_hi mix
  (lit), a faint magenta-glow cast and storm_hi hairline edges on a few.
* **Buildings**: each one is an 8-vertex slab (`slab_local`) with length × width from its
  oriented box and its real height, anchored at `(X, BaseHeight, Z)`. Its footprint
  corners are dropped onto the terrain to make the **plan** quad drawn beneath it.
* **Order of rise** (`delay`): undated buildings get `0 … 1.6 s` by rank of distance to
  the coastline. Dated ones get `1.9 + (year − 1948)/(2026 − 1948) · 5.1 s`. A 0.12 s
  jitter is added to both.
* **Lean**: `Terrain.fall()` gives the downhill unit vector and slope angle (from the
  blurred grid). The slab's up axis tips toward that direction by `slope · tilt_per_slope`.
* **Splinters**: 1,800 flat skewed quads. Each is attached to a real building (chosen with
  probability ∝ height^1.3), sized from its footprint, and sent out along that building's
  fall line and upward. **Roof plates**: the 60 tallest roofs. The 7 tallest are aimed at
  points a few hundred metres in front of where the camera ends, so they sweep through the
  foreground plane.
* **Hairlines**: the OSM coastline on the water (cyan), contours every 50 m traced by
  marching squares on the DTM (storm, every 100 m cyan_lo), cyan plumb lines from the 8
  tallest roofs to their plots, and long paper / cyan / magenta air lines from tall roofs.

### 2b. Animation (per frame, pure function of t)

For each building `p = clamp((t − start − delay)/1.5 s)`:

```
height = h · ease_out_back(p / 0.55)            # extrude out of the plan, slight overshoot
off    = ease_out_quart(smoothstep(0.3, 1, p))  # then lift off and lean
anchor.y += lift · off ;  tilt = tilt_final · off
```

Plans are drawn in a dark storm grey, and once a building lifts they deepen to a night_lo
"shadow" of the plot. Splinters fly `start → final` on `ease_out_quart`, then keep drifting
and spinning. Roof plates leave 0.25 s after their tower lands.

### 3. The camera and projection

A camera is a position **C** plus a rotation `R = Ry(yaw) · Rx(pitch) · Rz(roll)` whose
columns are its right/up/forward axes. A world point goes to camera space with
`Pc = Rᵀ (P − C)` and then to pixels with the perspective divide:

```
f  = (W/2) / tan(hfov/2)
sx = W/2 + f · Pc.x / Pc.z
sy = H/2 − f · Pc.y / Pc.z
```

The roll (−12° → −16.5°) produces the strong diagonal horizon, as in the first batch. The camera is keyframed in
`city.json`. Each channel (x, y, z, yaw, pitch, roll, fov) is a **cubic Hermite spline**.
Interior tangents are finite differences of the neighbouring keys (Catmull-Rom style), so
the move never stops at a key. The end tangents are zero, so the whole move eases in and out.

### 4. Depth planes and parallax

Every element belongs to one of five planes (`layers.py`): `L0_sky`, `L1_far` (harbour
plane, upper slopes and The Peak, z > 150 m south of the origin), `L2_mid` (Mid-Levels,
−560 … 150), `L3_near` (the waterfront reclamation of Sheung Wan / Central / Admiralty,
its reflections and coastline) and `L4_fg` (the 7 roof plates thrown at the lens).
Membership comes from each element's scene z (`layer_bands` in `city.json`). Terrain
facets are split the same way, so each plane holds its own piece of the hill.

Parallax is not faked per plane. It falls out of the `÷ Pc.z`: when the camera trucks
sideways by d, a point at depth z moves `f·d/z` pixels on screen. The waterfront at about
1.5 km therefore slides roughly twice as fast as The Peak at about 3 km.

Drawing is a **painter's algorithm**. Planes go far → near. Inside a plane, terrain
facets, plans, buildings, splinters and ground hairlines are sorted **together** and drawn
back to front, so a spur of the hill can hide the buildings behind it. The keys are chosen
so that what stands on something is drawn after it: a facet sorts by its *farthest*
vertex, a building by the mean depth of its *base*, a plan just behind its building, and
a hairline segment by its farthest end. For a slab
only the faces whose outward normal points toward the camera are drawn
(`dot(n, centre − C) < 0`). That is back-face culling, and for a convex solid it also means
the faces never overlap each other. Any face crossing the near plane is clipped with
Sutherland–Hodgman before projecting.

### 5. Shading and the painterly pass

* Face colour = `mix(shadow, lit, clamp(1.25 · max(0, −n·L))^0.8)`. The buildings are lit
  by the city at night: *lit* is the building's colour pushed 35 % toward storm_hi, and
  *shadow* is the same colour pushed 80 % toward night_hi. Violet and magenta buildings are
  pushed less (10 % / 45 %) so their accent survives in shadow. This gives each slab 2–3
  tones from one light direction. Large faces are up-lit from the street (darker at the
  top, brighter at the base).
* **Aerial haze**: `mix(colour, haze, max · (1 − e^(−dist/distance)))`.
* **Sky and ground** are computed per pixel from the camera's view rays, so they follow
  roll and pitch exactly. Sky colour depends on ray elevation (night_hi horizon → night_lo
  zenith) plus a faint magenta glow at one azimuth. Each ground pixel's distance
  `C.y / −ray.y` drives a night_lo → night gradient and faint world-anchored streaks with
  a cyan shimmer on the crests. The haze is a lifted night_hi/storm mix, so distance still
  reads as lighter on the dark ground.
* **Reflections**: waterfront buildings (base < 12 mPD, within 160 m of the coastline)
  are mirrored through the water surface y = 0 and painted as translucent neon
  silhouettes: cyan for most, magenta under the newest permits (and a seeded fifth of the
  rest), violet under the oldest.
* **Gradient fills**: any face covering more than 0.15 % of the canvas is filled with a
  vertical gradient instead of a flat colour. The polygon is rasterised into a bounding-box
  mask, and a numpy gradient is pasted through it.
* **Linework**: one hairline per real storey on facades with room for it (every k-th
  storey otherwise, in a paper tint), paper hairline outlines on 30 % of buildings (and on
  all assumed-height ones) and on some massif facets, terrain contours, the coastline, and
  long paper/cyan/magenta hairlines in the air.
* **Captions** (full render only, never in the layers), set in JetBrains Mono
  (`shared/fonts/JetBrainsMono-VF.ttf`, variable font): the data credit bottom-left
  (Regular, 12 px at 1080p, paper at 70 %) and the live permit year bottom-right (Medium,
  15 px, uppercase, tracked 0.08 em).
* **Supersampling**: everything is drawn at 2× (3840×2160) and reduced with a 2×2 box
  filter (`Image.reduce`). Each output pixel is the mean of 4 samples, which anti-aliases
  every polygon edge and hairline. Pillow's own polygon fill is aliased.
* **Grain pass** (numpy, at final size): a static low-frequency mottle (±1.2 %), a
  soft vignette, and Gaussian luma grain re-seeded from the frame index.

### 6. Rendering and piping to ffmpeg

`cli.py` opens `ffmpeg -f rawvideo -pix_fmt rgb24 -s 1920x1080 -r 30 -i - … libx264
-pix_fmt yuv420p` as a subprocess. A `multiprocessing.Pool` renders frames, and each worker
builds the same seeded `Scene` once. `pool.imap` returns frames **in order**, and each one's
raw bytes go straight into ffmpeg's stdin. No frame ever touches the disk, and ffmpeg
encodes while Python renders.

### 7. Layer export (for 05-ASSEMBLY)

`--layers` renders each plane alone. The canvas starts black and the painter records
coverage in an alpha mask (opaque fills and translucent strokes are tracked separately).
On black, the RGB canvas is already *premultiplied* by coverage, so after the same 2× box
reduce the straight RGBA is just `rgb / alpha`. The camera move is **baked in** to every
plane (`"camera": "baked"` in the manifest). Stacking L0 → L4 reproduces the full render
(without grain), and AE can add extra z-separation on top. Default export is 960×540
(`"scale": 0.5`) at all 360 frames, with no grain, to keep the PNGs small and let AE add
grain once over the composite.

## What is reusable

* `camera.py`: a dependency-free pinhole camera plus Hermite keyframe track for any
  numpy/Pillow 2.5-D piece.
* `geometry.quad_normals`, `clip_near`, `slab_local`, `lean_basis`: batched solid
  construction, culling and clipping.
* The `Painter` (premultiplied-on-black alpha trick) and the ffmpeg-pipe + ordered `imap`
  render loop.
* `rng.make_rng(seed, *names)`: named, independent, reproducible random streams.

## Things to try

* **Another place**: change `shared/place.json`'s bbox and run `fetch`. The building
  register, DTM and coastline cover the whole territory. Then move the camera keys.
* **Order of the explosion**: `timeline` sets the windows for the undated wave and the
  permit years. Sorting by height or by `dist_coast_m` instead is a single line in
  `_build_buildings`.
* **More violence**: `explosion.tilt_per_slope` 1.5–2 makes the Mid-Levels fan like a struck
  crystal. `lift_per_height` 0.3 opens the gaps between the plans and their buildings.
* **Vertical exaggeration**: `vertical_exaggeration` 1.3 makes the hill and the towers
  steeper together. It stays honest, because it is documented and applied uniformly.
* **Palette**: every house colour (palette + tints from `shared/house-style.json`, which
  `load_config` reads via `house_style`) is available by name. `palette` in `city.json`
  only adds chapter mixes (`["storm", "storm_hi", 0.5]`), and `sky` / `ground` / `haze`
  name house colours or mixes instead of repeating hex. `palette_weights` deal them;
  `buildings.old_before` / `new_from` move the violet and magenta data accents. Mapping
  from the first-batch names: ice → storm/storm_hi, slate → storm, paper (fill) → storm
  mixes (paper is now line and type only), deep-blue plane → night, lilac sky → night_lo,
  warm accents → violet, signal-red → magenta, ink lines → paper, red plumb lines → cyan.
* **Splinters**: `fragments.count`, `distance`, `size`, `drift`, `air_lines`.
* **Painterly knobs**: mottle and grain amounts in `Scene.post`, the gradient-fill
  threshold `big`, and `buildings.outline_fraction`.

