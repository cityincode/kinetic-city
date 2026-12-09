# KINETIC CITY: Hong Kong in real data

Four parallel readings of one real place, Central to The Peak in Hong Kong, each built from
open government data and drawn in code, then assembled in After Effects into a ~40 s film.
Two chapters also run live on today's data, refreshed every 10 minutes.

- Showcase: https://cityincode.github.io/kinetic-city/
- Live: [CROWD](https://cityincode.github.io/kinetic-city/projects/02-crowd/live/) ·
  [TRUSSWALL](https://cityincode.github.io/kinetic-city/projects/04-trusswall/live/) ·
  [MINIBUS](https://cityincode.github.io/kinetic-city/projects/06-minibus/live/) ·
  [CIRCLE LINE](https://cityincode.github.io/kinetic-city/projects/10-london-circle/live/)
- Live data: `shared/live/collect.mjs`, run by `.github/workflows/live-data.yml`, published
  to the `live-data` branch.

| Ch. | Project | Data | Stack | Output |
|----|---------|------|-------|--------|
| 01 | [PLUG-IN](projects/01-plug-in): kinetic typography | 544 Town Planning Board applications, 1976 to 2026 | Remotion · React · TS | 16:9, 4:5 and register cuts, JSON-driven |
| 02 | [CROWD](projects/02-crowd): isometric walkways | OpenStreetMap footbridges, Lands Dept terrain, Transport Dept traffic detectors | Three.js · Puppeteer · FFmpeg | video, depth layers, [live page](https://cityincode.github.io/kinetic-city/projects/02-crowd/live/) |
| 03 | [SHARDS](projects/03-shards): exploded city | 5,588 Lands Dept buildings with heights and occupation permits | Python · NumPy · Pillow · FFmpeg | 2.5D parallax, RGBA depth layers, tests |
| 04 | [TRUSSWALL](projects/04-trusswall): ruled-surface ribbons | 15 HKO anemometers through Super Typhoon Saola | SVG · Node · resvg | video, vector poster, tests, [live page](https://cityincode.github.io/kinetic-city/projects/04-trusswall/live/) |
| 05 | [ASSEMBLY](projects/05-assembly): After Effects pipeline | the four chapters' renders and layer manifests | ExtendScript · expressions · FFmpeg | ScriptUI panel, expression presets, animatic |
| 06 | [MINIBUS](projects/06-minibus): kawaii green minibus | Transport Dept GMB open data (route HKI 1, 7 stops, live ETAs), Lands Dept DTM | Lottie · SVG · Puppeteer · FFmpeg | video, social cut, poster, tests, [live page](https://cityincode.github.io/kinetic-city/projects/06-minibus/live/) |
| 07 | [YAMANOTE](projects/07-yamanote): KINETIC CITY: Tokyo, 9:16 tower | JR East weekday timetable (522 runs) and FY2024 boardings, Wikidata stations | SVG · Node · resvg · FFmpeg | vertical video with sound, poster, AE export, tests, [live page](https://cityincode.github.io/kinetic-city/projects/07-yamanote/live/) |
| 09 | [SEOUL LINE 2](projects/09-seoul-line2): KINETIC CITY: Seoul, 9:16 slab split by the Han | Seoul Metro weekday timetable (data.go.kr), 2025 boardings, Wikidata stations | SVG · Node · resvg · FFmpeg | vertical video with sound, poster, stills, tests |
| 10 | [CIRCLE LINE](projects/10-london-circle): KINETIC CITY: London, the tea cup on a brick viaduct | TfL weekday timetable (8,413 departures), annual entries and exits, live arrivals; Powered by TfL Open Data | SVG · Node · resvg · FFmpeg | vertical video with sound, poster, stills, tests, [live page](https://cityincode.github.io/kinetic-city/projects/10-london-circle/live/) |
| 11 | [CIRCLE LINE SG](projects/11-singapore-ccl): KINETIC CITY: Singapore, Stage 6 closes the loop | LTA first and last trains and headways (trains modelled), Wikidata and data.gov.sg stations | SVG · Node · resvg · FFmpeg | vertical video with sound, poster, stills, tests |

Chapters 07, 09, 10 and 11 form the "loop lines of the world" series: Tokyo, Seoul, London and Singapore.

One house style ("Neon and typhoon": night ground, magenta, cyan, violet; JetBrains Mono) runs through every chapter, see [shared/HOUSE_STYLE.md](shared/HOUSE_STYLE.md).
See [ART_DIRECTION.md](ART_DIRECTION.md) for the brief and the layer-export
contract that connects the code renders to After Effects.

Every project README has exact render commands, a **How it works** section and
**Things to try**. All renders are deterministic (seeded, frame-indexed).

Depth-layer PNG sequences (`projects/*/renders/layers/*/`) are git-ignored because of
size; regenerate them with each project's `--layers` command. Manifests are kept.

## Still to do by hand

- Run `projects/05-assembly/jsx/KineticCity_Assemble.jsx` in After Effects and fix
  anything AE rejects (the script is syntax-checked and simulated, never run in AE).
- Hand-made AE work: motion-track chapter 02 and pin a title to it, keyframe polish,
  grade, sound design → `projects/05-assembly/renders/05-final.mp4`.
