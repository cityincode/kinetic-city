# 03 — SHARDS · exploded city

Chapter 03 of **SUPERSTRUCTURE — Cities That Never Were**.

A city compressed into a single knot on the flank of an ice massif bursts outward. Within
about four seconds thousands of thin blades and slabs have landed along a curved ridge,
leaning away from the blast. They spill in a tongue onto a deep-blue plain and throw long
dark reflections into it, while flat fragments keep drifting off into a lilac sky. Then the
camera trucks right and rises. Because every element has a real 3-D position, the near
spill slides past the far ridge with true parallax.

The look is a deconstructivist painted drawing: ice-blue, slate and paper-white planes,
sparing salmon and signal-red accents, hairline linework, paper mottling and grain. It
borrows the mood of exploded-plane paintings and copies no particular work.

| | |
|---|---|
| Tech | Python 3.10, numpy (all geometry maths, vectorised), Pillow (rasterising), ffmpeg (H.264) |
| Output | `renders/03-shards.mp4`: 1920×1080, 30 fps, 12 s, H.264, yuv420p |
| Poster | `renders/03-shards-poster.png` (t = 8 s) |
| Layers | `renders/layers/L0_sky … L4_fg/frame_00000.png` + `manifest.json` |
| Data | `data/city.json`: seed, counts per depth plane, explosion, ridge, palette weights, camera keys |

## Run

From `projects/03-shards/` (Windows PowerShell shown; in bash use `PYTHONPATH=src python …`):

```powershell
pip install -r requirements.txt          # numpy + Pillow; ffmpeg must be on PATH
$env:PYTHONPATH = "src"

python -m shards.cli                     # poster + full video (≈4 min on 20 threads)
python -m shards.cli --poster            # poster only
python -m shards.cli --still 2.0 --scale 0.5          # one quick preview still at t = 2 s
python -m shards.cli --layers            # depth-plane PNG sequences (960×540, scale 0.5, ≈160 MB)
python -m shards.cli --layers --scale 1 --grain       # full-size layers with grain baked in
python -m shards.cli --workers 8 --frames 90          # fewer processes / a short test cut

python -m pytest tests                   # or: python tests/test_geometry.py
```

Output is deterministic. All randomness comes from the seed in `city.json`, through named
streams (`rng.py`), and the grain is seeded per frame index. Re-running gives identical
frames, in any order and on any number of workers.

## Files

```
src/shards/
  rng.py       named, seeded numpy streams (scene) + frame-indexed streams (grain)
  camera.py    pinhole camera, rotations, easing curves, keyframed Hermite camera track
  geometry.py  slab/blade/spike solids, planar fragments, face normals, near-plane clipping,
               the curved ridge + faceted massif
  layers.py    the five depth planes and the manifest writer
  render.py    Scene (builds everything from city.json), per-frame animation, painter,
               supersampling, grain; worker functions for multiprocessing
  cli.py       argparse entry point, process pool, ffmpeg pipe, layer export
data/city.json everything art-directable
tests/test_geometry.py
```

## How it works

### 1. Building the city (once, from the seed)

* **The ridge** is three curves in x, each a small polynomial or sine sum from the JSON:
  `foot(x)` (where the slope leaves the ground), `crest(x)` (the ridge line) and `peak(x)`
  (its height). A point's *slope coordinate* is `s = (z − foot)/(crest − foot)`: 0 at the
  foot, 1 on the crest, negative out on the plain. Ground height is `peak · s^1.25` and rolls
  on behind the crest.
* **The massif** samples that height on a grid. Rows are spaced `u^1.9`, so cells are small
  up close and large far away. Every vertex is jittered, and each cell is split into two
  triangles along a random diagonal. With flat Lambert shading per triangle this gives the
  crystalline, faceted ice look.
* **The city** is placed by *rejection sampling*. Random (x, z) candidates in each plane's
  z-band are kept with probability `density(s) · density(x)`. `s_profile` peaks at the
  foot and thins toward the crest. A Gaussian in x makes a dense core with sparse wings. On
  the plain only a diagonal "spill" tongue survives. This gives the density gradient and
  leaves negative space (open sky top-left, open blue bottom-right).
* **Each shard is a slab**: 8 vertices with width, thickness and height. `taper` narrows the
  top edge (down to 0 for a spike) and `shear` slides it sideways (a parallelogram lean). The
  mix of thin blades, spikes and low slabs comes from `slab_fraction` and `spike_fraction`.
* **Radial splay.** Each shard's up axis is tipped away from the explosion origin by an
  angle that grows with distance (`splay_deg`), and its face turns toward the radial
  direction. Seen together the city fans out, like iron filings around a magnet.
* **Fragments** are flat skewed quads (30 % collapse into triangles). Their long axis points
  away from the origin, which gives the "flying outward" streak direction.

### 2. Animation (per frame, pure function of t)

Each element has a delay = `distance_from_origin / 400 · shock_spread + small random`, so
the blast travels outward as a shockwave. Its linear flight time is
`p = clamp((t − start − delay)/duration)` and its position is

```
e   = ease_out_quart(p) = 1 − (1 − p)^4        # violent launch, soft landing
pos = O + (final − O) · lerp(compress, 1, e)   # from the compressed knot to its place
pos.y += arc_height · |final − O| · sin(π p)   # ballistic lift that returns to 0 on landing
```

Scale grows from `start_scale` to 1, and splay tilt and yaw blend in with `e`. Fragments
also keep drifting after they land (`vel · time_since_launch`) and spin slowly around their
long axis. Hairlines "draw themselves" (their far end is scaled by `e`).

### 3. The camera and projection

A camera is a position **C** plus a rotation `R = Ry(yaw) · Rx(pitch) · Rz(roll)` whose
columns are its right/up/forward axes. A world point goes to camera space with
`Pc = Rᵀ (P − C)` and then to pixels with the perspective divide:

```
f  = (W/2) / tan(hfov/2)
sx = W/2 + f · Pc.x / Pc.z
sy = H/2 − f · Pc.y / Pc.z
```

The roll (−12° → −16.5°) produces the strong diagonal horizon. The camera is keyframed in
`city.json`. Each channel (x, y, z, yaw, pitch, roll, fov) is a **cubic Hermite spline**.
Interior tangents are finite differences of the neighbouring keys (Catmull-Rom style), so
the move never stops at a key. The end tangents are zero, so the whole move eases in and out.

### 4. Depth planes and parallax

Every element belongs to one of five planes (`layers.py`): `L0_sky`, `L1_far` (ground,
massif, upper-slope city), `L2_mid` (the dense foot of the city), `L3_near` (the spill,
reflections, most fragments and hairlines) and `L4_fg` (a few big fragments near the lens).
Membership comes from each element's final world-z band in the JSON.

Parallax is not faked per plane. It falls out of the `÷ Pc.z`: when the camera trucks
sideways by d, a point at depth z moves `f·d/z` pixels on screen. The spill at roughly
150 m therefore slides about twice as fast as the ridge at about 300 m, and the massif
barely moves.

Drawing is a **painter's algorithm**. Planes go far → near. Inside a plane, every visible
slab and fragment is sorted by mean camera-space depth and drawn back to front. For a slab
only the faces whose outward normal points toward the camera are drawn
(`dot(n, centre − C) < 0`). That is back-face culling, and for a convex solid it also means
the faces never overlap each other. Any face crossing the near plane is clipped with
Sutherland–Hodgman before projecting.

### 5. Shading and the painterly pass

* Face colour = `mix(shadow, lit, 0.12 + 0.88 · max(0, −n·L))`. *lit* is the palette colour
  pushed toward white, and *shadow* is the same colour pushed toward dark slate. This gives
  each slab 2–3 tones from one light direction.
* **Aerial haze**: `mix(colour, haze, max · (1 − e^(−dist/distance)))`.
* **Sky and ground** are computed per pixel from the camera's view rays, so they follow
  roll and pitch exactly. Sky colour depends on ray elevation (horizon → lilac zenith) plus
  a warm glow at one azimuth. Each ground pixel's distance `C.y / −ray.y` drives a
  deep-blue → hazy-blue gradient and faint world-anchored brush streaks.
* **Reflections**: slabs standing on the plain are mirrored through y = 0 and painted as
  translucent dark-blue silhouettes, which become the long drips below the city.
* **Gradient fills**: any face covering more than 0.4 % of the canvas is filled with a
  vertical gradient instead of a flat colour. The polygon is rasterised into a bounding-box
  mask, and a numpy gradient is pasted through it.
* **Linework**: window mullions on some facades (a few in salmon), hairline outlines on
  about 12 % of shards and some massif facets, and long ink/red hairlines in the air and
  on the blue.
* **Supersampling**: everything is drawn at 2× (3840×2160) and reduced with a 2×2 box
  filter (`Image.reduce`). Each output pixel is the mean of 4 samples, which anti-aliases
  every polygon edge and hairline. Pillow's own polygon fill is aliased.
* **Grain pass** (numpy, at final size): a static low-frequency paper mottle (±1.2 %), a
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

* **Change the seed** (`"seed"`). The whole city re-rolls, but the composition rules hold.
* **Move the blast**: `explosion.origin`, or raise `shock_spread` for a slower, more visible
  shockwave. `compress` and `start_scale` set how tight the initial knot is.
* **More violence**: `splay_deg` 25–35 makes the city fan like a struck crystal.
  `arc_height` 0.5 lobs shards high before they land.
* **Density**: edit `city.s_profile` (slope density curve), `x_sigma` (core width) and
  `spill` (the tongue on the plain). Raise per-plane `slabs` counts for a denser painting.
* **Palette**: `palette_weights.slabs` / `.fragments`. Set `signal_red` to 0.15 for a
  hotter frame, or remove `deep_blue` from the shards so blue belongs only to the ground.
* **Camera**: add keys. A fast early `roll` change reads as a lurch. Widening `hfov` toward
  80 exaggerates the parallax.
* **Ridge shape**: the `ridge.foot` x² term bends the city into a bay. `peak` sets the
  massif's profile.
* **Painterly knobs**: mottle and grain amounts in `Scene.post`, the gradient-fill
  threshold `big`, and `outline_fraction` / `window_fraction` for more drawing and less
  painting.
