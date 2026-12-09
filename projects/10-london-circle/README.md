# 10 · LONDON CIRCLE: the tea cup, wound up a brick viaduct

Episode three of *Loop lines of the world* in *KINETIC CITY* (Tokyo 01, Seoul 02, London 03, Singapore 04):
**KINETIC CITY: London**. It reads London's **Circle line** through one real weekday.

The Circle line stopped being a circle in December 2009. Since then every train runs a
"tea cup": Hammersmith, Edgware Road, once round the loop, and back into Edgware Road (and
the reverse). The piece makes that the point. It is one tall (1080 × 1920, 9:16) drawing of a
**stacked brick viaduct**: the line stands at its real position in plan, kilometres east and
north of the loop's centre, and climbs by scheduled run time, from Hammersmith at the foot
(a one-arch viaduct, as the real Hammersmith branch is) to Edgware Road, then once round the
real shape of the loop, rising all the way, back to Edgware Road at the top. Under the track a
brick arcade runs down to the ground with its arches stacked in tiers, so the loop becomes a
tower of arches, a tea cup with one high rim. Edgware Road stands twice on the same spot, at
the foot of the loop and at its top, and **nothing joins them**: a violet dashed line marks
the gap, "THE LOOP DOES NOT CLOSE". A small inset (top left) shows the closed loop before
2009 next to the open path since.

Stations are **cut-away rooms** hung off the deck on brackets, sized by TfL's annual entries
and exits (square root), one dot on the floor per million a year; a room lights cyan while a
train stands in it. **Trains** are capsules on the deck, left-hand running (outbound on the
outer side of the loop, inbound on the inner), placed minute by minute from TfL's published
weekday timetable with three minutes of motion blur. Over 15 s the day runs from before the
first train (04:39, from Hammersmith) to after the last arrival (01:09) while the camera
orbits 24 degrees; a strip under the title is the day itself, trains on the line every 5 min.

**Sound.** Every one of the 8,413 departures is one soft tone at the moment it happens: pitch
from the height of the station on the structure (Hammersmith lowest, the end of the loop
highest, quantised to a major pentatonic), loudness from the station's size, stereo position
from where it sits across the frame. Generated in Node and written as a WAV, no samples
(`src/audio.js`). The day sounds like a thickening shimmer that climbs and falls; the
signature set rings a little longer; when the last train is in, the sound stops.

**Palette & type**, house style "Neon and typhoon" (`shared/HOUSE_STYLE.md`, values in
`src/palette.js`, checked against `shared/house-style.json` by a test). Night ground, paper
type, storm brick. Cyan is data: outbound trains, ridership numbers, lit rooms, the day strip;
inbound trains are paper leaning cyan. **Magenta** is scarce: one train set, "the 04:48 set",
the working that leaves Hammersmith first on a full tea cup, followed all day (14 tea cups).
**Violet** is "now" and the extreme: the clock, the day cursor, the gap. **The line is drawn
in the house palette only**: the Circle line's official yellow is not used anywhere (it reads
as gold next to night), and stations are marked by small paper ticks across the deck. No
orange-family colour appears anywhere; a test checks every hex in the project and in rendered
SVG frames, and fails any hue from 3 to 60 degrees with saturation over 0.35 (orange, amber,
rust, salmon, ochre, mustard, gold, warm yellow). Type is **JetBrains Mono** (`fonts/JetBrainsMono-VF.ttf`,
SIL OFL 1.1, `fonts/OFL.txt`, copied from `shared/fonts/`); `render.mjs` loads only that
file, system fonts off. No TfL roundel, no Johnston, no TfL branding beyond the plain-text
attribution.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264 +
  AAC), the 04-trusswall / 07-yamanote harness (worker pool, image2pipe). The scene code is
  pure and runs unchanged in the browser for the live page.
- **Only dependency:** `@resvg/resvg-js`. Fetching uses Node's built-in `fetch`; the .xlsx
  reader is a small zip + XML reader in `src/xlsx.js`.

## Data

**Powered by TfL Open Data.** TfL open data is used under TfL's transport data terms, which are
based on the Open Government Licence and ask for this attribution; it is in this README and in
the video's credit corner (and on the live page).

| | |
|---|---|
| **Route** | TfL Unified API `Line/circle/Route/Sequence/outbound` and `/inbound`, and `Line/circle/StopPoints`: the 36 stations, their NaPTAN ids and coordinates, and the tea-cup order. Outbound is Hammersmith (H&C Line) → ... → Paddington (H&C) → Edgware Road → Baker Street → King's Cross ... Tower Hill ... Victoria ... Paddington → Edgware Road (37 nodes, Edgware Road twice); inbound is exactly the reverse (checked). |
| **Timetable** | TfL Unified API `Line/circle/Timetable/{stopId}?direction=outbound|inbound`, schedule **"Monday - Friday"**, all 36 stations in both directions (71 boards; Hammersmith has no inbound departures). Each board lists the day's departures from that station with the run time to every following stop. |
| **Ridership** | TfL **Annual Station Counts 2023** (`AC2023_AnnualisedEntryExit.xlsx`, crowding.data.tfl.gov.uk, version 20240403), the latest year published: **annualised entries + exits** per station. The figure covers **all LU lines at the station** (King's Cross 72.1 M includes the Northern, Piccadilly, Victoria, H&C and Metropolitan lines), not the Circle line alone. Two stations share a count: Paddington (H&C) and Paddington are one complex in TfL's count (48.5 M, which also includes the Elizabeth line); Monument is counted with Bank (37.2 M). Farringdon includes the Elizabeth line. |
| **Line total** | TfL NUMBAT `NBT16-25_AnnualisedBoarders_Outputs.xlsx`: H&C and Circle together, 123.5 M boarders in 2025 (kept in `data/circle.json` meta; not drawn). |
| **Live** | TfL Unified API `Line/circle/Arrivals` (live page only). |
| **Keys** | None. Every endpoint above answers without an app key at low rates. `fetch-data.mjs` spaces requests by 700 ms, backs off on 429/5xx, and caches every response in `data/raw/`. |
| **Retrieved** | 2026-12-09 (UTC). Processed dataset `data/circle.json` (about 140 KB, one run per line). |
| **Credit on screen** | `POWERED BY TFL OPEN DATA` / `TIMETABLE: TFL UNIFIED API, CIRCLE LINE, MONDAY TO FRIDAY, RETRIEVED 2026-12-09` / `RIDERSHIP: TFL ANNUAL STATION COUNTS 2023, ENTRIES + EXITS, ALL LU LINES AT THE STATION` / `KINETIC CITY: LONDON · LOOP LINES OF THE WORLD 03 · DRAWN IN CODE FROM REAL DATA` |

**What is real, what is modelled, what is drawing.**

- **Real:** the route (station order, the tea cup, Edgware Road twice), station coordinates,
  annual entries and exits per station, and every weekday departure time at every station in
  both directions as TfL publishes it (8,395 board departures; first train 04:39 from
  Hammersmith, last arrival 01:09); the number of trains on the line at any minute.
- **Reconstructed (from real data, by rule):** TfL's boards list departures per station, not
  per train. `src/data.js` walks each direction's path and joins a departure at one station
  to the train predicted to be there by the previous board (within -2 to +4 min, nearest
  first), else starts a new run; a joined departure re-anchors the rest of that run. This
  gives 254 runs (224 full tea cups, plus short workings such as Hammersmith to Aldgate) whose
  8,413 departures agree with the boards to within 0.2 %. The **signature set** is inferred
  too: TfL does not publish train set numbers, so runs are chained (a run ending at Edgware
  Road is followed by the earliest unclaimed run leaving Edgware Road 0.5 to 25 min later).
- **Modelled (small):** boards give whole minutes and mostly arrivals; a train is assumed to
  stand 20 s before each departure and to move with a gentle ease between stations, so its
  position inside a minute is interpolated, not observed. Links are straight lines between
  stations (TfL's route lineString is only the station points), not the real track alignment.
- **Drawing choices, not data:** height is cumulative median run time (so the loop rises
  evenly in time, not in metres; nothing here is underground or elevated in reality, apart
  from the Hammersmith branch, which really does run on a brick viaduct); arches, tiers, piers
  and room heights are form; room footprints scale with the square root of entries + exits.
  Weekday timetable only.
- **No live data in the video:** it is one weekday of the published timetable, not what ran on
  a given day.

## Live

`live/index.html` is a static page for GitHub Pages (expected at
`https://cityincode.github.io/kinetic-city/projects/10-london-circle/live/` once the repo is
published). It draws the same structure with the same scene code (`src/scene.js`) and places
trains from TfL's live arrival predictions:

- **CORS, verified 2026-12-09:** `GET https://api.tfl.gov.uk/Line/circle/Arrivals` answers
  `200` with `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=30`; the
  `OPTIONS` preflight answers `Access-Control-Allow-Methods: GET`. No key. Tested in a browser
  from `http://127.0.0.1`: 13 trains placed, no console errors.
- **Placement** (`src/arrivals.js`, estimated, not observed): predictions are grouped by
  `vehicleId` and sorted by `timeToStation`; the direction and place on the 37-node path are
  the ones where the train's coming stations fit in order; from the next station the train is
  walked back by the scheduled run time of each link. Predictions are aged by the seconds since
  their `timestamp`, so trains creep along between refreshes. Trains more than 20 min from
  their next stop are ignored (sidings, depots).
- **Refresh** every 30 s; re-drawn every 2 s.
- **Fallback:** if the request fails, times out (12 s) or returns no trains, the page draws the
  weekday timetable for the current London time and says so under the clock in violet
  ("LIVE FEED DOWN ... SHOWING THE WEEKDAY TIMETABLE"). Tested by blocking the API in the
  browser.
- It loads `../data/circle.json`, `../src/*.js` and `../fonts/`, so serve the project folder
  (or the repo root), not `live/` alone: `npx http-server .` then open `/live/`.
- A cached sample response is in `test/fixtures/arrivals-sample.json` for the tests.

## Run / render

```bash
cd projects/10-london-circle
npm install

npm run fetch                    # TfL API + crowding data -> data/raw/ (cached) -> data/circle.json  (~1 min, 700 ms gap)
npm run fetch:offline            # re-process data/raw/ only (no network; needs the cached boards)
npm test                         # node --test: data, time window, audio, live parser, house rules
npm run audio                    # renders/10-london-circle.wav
npm run render                   # audio + renders/10-london-circle.mp4 (with sound) + poster
npm run poster                   # renders/10-london-circle-poster.png only
npm run stills                   # renders/10-london-circle-still-NNNN.png (frames 30,120,200,300,400)
node scripts/render.mjs --poster-minute 1080 --poster-only     # an 18:00 poster
```

The raw timetable boards (`data/raw/timetable/`, about 12 MB) are git-ignored; `npm run fetch`
rebuilds them. The route, stop points, the two TfL spreadsheets and `data/circle.json` are
kept.

Outputs:

| file | spec |
|---|---|
| `renders/10-london-circle.mp4` | 1080 × 1920, 30 fps, 450 frames = 15.0 s, H.264 (CRF 17, `-tune animation`), yuv420p, AAC 192 kb/s stereo 48 kHz, 15.0 s, faststart |
| `renders/10-london-circle.wav` | the sound layer alone, 48 kHz 16-bit stereo, exactly 15.0 s |
| `renders/10-london-circle-poster.png` | 1080 × 1920, the whole structure at 08:30 |
| `renders/10-london-circle-still-*.png` | five frames from the video (05:11, 09:50, 13:57, 19:07, 00:17) |
| `live/` | the live page |

Timeline (15 s): 0 to 0.4 s still before the first train; 0.4 to 14 s the service day 04:15
to 01:19 runs linearly (about 3.2 min of timetable per frame); then "LAST TRAIN IN · LINE
STILL". The audio uses the same mapping, so each tone lands on its frame.

## Files

```
scripts/fetch-data.mjs     TfL API + crowding.data.tfl.gov.uk -> data/raw/ -> data/circle.json
scripts/render.mjs         SVG -> resvg -> ffmpeg (+ WAV); worker pool; poster; stills
scripts/audio.mjs          writes renders/10-london-circle.wav
src/data.js                tea-cup path, board parsing, run reconstruction, ridership (pure)
src/xlsx.js                minimal .xlsx reader (zip + sheet XML) for TfL's spreadsheets
src/schedule.js            position of a run at minute t, active-run index, set chaining
src/structure.js           the viaduct in world space: plan, heights, normals, rooms
src/scene.js               (dataset, moment) -> SVG: viaduct, deck, rooms, trains, overlay
src/audio.js               departures -> tones -> PCM / WAV
src/arrivals.js            live predictions -> estimated train positions
src/palette.js             house palette (the only colours used)
src/geometry.js, svg.js    copied from 07-yamanote (via 04-trusswall): projector maths, SVG builder
live/index.html, live.js   the live page
fonts/                     JetBrains Mono variable TTF + OFL.txt
test/*.test.js             data, time window, audio, live parser, house rules
test/fixtures/             one cached Line/circle/Arrivals response
```

## Honest notes

- Ridership is per station for all Underground lines there; there is no published
  Circle-only station count. Both Paddington rooms show the same figure.
- The timetable is TfL's plan for a Monday to Friday, fetched on 2026-12-09, not what ran.
- The run reconstruction is a join by time; a handful of departures (18 of 8,413) come from a
  run's own prediction where a board did not list it, and a few short workings may be split
  or joined differently from TfL's own train plan.
- "The 04:48 set" is an inferred working, not a published train number.
- The live page estimates positions from countdowns; at Edgware Road a train between Paddington
  and Edgware Road can be ambiguous between the foot and the top of the loop for a minute or two.
- Station labels avoid every room box and each other; a label with no free spot near its room is
  left out for that frame, and labels can change side between frames as the camera orbits.
- Painter's sorting by item centre can misorder a tall wall bay against a nearby room; the
  Hammersmith tail passes behind the west wall of the loop in places, as the real geography
  puts it there.
