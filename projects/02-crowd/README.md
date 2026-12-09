# 02 — CROWD · isometric megastructure

Chapter 02 of **SUPERSTRUCTURE — Cities That Never Were**. A generative plug-in
megastructure drawn in a flat ink-and-paper isometric style. Stacked white decks,
coral triangulated roofs and canopies, geodesic domes, cross-braced lattice towers
and banded conveyor tubes build themselves in the first two seconds. Then a 24-hour
day passes in 12 s while thousands of tiny ink figures fill and empty four zones,
following an hourly footfall table.

![poster](renders/02-crowd-poster.png)

## Tech

- **three.js** (r187) with a custom posterised toon `ShaderMaterial`, fat screen-space ink lines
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

Output: `renders/02-crowd.mp4` — 1920×1080, 30 fps, 360 frames (12.0 s), H.264 High, yuv420p, CRF 15.

### Layers (for 05-ASSEMBLY)

| layer | depth | content |
|---|---|---|
| `L0_ground` | 0.0 | paper ground plane, ground-level furniture |
| `L1_decks` | 0.35 | deck slabs, railings, columns, pavilion walls, seat/stall fields |
| `L2_crowd` | 0.55 | all figures |
| `L3_tubes_roofs` | 0.8 | roofs, canopies, domes, lattice towers, conveyor tubes |
| `L4_hud` | 1.0 | clock / footfall legend card |

Exported as transparent PNGs, **every frame (360) at 960×540** — `manifest.json` records
`"scale": 0.5` (scale ×2 in AE). Each layer is rendered with all *other* layers drawn as
invisible depth-only occluders, so a layer only contains the pixels that are really visible
in the final frame: stacking L0→L4 with normal blending reproduces the full image, and
parallax offsets reveal (paper-coloured) gaps instead of wrong overlaps.

## How it works

**1. Isometric camera.** An `OrthographicCamera` sits on the `(1,1,1)` diagonal of its target
and looks back down it. That gives a 45° azimuth and an elevation of `atan(1/√2) = 35.264°`,
the "true isometric" angle where the X, Y and Z axes are foreshortened equally — parallel lines
stay parallel and nothing shrinks with distance. With that camera a world point projects to
screen right `u = (x − z)/√2` and screen up `v = (−x + 2y − z)/√6`. `world.js` uses exactly
these two formulas to skip generating anything the camera will never see. The camera target
eases from `(−26,0,26)` to `(24,9,−24)` (a left-to-right pan that also rises) and the
orthographic `zoom` goes 1.0 → 1.1.

**2. Seeded generation.** `rng.js` is mulberry32: a 32-bit integer hash that turns a seed into a
reproducible stream of numbers. The world is a 130×130 grid of 2 m cells with five levels
(0, 7, 14, 21, 28 m). Per level an occupancy map records which deck owns each cell:
- long *walkways* (3–4 cells wide, 45–95 long) are placed first, then rectangular decks by
  rejection sampling (try a random rectangle, keep it if the cells plus a 1-cell margin are free);
  upper decks prefer to sit above an existing lower deck, which gives the stacked look;
- each deck drops columns to whatever is below it (the top of a lower deck or the ground);
- towers, tubes and then *furniture* are placed per deck with the same "try-and-check" loop:
  pavilions (walls + coral roof), geodesic domes, canopies on posts, seat/stall fields,
  and reserved empty plazas for the crowd.

Roofs and canopies are a single function `surface()`: sample a height function `h(u,v)` (hip,
vault, folded plate, saddle, pillow) on a grid, split each quad into two triangles with
alternating diagonals and add vertical skirts. Every triangle edge becomes a thin ink line,
which is what gives the triangulated "geodesic" canopies. Domes are the upper half of a
subdivided icosahedron. Conveyor tubes are a random walk of straight runs with quadratic
Bézier fillets at the corners, fed into a `CatmullRomCurve3` + `TubeGeometry`; the shader
paints alternating bands and ink rings using the arc-length `uv.x × length`, and scrolls them
(`uOffset = t × speed`) so the conveyors move.

**3. The flat ink look.** One `ShaderMaterial` shades everything: `dot(normal, light)` is
quantised to steps, so top faces are exactly the palette colour and the two visible sides
get two darker tones (no gradients, no lights in the scene). Deck tops add a world-space
anti-aliased grid. Box edges are collected per module into one `LineSegments2` (screen-space
quads, so the line width is constant in pixels); meshes use `polygonOffset` so lines win
the depth test. Smooth tubes get an inverted hull (back faces pushed out along the normal,
drawn black), and the small seat/stall boxes an instanced scaled black copy.

**4. Instancing.** Every figure (2 legs + capsule + head, ~300 triangles) is one instance of a
single `InstancedMesh` — ~26,000 agents, one draw call. Each frame we write a 4×4 matrix per
visible agent straight into `instanceMatrix.array` (position, facing, scale, walking bob), pack
visible agents to the front and set `mesh.count`. Agents are generated on free cells: *walkers*
get a lane (extend from a cell along X or Z until something blocks it) and ping-pong along it;
*clusters* are Gaussian clumps that stand and sway.

**5. CSV → density.** `data/footfall.csv` has 24 hourly rows of people counts for zones A–D
(A transit spine = far quadrant, B market halls = right, C night decks = near, D garden
terraces = left; the HUD minimap shows the same layout). Frame `n` maps to the hour
`(5 + 24·n/360) mod 24` — the day starts at 05:00. Values between hours come from a cyclic
Catmull-Rom spline (smooth, passes through every data point) and are divided by the global
maximum so zones stay comparable. Every agent has a fixed random threshold in 0..0.85; it is
on screen when its zone's density exceeds the threshold (with a 0.05 soft fade that scales it
in/out). So density 0.5 shows roughly the half of the zone's agents with the lowest
thresholds, and the same agents keep their places as the day goes on — no popping or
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

- `src/materials.js` — posterised toon shader (instancing aware, optional floor grid / bands),
  inverted-hull material, pixel-width line materials.
- `world.js › surface()` — triangulated parametric roof/canopy generator.
- `src/footfall.js` — CSV → cyclic spline sampler.
- `scripts/render.mjs` — generic "Vite page → Puppeteer → FFmpeg" capture with a depth-masked
  layer exporter; any page that exposes `captureFrame(n)` / `captureLayer(n, name)` works.

## Things to try

- `?seed=7` (or change `SEED` in `main.js`) for a different city; rerun `npm run render`.
- Edit `data/footfall.csv` (e.g. make zone C peak at noon) — the crowd and the HUD follow.
- `deckCount` / `walkCount` in `world.js` for a sparser or denser structure; `LEVELS` for taller stacks.
- In `furnish()` change the type weights (more `dome`, fewer `pavilion`) or add a new type.
- Camera: `T0`, `T1`, `VIEW_HALF_H` in `main.js`; try `ISO = (1, 0.8, 1)` for a dimetric view.
- Toon steps: the `floor(s * 6.0 + 0.5) / 6.0` line in the shader (3.0 = harsher, 12.0 = softer).
- Line weights: `LINES.heavy/light` base widths (in 1080p pixels).
