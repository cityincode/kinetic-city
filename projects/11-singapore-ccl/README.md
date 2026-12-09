# 11 · SINGAPORE CCL: the Circle Line, built as a C, closed by Stage 6

Chapter 11 of *KINETIC CITY*, the second loop line of the series after 07-yamanote (Tokyo):
**KINETIC CITY: Singapore**. It reads the **Circle Line** (环线, CCL), which was opened in
stages from 2009 to 2012 as a C, Dhoby Ghaut to HarbourFront plus a branch to Marina Bay,
and only became a circle when **Stage 6** (Keppel, Cantonment, Prince Edward Road) linked
HarbourFront back to Marina Bay.

**Stage 6 status (researched 9 December 2026): open.** LTA announced on 14 May 2026 that
Stage 6 would open for passenger service on **12 July 2026** after a public preview on
4 July; it opened on that date. Marina Bay and Bayfront were renumbered CC33 and CC34
(formerly CE2 and CE1). Sources: the LTA releases of
[14 May 2026](https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/5/news-releases/circle-line-stage-6-to-open-for-public-preview-on-4-july-2026.html)
and [June 2026](https://www.lta.gov.sg/content/ltagov/en/newsroom/2026/6/news-releases/explore-three-new-circle-line-stage-6-stations-on-4-july-2026.html),
[SGTrains, July 2026](https://blog.sgtrains.com/2026/07/singapores-circle-line-has-finally-gone-full-circle-three-new-ccl6-stations-open-on-jul-12-2026/),
and [Wikipedia, Circle Line (Singapore)](https://en.wikipedia.org/wiki/Circle_Line_(Singapore)).
The new stations already appear with first and last trains in the published timings, which
`fetch-data.mjs` reads, and a test checks the LTA wording.

The drawing is one tall (1080 × 1920) section of an **HDB slab block**, Singapore's public
housing block, with the line wound up its access corridors. The C as built, CC4 Promenade to
CC29 HarbourFront, runs along the corridors floor by floor (nine storeys, spaced by real run
time), climbing at the stair towers at each end; the three-station Dhoby Ghaut stub (CC1 to
CC3) runs along the **void deck**. Every station is a **cut-away flat** behind the corridor,
sized by its real daily passengers, with one dot on its floor per 1,000. **Stage 6 is the
lift shaft** bolted to the end of the block, as HDB's Lift Upgrading Programme bolted lifts
onto old blocks: from HarbourFront at the top it drops below the ground to the three new
stations, drawn **at their real depth in storeys** (LTA: Keppel is "20-metre-deep",
"equivalent to the height of a 6-storey HDB block"; Cantonment 28 m, Prince Edward Road 30 m),
then rises through Marina Bay and Bayfront back to Promenade. A depth scale in metres runs
down the left of the section.

**The video (15 s).** 0 to 1.6 s: **2012**, the C is complete and Stage 6 is a gap (dashed
violet shaft and empty boxes). 1.6 to 2.4 s: **2026**, the closing stroke runs from
HarbourFront down the shaft and through the three new stations to Marina Bay, "STAGE 6 OPENS
12 JUL". 2.4 to 14.2 s: one weekday after the opening, 05:00 to 01:00 (first train 05:16,
last 00:40), about 3.4 minutes of the day per frame, trains drawn with that much motion blur.
14.2 to 15 s: "LAST TRAIN IN · LOOP STILL". A strip under the title is the whole day (trains on
the line every 5 minutes) with a violet "now" cursor; the big violet clock is Singapore time.
A key plan in the corner is the real map of the line with the same trains as dots.

**Sound.** Generated in Node, no samples (`src/audio.js`): every departure of every modelled
run is one soft tone, pitched by the station's height in the drawing on a pentatonic ladder
(low in the deep Stage 6 boxes, high on the top corridor) and panned by its position along
the block, so the rush hours are a dense shimmer and the line falls quiet after the last
train. The magenta train's departures ring louder. The intro is a low held tone under the gap
and a rising five-note figure as Stage 6 draws in. 48 kHz, 16-bit stereo, exactly 15.000 s.

**Palette and type, house style "Neon and typhoon"** (`shared/HOUSE_STYLE.md`, colours read
from `shared/house-style.json` or mixed from them). **Night** ground; **paper** linework and
type; **storm** structure (slabs, party walls, stair towers, pilotis, roof tanks). **Cyan** is
data: anticlockwise trains, passenger numbers and dots, lit rooms, the day strip; clockwise
trains are paper leaning cyan; Dhoby Ghaut spur trains paper toward storm. **Magenta** is one
train set, followed all day (the first anticlockwise run through Stage 6, lap after lap).
**Violet** is "now" and the event: the clock, the cursor, the peak, and Stage 6. The Circle
Line's own line colour is not used anywhere, and no orange-family colour appears (a test
checks every hex in the project and in rendered frames). Type is **JetBrains Mono**
(`fonts/JetBrainsMono-VF.ttf`, SIL OFL 1.1, `fonts/OFL-JetBrainsMono.txt`) and **Noto Sans SC**
for the Chinese names (`fonts/NotoSansSC-subset.ttf`, a Google Fonts subset of just the glyphs
used, SIL OFL 1.1, `fonts/OFL-NotoSansSC.txt`); `render.mjs` loads exactly these two files
with system fonts off.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264 +
  AAC). The projector, SVG builder and render harness are copied from 07-yamanote.
- **Only dependency:** `@resvg/resvg-js`. Fetching uses Node's built-in `fetch`.

## Data

| | |
|---|---|
| **Stations** | Order and codes are LTA's, fixed in `src/data.js` (CC1 to CC17, CC19 to CC34; CC18 Bukit Brown is an unopened shell). Labels and coordinates from **Wikidata** (Query Service, SPARQL), **CC0**. |
| **Chinese names** | **data.gov.sg, Train Station Chinese Names** (LTA), <https://data.gov.sg/datasets/d_d312a5b127e1ae74299b8ae664cedd4e/view>. Contains information from Train Station Chinese Names accessed on 9 December 2026 from data.gov.sg which is made available under the terms of the **Singapore Open Data Licence version 1.0**. The dataset predates Stage 6, so Keppel (吉宝), Cantonment (广东民) and Prince Edward Road (爱德华太子路) come from Wikidata (CC0). |
| **Station exits** | **data.gov.sg, LTA MRT Station Exit (GEOJSON)**, <https://data.gov.sg/datasets/d_b39d3a0871985372d7e1637193335da5/view>, Singapore Open Data Licence v1.0 (same attribution wording). Counted per station into `data/ccl.json` (`exits`); not drawn in this version. |
| **Passengers** | Daily passengers per station, **June 2024**, from the infobox of each station's article on **English Wikipedia** (MediaWiki API), where the figure is cited to **LTA DataMall** (Passenger Volume by Train Stations). Wikipedia text is **CC BY-SA 4.0**; the numbers are used as cited facts and the revision ids are recorded in `data/raw/wikipedia-ridership.json`. The scope of each figure is as published there (at interchanges it is not a Circle Line only count). The three Stage 6 stations have **no figure yet** (they opened after June 2024) and are drawn as empty boxes labelled so. |
| **First and last trains** | **SGTrains, First and Last Train Timings**, <https://www.sgtrains.com/guide-traintiming>, compiled from LTA and SMRT Trains, "as at 09 Dec 2026". 33 pages, one per station: weekday first train and daily last train per direction (anticlockwise, clockwise) and per destination. Not openly licensed: the pages (`data/raw/html/`) and the full extraction (`data/raw/sgtrains-timing.json`) are **git-ignored**; `data/ccl.json` keeps only the derived facts (earliest first and latest last train per station and direction, run time per link). |
| **Run times** | Read off the same timings: each "last train to X" row is **one train**, so the difference between its departure times at consecutive stations is a real scheduled run time. All 30 loop links and the 3 stub links are covered this way (whole minutes; the two directions averaged). The anticlockwise lap sums to **73 min**. |
| **Stage 6 and headways** | **LTA newsroom**, releases of 14 May 2026 and June 2026 (links above): opening date, station depths, and frequencies from 12 July: "about 2 minutes for the main loop during peak hours", "about 4 minutes between Dhoby Ghaut to Promenade, Bayfront and Marina Bay", off-peak and weekends "about 5 to 6 minutes". Facts cited; pages git-ignored; the matched sentences are in `data/raw/lta-stage6.json`. |
| **Credit on screen** | `TIMES: SGTRAINS FIRST/LAST TRAIN (LTA, SMRT), AS AT 09 DEC 2026 · HEADWAYS: LTA, JUN 2026` / `TRAINS MODELLED FROM HEADWAYS · RIDERSHIP: WIKIPEDIA (CC BY-SA), LTA DATAMALL JUN 2024` / `STATIONS: WIKIDATA (CC0), DATA.GOV.SG (SINGAPORE OPEN DATA LICENCE)` |
| **Retrieved** | 2026-12-09. No account, key or token was used or registered. |

**What is real and what is modelled.**

- **Real:** station order, codes, names (English and Chinese), coordinates; the Stage 6
  opening date and the three stations' depths; daily passengers (June 2024) for 30 stations;
  run time of every link; the weekday first train and daily last train at every station in
  each direction (05:16 to 00:40 over the whole line); the published headways.
- **Modelled (labelled MODELLED on screen):** the individual trains. No per-train timetable
  for the Circle Line is published openly, so trains are spaced by a headway curve built from
  LTA's figures (2 min on the loop and 4 min on the spur in the peaks, 5.5 min off-peak) and
  run the real run times with an assumed 25 s dwell. **Assumed, not published:** the peak
  windows (07:00 to 09:30 and 17:30 to 20:00, with 30 min shoulders), a 7 min headway before
  06:30 and after 22:30, and the spur pattern (Dhoby Ghaut to Prince Edward Road via Bayfront
  and Marina Bay in the peaks, Dhoby Ghaut to Stadium otherwise; both services appear in the
  published last-train rows). Trains are shown at a station only between its real first and
  last train, so the line fills and empties in the published order. The magenta set is a
  modelled anticlockwise train chained lap to lap at HarbourFront. The peak count (83 trains
  on the line) is what the published 2 min loop headway and the 73 min lap imply, not a fleet
  count.
- **Drawing choices, not data:** the block (nine storeys, stair towers, void deck, roof tanks,
  the "BLK CCL" gable sign) is form; stations on the corridors are spaced by cumulative run
  time; room size grows with the square root of passengers; Marina Bay and Bayfront are drawn
  below ground but **not** at their real depth (only Stage 6 is to scale, 1 storey = 3.3 m by
  LTA's own comparison); the key plan joins stations with straight lines; tones and pitches
  are a mapping.
- **Not live:** one modelled weekday on the published timings, not train positions on a day.

**Live version (not built).** There is no keyless, CORS-enabled real-time source for
Singapore trains. A live version would need an **LTA DataMall AccountKey** (registered by the
user) for the Train Service Alerts and Passenger Volume by Train Stations feeds (DataMall has
no train positions or per-train timetable for the MRT), served through a small proxy since the
key must not sit in a browser page. Passenger Volume via DataMall would also replace the
Wikipedia-cited June 2024 figures with the latest month and give Stage 6 its first numbers.

## Run / render

**Not in this repository:** the SGTrains pages and their full extraction, and the LTA pages,
are git-ignored (see Data). `data/ccl.json` (committed) is enough to render and test offline;
run `npm run fetch` to rebuild everything from the sources.

```bash
cd projects/11-singapore-ccl
npm install

npm run fetch            # Wikidata, Wikipedia, data.gov.sg, SGTrains, LTA -> data/raw/ (cached) -> data/ccl.json, Noto Sans SC subset  (~1 min, polite gaps)
npm run fetch:offline    # rebuild data/ccl.json from data/raw/ only (needs a previous fetch)
node scripts/fetch-data.mjs --refresh    # re-download everything

npm test                 # node --test: data, Stage 6 status, schedule window, audio length, house rules
npm run render           # renders/11-singapore-ccl.mp4 (with sound) + poster PNG
npm run poster           # renders/11-singapore-ccl-poster.png only
npm run stills           # renders/stills/11-singapore-ccl-00NN.png
npm run audio            # renders/11-singapore-ccl.wav only
node scripts/render.mjs --poster-minute 480   # a poster at 08:00
```

Outputs:

| file | spec |
|---|---|
| `renders/11-singapore-ccl.mp4` | 1080 × 1920, 30 fps, 450 frames = 15.0 s, H.264 (libx264, CRF 17, `-tune animation`), yuv420p, AAC 192 kb/s stereo, faststart |
| `renders/11-singapore-ccl-poster.png` | 1080 × 1920, the closed loop at the evening peak (18:45, 83 trains, modelled) |
| `renders/stills/` | frames 20 (2012, the gap), 60 (2026, closing), 140 (08:51), 330 (19:35), 440 (last train in) |
| `renders/11-singapore-ccl.wav` | the sound layer before muxing (git-ignored, rebuilt by `npm run audio` or `npm run render`) |

## Files

```
scripts/fetch-data.mjs   sources -> data/raw/ -> data/ccl.json, font subset
scripts/render.mjs       SVG -> resvg -> ffmpeg (+ WAV); worker pool; poster; stills
scripts/audio.mjs        writes the WAV
src/data.js              station table, Stage 6 facts, published headways, parsers (pure)
src/schedule.js          the modelled service: headway curve, lap and spur runs, positions (pure)
src/scene.js             (dataset, frame) -> SVG: block, rooms, shaft, lanes, trains, labels, overlay
src/audio.js             one tone per departure, pitch by height, WAV writer (pure)
src/geometry.js, svg.js  copied from 07-yamanote: projector, RNG, SVG string builder
fonts/                   JetBrains Mono VF, Noto Sans SC subset, both OFL texts
data/ccl.json            the dataset (committed)
data/raw/                wikidata, wikipedia, data.gov.sg, lta extracts (committed); html/ and sgtrains-timing.json (git-ignored)
test/                    data, schedule, audio, hygiene (no orange, no em dash, no keys, no AI attribution)
```

## How it works

**1 · Stations and timings.** `src/data.js` fixes the 33 stations with their Wikidata item,
Wikipedia article and SGTrains page name. `parseTimingPage` reads the table after the "Circle
Line" heading: one row per destination, direction from the anticlockwise/clockwise mark.
Anticlockwise runs with the codes (CC4 → CC5 ... CC34 → CC4).

**2 · Run times.** `runTimesFromLastTrains` matches "last train to X" rows in the same
direction at consecutive stations; the difference is that train's run time (kept if 1 to 6
min, median over destinations). A distance fit is in place for links with no evidence; none
were needed.

**3 · The modelled day.** `buildService` sends a train past HarbourFront in each direction
every headway, each running one lap; the stops it makes outside a station's first/last
window are cut, so trains enter and leave service along the line. Spur trains run from Dhoby
Ghaut and back. `positionAt(run, t)` gives the station a train stands at or the link and
fraction it is on.

**4 · The block.** World units: one storey is 2.6 units; nine storeys above a 3.3-unit void
deck. Station i on the corridors sits at the cumulative run time from Promenade, folded into
nine runs of 24 units, alternating direction (odd number of floors, so HarbourFront ends on
the far side and the shaft drops there). Links that cross floors pass through the stair tower.
Stage 6 boxes sit at `-depth / 3.33 m` storeys. Lanes: anticlockwise on the inner lane,
clockwise on the outer.

**5 · Projection.** The 04-trusswall/07-yamanote orthographic projector with a low elevation
(20°) and the block almost frontal (azimuth -5°, swaying ±1.2° over the clip), fitted once to
the frame. Layers are drawn back to front: section, block lines, rooms, lanes, Stage 6, trains,
labels, overlay.

**6 · Trains.** Each live run is sampled 29 times over the time one frame covers and drawn as
a faint wide tail plus a bright core and a head dot, eased between stations (accelerate,
cruise, brake). A room's walls light cyan while a train stands in it.

**7 · Frames and sound.** Worker threads render frames to PNG with resvg; the main thread
pipes them in order to FFmpeg with the WAV. About 2 minutes for the clip on 12 workers
(about 1 minute of which is the sound synthesis of 20,649 departures).

## Honest notes

- Passenger figures are a June 2024 snapshot as cited on Wikipedia, before Stage 6 opened;
  traffic patterns on the closed loop will have changed. Interchange figures are as published.
- The trains are a model built on real headways, real run times and real first/last trains;
  they are not a timetable and not what ran on any day.
- The headways are LTA's "about" figures; the peak windows and late-evening headway are
  assumed. A busier or quieter evening than the model shows is plausible.
- Only the three Stage 6 stations are drawn at real depth.
- SGTrains and LTA pages are not openly licensed; facts are used with citation and the pages
  are not redistributed. If SGTrains changes its HTML, `parseTimingPage` is the place to fix.
