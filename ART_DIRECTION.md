# KINETIC CITY: Hong Kong in real data

An original end-to-end motion project: a 30–45 s film made of four parallel readings of one
real place, Central to The Peak in Hong Kong, each driven by open data. Visual language is drawn from 1960s–90s paper architecture
(plug-in megastructures, isometric crowd drawings, deconstructivist exploded planes,
parametric trusswall ribbons), **reinterpreted, never copied**. No real logos, names,
or artworks are reproduced. All titles/text are our own.

## Chapters (one per project)

| # | Chapter | Look | Tech |
|---|---------|------|------|
| 01 | **PLUG-IN**: kinetic type titles | High-contrast B/W collage grid, outlined rounded inline display type, halftone | Remotion (React/TS) |
| 02 | **CROWD**: isometric megastructure | Orthographic iso, coral-pink roofs w/ triangulated canopies, black ink crowds, conveyor tubes, towers | Three.js (+ headless capture → FFmpeg) |
| 03 | **SHARDS**: exploded city | Ice-blue/slate planar shards fanning out, magenta & violet accents, deep-blue ground plane; layered depth | Python (numpy + Pillow) → FFmpeg |
| 04 | **TRUSSWALL**: parametric ribbons | Hatched ribbon surfaces, pink parallel / cyan radial line fields, labelled axonometric grid (X01…, Y01…) | SVG generated in Node → resvg → FFmpeg |
| 05 | **ASSEMBLY**: After Effects pipeline | Imports code renders, builds 2.5D parallax comp + kinetic text, JSON-driven | ExtendScript (.jsx) for After Effects |

## Palette

Superseded by the house style: [shared/HOUSE_STYLE.md](shared/HOUSE_STYLE.md)
("Neon and typhoon": night `#0E1A2B`, paper `#EDEAE2`, storm `#6C7480`, magenta `#E2367A`,
cyan `#29C4D6`, violet `#9B6BFF`; JetBrains Mono). The first-batch palettes, which echoed
each reference, are in the git history (commit fb27613).

## Output contract (every project)

- `projects/NN-slug/` self-contained, with its own `README.md`:
  concept, tech, **how to run / render (exact commands)**, what is reusable, and
  a "How it works" section explaining the core algorithm in plain language
  (the author must be able to explain and modify every line in an interview).
- Final render: `projects/NN-slug/renders/NN-slug.mp4`: 1920×1080, 30 fps, H.264, yuv420p, 8–15 s.
- Poster still: `projects/NN-slug/renders/NN-slug-poster.png` (1920×1080).
- Deterministic: seeded RNG, frame-indexed (no wall-clock time), so renders are reproducible.
- Data-driven where noted: inputs in `projects/NN-slug/data/*.json|csv`.
- `node_modules/`, `.venv/`, temp frame folders are git-ignored.

## Layer export contract (for the AE assembly, project 05)

Projects 02, 03 and 04 also export **separate depth layers** as transparent PNG sequences:

```
projects/NN-slug/renders/layers/<layer-name>/frame_00000.png
```

Layer names are ordered far → near with a numeric prefix, e.g. `L0_sky`, `L1_far`, `L2_mid`, `L3_near`, `L4_fg`.
Each project writes `projects/NN-slug/renders/layers/manifest.json`:

```json
{ "project": "03-shards", "width": 1920, "height": 1080, "fps": 30, "frames": 300,
  "layers": [ { "name": "L0_sky", "depth": 0.0, "dir": "L0_sky" }, ... ] }
```

`depth` is 0 (far) … 1 (near); AE uses it to set z-position for parallax.
