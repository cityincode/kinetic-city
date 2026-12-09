# SUPERSTRUCTURE — Cities That Never Were

An end-to-end motion project: a ~40 s promo for a fictional exhibition of speculative
architecture. Art direction → four code-driven chapters → After Effects assembly → final cut.

Open `index.html` (served from this folder, e.g. `npx http-server`) for the showcase page.

| Ch. | Project | Stack | Output |
|----|---------|-------|--------|
| 01 | [PLUG-IN](projects/01-plug-in) — kinetic typography | Remotion · React · TS | 16:9 + 4:5 renders, reusable components, JSON-driven |
| 02 | [CROWD](projects/02-crowd) — isometric megastructure | Three.js · Puppeteer · FFmpeg | data-driven crowd (24 h footfall CSV), depth layers |
| 03 | [SHARDS](projects/03-shards) — exploded city | Python · NumPy · Pillow · FFmpeg | 2.5D parallax, RGBA depth layers, tests |
| 04 | [TRUSSWALL](projects/04-trusswall) — parametric ribbons | SVG · Node · resvg | vector poster, live browser preview, tests |
| 05 | [ASSEMBLY](projects/05-assembly) — AE pipeline | ExtendScript · expressions · FFmpeg | ScriptUI panel, expression presets, animatic |

One house style ("Neon and typhoon": night ground, magenta, cyan, amber; JetBrains Mono) runs through every chapter, see [shared/HOUSE_STYLE.md](shared/HOUSE_STYLE.md).
See [ART_DIRECTION.md](ART_DIRECTION.md) for the brief and the layer-export
contract that connects the code renders to After Effects.

Every project README has exact render commands, a **How it works** section and
**Things to try**. All renders are deterministic (seeded, frame-indexed).

Depth-layer PNG sequences (`projects/*/renders/layers/*/`) are git-ignored because of
size; regenerate them with each project's `--layers` command. Manifests are kept.

## Still to do by hand

- Run `projects/05-assembly/jsx/Superstructure_Assemble.jsx` in After Effects and fix
  anything AE rejects (the script is syntax-checked and simulated, never run in AE).
- Hand-made AE work: motion-track chapter 02 and pin a title to it, keyframe polish,
  grade, sound design → `projects/05-assembly/renders/05-final.mp4`.
