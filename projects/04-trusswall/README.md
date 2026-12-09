# 04 · TRUSSWALL — parametric ribbons

Chapter 04 of *SUPERSTRUCTURE — Cities That Never Were*. A field of curving wall-cells
stands on a labelled plan grid (X01…X40 / Y01…Y20), drawn as an axonometric technical
sheet. Every wall is a **ruled surface** — nothing but straight lines — rendered as dense
hatching: truss-pink where the rulings run parallel, truss-cyan where the surface twists
and the rulings fan ("radial arrangement"). Over 12 s the grid drafts itself in, the
walls rise ruling by ruling, the camera orbits 25° and the rulings breathe.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264).
  The exact same `src/*.js` runs in the browser preview (`index.html`).
- **Only dependency:** `@resvg/resvg-js` (prebuilt native SVG rasteriser). No framework, no
  geometry library — vector maths, curves, projection and sorting are all in `src/geometry.js`.

## Run / render

```bash
cd projects/04-trusswall
npm install

npm test                                          # node --test: projection + ruled-surface sampling
node scripts/render.mjs                           # renders/04-trusswall.mp4 + poster .png/.svg
node scripts/render.mjs --poster-only             # just the poster (frame 336)
node scripts/render.mjs --data data/cells-dense.json --out renders/04-trusswall-dense.mp4
node scripts/render.mjs --stills 60,150,336       # QA PNGs → renders/.frames/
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
| `renders/04-trusswall.mp4` | 1920×1080, 30 fps, 12 s (360 f), H.264 yuv420p, CRF 15 |
| `renders/04-trusswall-poster.png` | 1920×1080 still of frame 336 |
| `renders/04-trusswall-poster.svg` | the same frame as a true vector drawing (~3 MB, open in Illustrator/Inkscape) |
| `renders/layers/L0_grid … L3_labels/frame_00000.png` | transparent PNG sequences, 960×540, 150 f (source frames 120–269) |
| `renders/layers/manifest.json` | layer contract for project 05 (`scale: 0.5`, `sourceFrameStart: 120`) |

Layers (far → near): `L0_grid` (plan grid, flat tick labels, dashed footprints) ·
`L1_walls_back` · `L2_walls_front` · `L3_labels` (sheet border, callouts, height datum,
legend, title block). Walls are split at the depth of the plan centre; because the split is
taken from the *same* global depth-sorted list, `L1` under `L2` composites to exactly the
main render.

## Files

```
src/geometry.js   vec3 / mat3, seeded RNG, superellipse + Catmull-Rom curves, periodic noise,
                  ruled-surface sampling, ruling rotation, axonometric projector
src/svg.js        ~60-line SVG string builder (el, path, segments, text, doc, colour mix)
src/scene.js      dataset prep, timeline, grid / walls / labels layers, painter's sort
scripts/render.mjs   worker-thread pool → resvg → ffmpeg stdin; poster, stills, layers
scripts/serve.mjs    zero-dep static server for index.html
scripts/make-dense.mjs  seeded generator for data/cells-dense.json
data/cells.json         17 hand-placed cells     data/cells-dense.json   28 generated cells
index.html        live preview: frame scrubber, azimuth, twist ×, breath, dataset, density
test/geometry.test.js   9 tests (node --test)
```

## How it works

**1 · Data → cells.** `data/cells.json` defines the grid (`nx`, `ny`), the view (preset,
base azimuth, orbit range), hatch settings and a list of cells. Each cell has a plan
centre `c`, radii `r`, height `h`, `twist` (degrees), optional `shape` (`superellipse` |
`catmull`), `exp`/`topExp`, `flare`, `rot`, `gap`. Anything omitted falls back to
`defaults`. Every random number (curve noise, Catmull-Rom control jitter, growth order) comes
from a seeded mulberry32 RNG, and every motion is a function of the frame index — so a frame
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
rulings lean, and a ring of leaning straight lines pinches into a hyperboloid-like waist —
every curve you see is made of straight lines (that's what makes it a buildable "truss
wall"). `N` is proportional to the floor perimeter (`hatch.density` rulings per grid unit).
A `gap: [t0, t1]` leaves part of the perimeter open, producing a C-shaped ribbon with N+1
rulings and dark end edges.

**4 · Parallel vs radial.** `rulingRotation()` measures how fast the ruling *direction*
turns per unit of floor arc length (angle between neighbouring rulings ÷ their spacing). On
a cylinder/cone it is ~0 (parallel field); where the surface twists it is large (rulings
fan). That score, normalised per cell, plus a travelling Gaussian band (the "colour sweep")
plus a little hash dither, is thresholded per ruling: above → cyan and drawn at double
density (an interpolated half-ruling), below → pink.

**5 · Axonometric projection matrix.** One 3×3 matrix per frame: `P = V · Rz(azimuth)`.
For the orthographic presets

```
      ⎡ 1     0       0    ⎤   row 0: screen right
V  =  ⎢ 0   sin e   cos e  ⎥   row 1: screen up
      ⎣ 0   cos e  −sin e  ⎦   row 2: depth (bigger = farther)
```

with elevation `e = asin(tan 30°) ≈ 35.26°` for `iso30` (at azimuth 45° both plan axes leave
the origin at exactly 30° — the 30°/30° isometric; the unit test checks this) or 45° for
`dimetric`. `plan45` is the planometric/military oblique `V = [[1,0,0],[0,k,1],[0,1,−1]]`:
the plan is only rotated, verticals stay vertical at true length. Screen coords are
`sx = cx + s·row0·p`, `sy = cy − s·row1·p`. Scale `s` and centre are fitted **once** to the
union of bounds over the whole orbit, so the drawing never zooms. Because projection is
linear, a point v of the way up a ruling projects to v of the way along the projected
segment — growth, bands and half-rulings are lerped directly in screen space. The same matrix
lays text flat on the plan: tick labels use an SVG `matrix(a b c d e f)` built from the
projected X and Y unit vectors.

**6 · Painter's algorithm.** Each wall is diced into patches of `strip` rulings ×
`bands` height bands. A patch is emitted as: a paper-coloured filled polygon (the occluder),
then its pink / cyan hatch segments, then its edge curves (darker top edge, grey floor edge).
All patches of all cells are sorted by mean corner depth, far → near, and concatenated, so
nearer ribbons paint over farther ones. Small patches keep the sort robust where walls of
neighbouring cells interlock; it cannot resolve surfaces that actually *intersect*, so cell
sizes/flare in the data are chosen so neighbours never touch (the dense generator enforces
this by spacing). Each patch draws only its *own* rulings (the shared border ruling belongs
to the next patch) so seams don't double up.

**7 · Animation (12 s @ 30 fps).**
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

- `geometry.js` — drop-in axonometric projector (`makeProjector`) with depth, closed
  curve toolkit, seeded RNG, ruled-surface sampler. Zero deps, browser + Node.
- `svg.js` — string SVG builder with precision control; good for any generative print/plot.
- `render.mjs` — generic "deterministic frame function → parallel resvg → ffmpeg pipe"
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
