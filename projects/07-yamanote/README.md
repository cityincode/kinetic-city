# 07 · YAMANOTE: one weekday of the loop, wound up a tower

Chapter 07 of *KINETIC CITY*, and the first one outside Hong Kong: **KINETIC CITY · TOKYO**.
It reads the JR **Yamanote line** (山手線), Tokyo's 30-station loop, through one real weekday.

The drawing is a tall (1080 × 1920, 9:16) isometric section of a single lattice tower standing
on a plinth engraved with the real map of the loop. The 30 stations climb the tower as a
**spiral ramp**, JY01 Tokyo at the foot to JY30 Yurakucho at the crown, five turns, spaced
by real scheduled run time. The **inner loop** (内回り, JY01 → JY02 → ...) climbs on the ramp's
inner lane; the **outer loop** (外回り) comes down the outer lane; the one link that closes the
loop (Yurakucho ↔ Tokyo) is the **glass spine** in the middle, reached by a bridge at the top
and at the foot. Every station is a **cut-away room** hung off the ramp, sized by its real daily
boardings, with one dot on its floor per 5,000 passengers; a room's walls light cyan while a
train is in. Every **train** is a capsule on its lane, placed minute by minute from JR East's
published per-train timetable and drawn with a few minutes of motion blur, so rush hour packs
the spiral into a swirling river and after the last train the tower goes still. The same trains
run as dots over the plinth map, in their real geography. Over 15 s the whole service day
plays, from just before the first train (04:25) to just after the last one is in (01:03): the
tower fills toward the 07:45 peak, holds through the day, swells again in the evening rush and
empties. The camera rises slowly from the plinth to the crown and orbits 28°.

Every departure is also a sound: a soft short tone pitched by the station's height on the
spiral, so one train is a rising arpeggio, the peak is a dense chord and the night goes quiet
(see **Sound**). The same tower can be rebuilt in After Effects from a small geometry export
(**After Effects**), and drawn live in a browser from ODPT train positions with your own key,
or from a clearly labelled headway model without one (**Live page**).

A strip under the title is the day itself: trains on the loop every 5 minutes, from the real
timetable, with a violet "now" cursor carrying a small JetBrains Mono clock readout, and the
peak (40 trains at 07:45) marked. The big violet clock is JST; the beacon on the mast blinks
"now".

**Palette & type, house style "Neon and typhoon"** (`shared/HOUSE_STYLE.md`; every colour is
read from `shared/house-style.json` or mixed from it). **Night** ground, **paper** linework and
type, **storm** structure (lattice, ramp deck, plinth). **Cyan** is data: inner-loop trains,
boardings numbers and bars, lit rooms, the day profile; outer-loop trains are paper leaning
cyan. **Magenta** is scarce: one train set, `05G`, the set with the most runs in the day (19
laps), followed in magenta all day, tagged with its real train number. **Violet** is "now"
and extremes: clock, cursor, beacon, the peak, the busiest station's bar on the print. No
orange-family colour appears anywhere (a test checks the hue of every colour in rendered
frames). Type is **JetBrains Mono** (`shared/fonts/`) for Latin and **Noto Sans JP**
(`fonts/NotoSansJP-VF.ttf`, SIL OFL 1.1, `fonts/OFL.txt`, unmodified from google/fonts) for
Japanese; `render.mjs` loads exactly these two files with system fonts off.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264),
  the 04-trusswall pipeline (axonometric projector, painter's sort, worker pool, ffmpeg pipe).
- **Only dependency:** `@resvg/resvg-js`. Fetching uses Node's built-in `fetch`.

## Data

| | |
|---|---|
| **Stations** | Wikidata (Query Service, SPARQL) for labels and coordinates of the 30 items listed in `src/data.js`. **Licence CC0.** Order and numbering are JR East's own (JY01 Tokyo ... JY30 Yurakucho), fixed in `src/data.js`; Wikidata is not trusted for the order (one of its P296 values for 浜松町 reads `JY 23`, the station is JY28). |
| **Ridership** | JR East, *各駅の乗車人員* (daily average **boarding** passengers per station), **FY2024** (April 2024 to March 2025), the latest edition published: <https://www.jreast.co.jp/company/data/passenger/> (best-100 page `index.html`, 101+ pages `2024_01.html`, `2024_02.html`). Boardings only, alighting not counted; the figure is for **all JR East lines** at the station, not the Yamanote line alone. If the site refuses the script (it sometimes answers 403 to non-browser clients), `fetch-data.mjs` reads the same URL from the Internet Archive and records which snapshot in `data/raw/jreast-ridership.json`. This run got the official pages directly. |
| **Timetable** | JR East, *駅の時刻表* (<https://timetables.jreast.co.jp/>), **weekday (平日)**, the **2026-12 edition** (URLs carry the edition, `.../2612/...`). For each of the 30 stations and both directions the departure board (60 boards), and for every train linked from them its stop-by-stop page (522 train pages). Each page column is one lap ("run") of one train set; 993 columns, 522 unique weekday runs (255 inner, 267 outer). **This is the real per-train timetable**, published openly, no account or key. |
| **Licence (JR East)** | Published by East Japan Railway Company; not under an open licence. The piece uses the facts (times, counts) with the source cited. The full HTML pages are cached locally in `data/raw/html/` and **git-ignored**; only the extracted numbers are committed (`data/raw/jreast-ridership.json`, `data/raw/jreast-timetable.json`). |
| **Credit on screen** | `TIMETABLE: JR EAST STATION TIMETABLES, WEEKDAY, 2026-12 EDITION` / `RIDERSHIP: JR EAST 各駅の乗車人員 FY2024 · STATIONS: WIKIDATA (CC0)` |
| **Retrieved** | 2026-12-09 (UTC). Processed dataset `data/yamanote.json` (250 KB, git-ignored, rebuilt by `npm run fetch`). |

**What is real and what is modelled.**

- **Real:** station order, numbering, names, coordinates; daily boardings; every departure
  time of every weekday run, the run's direction, its train number and set; first train
  (04:25, from Ikebukuro) and last arrival (01:03); trains on the loop at any minute; the peak.
  A test recounts the departures of the 522 reconstructed runs at every station and direction
  and matches all 60 published departure boards exactly.
- **Modelled (small):** the timetable gives whole minutes and, at ordinary stops, only a
  departure, so each train is assumed to dwell 20 s before each departure and to move with a
  gentle ease between stations (`src/schedule.js`). A train's position within a minute is
  therefore interpolated, not observed. The plinth map joins stations by straight lines, not
  by the real track alignment.
- **Drawing choices, not data:** the spiral spacing uses the median whole-minute run time
  per link (so the inner lap sums to 64 min, slightly above the real ~60, because of rounding);
  room footprints scale with the **square root** of boardings (so Takanawa Gateway, 14,209, is
  still a room next to Shinjuku, 666,809); a room's height and the lattice, crown and hall walls
  are form. Weekday only: Saturdays and holidays run a different timetable.
- **No live data in the video:** it is one weekday of the published timetable, not train
  positions on a particular day (no delays, no service changes). The live page is separate and
  says on the sheet which mode it is in.
- **Sound:** the timing of every tone is real (one per published departure, placed on the
  video's clock); the pitch mapping, timbre, panning and loudness shaping are drawing choices.
- **After Effects export:** geometry plus aggregate counts per 5 minutes and direction (real,
  counted from the timetable); the train dots in the AE comp are a model driven by those
  counts, not individual trains.

**Fallback model (not used for the renders).** If the JR East timetable could not be fetched,
`node scripts/fetch-data.mjs --offline --model` builds `data/yamanote-model.json`: departures
from Osaki in both directions at published-style headways (about 8 min early, 2.75 min in the
morning peak, 4.5 min in the day, 3.5 min in the evening, 5 then 8 min late), every run a full
lap at 2 min per link (the published round trip is about an hour). Rendered with
`--data data/yamanote-model.json`, the sheet says **SCHEDULE IS A MODEL** under the clock and
in the credit line. It exists to keep the piece buildable and honest, not to replace the data.

**ODPT.** The Public Transportation Open Data Center publishes the same weekday
`odpt:TrainTimetable` but needs a registered key, so the video does not use it.
`scripts/fetch-odpt.mjs` pulls it when you provide `ODPT_KEY` in the environment (the key is
never written to disk or printed) and writes `data/yamanote-odpt.json` in the same format, with
a comparison against the JR East build. The live page reads ODPT train positions with the
visitor's own key (see **Live page**). No key is held in this repo and none was registered for it.

## Run / render

**Not in this repository:** JR East's timetable is published for reading, not under an open
licence, so the reconstructed per-train runs (`data/raw/jreast-timetable.json` and
`data/yamanote.json`) are git-ignored. Run `npm run fetch` once to rebuild them locally
before rendering or testing. Station data (Wikidata, CC0), the 30 ridership figures (cited
facts) and the schedule model (`data/yamanote-model.json`) are committed.

```bash
cd projects/07-yamanote
npm install

npm run fetch                     # Wikidata + JR East -> data/raw/ (cached) -> data/yamanote.json  (~4 min, polite 400 ms gap)
npm run fetch:offline             # re-process data/raw/ only (no network)
node scripts/fetch-data.mjs --offline --model    # data/yamanote-model.json (labelled fallback model)
ODPT_KEY=... npm run fetch:odpt   # optional, your own key: data/yamanote-odpt.json

npm test                          # node --test: parsers, dataset, schedule, scene, audio, AE export, ODPT reader, house rules
npm run audio                     # renders/07-yamanote.wav (the soundtrack, about 3 s)
npm run render                    # audio, then renders/07-yamanote.mp4 (video + AAC) + poster PNG + A1 print SVG
npm run mux                       # re-mux renders/07-yamanote.wav into the existing MP4 (no re-render)
npm run poster                    # just renders/07-yamanote-poster.png + renders/07-yamanote-print.svg
npm run stills                    # QA frames -> renders/.frames/ (git-ignored)
npm run ae:export                 # data/ae-export.json for jsx/Yamanote_Build.jsx
npm run serve                     # http://localhost:8147/projects/07-yamanote/live/
node scripts/render.mjs --stills 75,300 --poster-preview --out-dir /some/dir --prefix yamanote-
node scripts/render.mjs --data data/yamanote-model.json --out renders/07-yamanote-model.mp4 --wav renders/07-yamanote-model.wav
```

Outputs:

| file | spec |
|---|---|
| `renders/07-yamanote.mp4` | 1080 × 1920, 30 fps, 450 frames = 15.0 s, H.264 (libx264, CRF 17, `-tune animation`), yuv420p, faststart; audio AAC 192 kb/s, 48 kHz stereo, 15.0 s |
| `renders/07-yamanote.wav` | the soundtrack on its own: 16-bit PCM, 48 kHz stereo, exactly 15.000 s (720,000 frames). Local only (git-ignored): the MP4 already carries it |
| `renders/07-yamanote-poster.png` | 1080 × 1920, the whole tower at the morning peak (07:45, 40 trains) |
| `renders/07-yamanote-print.svg` | vector sheet at **A1 proportions** (594 × 841 mm, drawn at 4 px/mm = 2376 × 3364), the whole tower at 07:45 plus two side panels: daily boardings for all 30 stations, and the whole day as a time-distance diagram (every one of the 522 runs a line, station across, time down). It needs JetBrains Mono and Noto Sans JP installed to show its type outside resvg. Local only (git-ignored): its time-distance panel draws every JR East run, so it is effectively the timetable and stays off GitHub |
| `data/ae-export.json` | 52 KB: comp geometry and 5-minute train counts for After Effects |

Timeline (15 s, 30 fps): 0 to 0.5 s still at 04:20, just before the first train; 0.5 to 14.0 s
the service day 04:20 to 01:08 runs linearly (3.08 min of timetable per frame, so each capsule
is drawn with 3.08 min of motion blur and a bright head; the 07:45 peak lands at 2.7 s, the
evening rush around 9 to 10 s); 14.0 to 15 s the line is still, "LAST TRAIN IN · LINE STILL".
The clock is the big violet readout top right and a small one riding the day strip's cursor.
Camera: eased rise from the plinth to the crown and an eased ±14° orbit across the whole clip.
`secondsAt()` in `src/scene.js` is the inverse clock, shared by the soundtrack and the AE export.

## Sound

`src/audio.js` synthesises the soundtrack in plain Node (no samples, no audio libraries) and
`scripts/audio.mjs` writes it as a WAV that `render.mjs` muxes into the MP4 as AAC.

- **One tone per departure.** Every stop of every run except its last is a departure: 15,241
  tones. Each is placed on the video's clock (`secondsAt`), spread inside its whole minute by a
  deterministic hash so simultaneous departures on one note do not stack in phase.
- **Pitch is height on the spiral.** The departing station's height `u` (0 at JY01 Tokyo, the
  foot, to 1 at JY30 Yurakucho, the crown) picks one of 16 degrees of a D major pentatonic
  scale, D3 (147 Hz) to D6 (1175 Hz). Any set of notes is consonant, so the morning peak is a
  dense shimmering chord, a single early train is a rising (inner loop) or falling (outer loop)
  arpeggio, and after the last train there is silence.
- **Tone.** A sine with a quiet, faster-decaying second partial and a trace of the third; 6 ms
  attack, exponential decay (about 0.2 s, a little longer for low notes). Inner-loop departures
  sit slightly left, outer-loop slightly right; the magenta train set adds a quiet octave above.
- **Loudness.** Each tone is scaled by how busy the loop is at its minute (0.15 + 0.85 × trains
  / peak), so the rush hours stand out from the midday plateau. Mastering: the loudest 400 ms
  is set to −14 dBFS RMS, then a 5 ms look-ahead peak limiter (180 ms release) holds everything
  under −1 dBFS, then short fades. The render measures about −2 dBFS peak.
- **Not a station melody.** The tones are generic sine partials on a pentatonic scale. They do
  not use or imitate any JR departure melody (発車メロディ), which are copyrighted works.

## After Effects

`jsx/Yamanote_Build.jsx` (ExtendScript, ES3) builds the piece as native layers so it can be
finished by hand.

1. `npm run ae:export` writes `data/ae-export.json` (committed, 52 KB): every point already
   projected to the 1080 × 1920 comp at the poster camera (whole tower, 45° isometric), the
   plinth and map, the spiral deck and lanes split into the half behind and the half in front
   of the core, the core lattice and spine, the 30 rooms (floor, back walls, cut outline),
   label anchors, the day clock constants, and **train counts per 5 minutes and direction**.
   It contains no runs, train numbers or departure times: the per-train JR East timetable
   stays in the git-ignored `data/yamanote.json` (a test checks this).
2. In After Effects (2020 or later): **File > Scripts > Run Script File...** and pick
   `jsx/Yamanote_Build.jsx`. It reads `../data/ae-export.json` next to itself (or asks for
   it), and builds the comp **YAMANOTE_tower** (1080 × 1920, 30 fps, 15 s, a comp marker at
   the peak), one undo step.
3. Layers, bottom to top: plinth and map, rooms behind the core, `SPIRAL back`,
   `CORE lattice`, `SPINE`, `SPIRAL front`, rooms in front, two guide layers (the whole inner
   and outer lane as paths), 44 train dots, 90 label text layers, the day strip and its cursor,
   title, `CLOCK (JST)`, `STATUS`, credit. A disabled null `CONTROL` holds three sliders:
   `lap seconds`, and `inner trains` / `outer trains` keyed from the 5-minute counts.
4. **Train dots are modelled.** Each lane has 22 slots evenly spaced along its guide path
   (`pointOnPath`, AE CC 2018 or later), circulating at the real median lap time (64 min, 0.67 s
   of comp time); the inner loop climbs, the outer descends. A slot is lit while its
   direction's count exceeds its rank (fixed shuffled order), with a soft one-train fade, so the
   number of lit dots follows the real counts but their positions are not real trains. Slot 1
   of the inner loop is magenta. The clock and status are Source Text expressions on the same
   linear clock as the video.
5. Fonts: JetBrains Mono and Noto Sans JP if installed (PostScript names
   `JetBrainsMono-Regular` / `-Light` / `-Bold`, `NotoSansJP-Regular` / `-Medium`), otherwise AE
   substitutes. **The script was written without access to After Effects** and has only been
   syntax-checked and dry-run against a stub of the AE object model; expect to adjust the odd
   property in a real session.

## Live page

`live/index.html` + `live/live.js` (GitHub Pages:
`https://cityincode.github.io/kinetic-city/projects/07-yamanote/live/`) are static files with
relative paths. They import `../src/scene.js` and the rest of `src/` as plain ES modules (no
bundler; `scene.js` reads `shared/house-style.json` with a JSON import attribute, which needs a
2024-or-later browser), so the tower is drawn by exactly the same code as the video, at the
poster framing, about once a second. Local: `npm run serve`.

- **Live mode, with your own ODPT key.** The page polls
  `GET https://api.odpt.org/api/v4/odpt:Train?odpt:railway=odpt.Railway:JR-East.Yamanote&acl:consumerKey=...`
  every 30 s from the browser and draws each train at its `odpt:fromStation` /
  `odpt:toStation`; the fraction along a link is estimated from the time since the train was
  first seen there and the median link time (`src/odpt.js`). The sheet says
  `LIVE · ODPT · HH:MM JST`, counts trains and late trains, and one train is magenta with its
  number. A selector switches to `api-challenge.odpt.org` if your key is for the challenge
  platform.
- **CORS (checked 2026-12-09 with `curl` and an `Origin` header).** `api.odpt.org` and
  `api-challenge.odpt.org` answer `GET` with `Access-Control-Allow-Origin: *`, even on the 403
  without a key; an `OPTIONS` preflight gets a 404 with no CORS headers. The page therefore
  sends a plain GET with no custom headers (the key is a query parameter, as ODPT requires),
  which needs no preflight, so it works straight from GitHub Pages with no proxy. Whether
  `odpt:Train` actually carries JR East Yamanote positions for your key could not be checked
  here (no key); if the response is empty the page says so.
- **Modelled mode, no key needed.** Without a key, or when ODPT answers an error, nothing, or
  goes stale (3 min), the page animates trains from `data/yamanote-model.json`: departures from
  Osaki at typical weekday headways (`MODEL_HEADWAYS` in `src/schedule.js`), not the scraped
  timetable, at the current time in Tokyo, or at 60x / 600x. The sheet says `MODELLED · NOT
  LIVE` in violet and its credit line says why (no key, HTTP error, empty answer).
- **Your key stays in your browser.** Get one by registering as a developer at
  <https://developer.odpt.org/> (free; the challenge platform has a separate sign-up). Paste it
  into the small field under the drawing and press **Use key**. It is stored only in this
  browser's `localStorage` (`kineticcity.07.odptKey`), sent only to the ODPT endpoint you
  pick, never put in the page URL, never logged, and **Forget key** removes it. No key is
  committed anywhere in this repo; a test scans every committable file for key-like strings.
- **Weight.** The page loads `fonts/NotoSansJP-VF.ttf` (9.6 MB, only for the Japanese glyphs,
  `unicode-range`) and the 300 KB model; the drawing is redrawn as a ~280 KB SVG string.

## Files

```
scripts/fetch-data.mjs     Wikidata + JR East ridership + JR East timetables -> data/raw/ -> data/yamanote.json
scripts/fetch-odpt.mjs     optional ODPT TrainTimetable (ODPT_KEY from the environment only)
scripts/render.mjs         SVG -> resvg -> ffmpeg (+ WAV -> AAC); worker pool; poster PNG; A1 print SVG; stills; --mux
scripts/audio.mjs          the soundtrack -> renders/07-yamanote.wav
scripts/export-ae.mjs      geometry + 5-minute counts -> data/ae-export.json
scripts/serve.mjs          zero-dependency static server for the live page
src/data.js                station table, HTML parsers, run normalisation, dataset (pure)
src/schedule.js            position of a run at minute t, active-run index, fallback model (pure)
src/scene.js               (dataset, frame) -> SVG: tower, ramp, rooms, trains, map, overlay; the day clock
src/audio.js               departures -> pentatonic tones -> limiter -> WAV (pure)
src/odpt.js                ODPT odpt:Train records -> positions for the live page (pure)
src/geometry.js, svg.js    trimmed from 04-trusswall: projector, RNG, SVG string builder
jsx/Yamanote_Build.jsx     After Effects build script (reads data/ae-export.json)
live/index.html, live.js   the live page
fonts/                     Noto Sans JP variable TTF + OFL.txt
data/yamanote.json         the dataset (git-ignored)    data/yamanote-model.json  fallback model (committed)
data/ae-export.json        AE geometry + aggregate counts (committed)
data/raw/*.json            extracted raw data (committed, except jreast-timetable.json)    data/raw/html/  page cache (git-ignored)
test/data.test.js  8 tests   test/schedule.test.js  7 tests   test/upgrade.test.js  10 tests
```

## How it works

**1 · Stations.** `src/data.js` fixes the 30 stations in JR East order with their Wikidata
item and JR East station id (the timetable site's `listNNNN.html` and the ridership table's
`StationCD` use the same id). Wikidata gives coordinates and labels; ridership rows are
matched by Japanese name.

**2 · Timetable reconstruction.** For each station the list page names its lines; the two
山手線 rows link to the weekday boards. Every departure on a board links to a train page; a
train page is a table whose columns are consecutive laps of one train set, with `着` (arrive)
and `発` (depart) per station and a continuation row where a lap ends at Osaki and the next
begins. `parseTrainPage` turns each column into a run `[[station, arr, dep], ...]`, times in
minutes after 00:00 with 00:00 to 02:59 counted as 24:00 to 26:59 of the same service day.
Direction follows station order (inner = numbers increase, wrapping JY30 → JY01). Runs are
de-duplicated by train number and first departure.

**3 · Where is a train at minute t.** `positionAt(run, t)` finds the link it is on and the
fraction `f` along it, or the station it is standing at (20 s dwell before each departure).
`makeIndex` keeps the runs sorted by start so a frame only looks at the ~40 that can be running.

**4 · Tower geometry.** Ramp centre-line radius R = 8.6, five turns, rising 62 units.
Station i sits at `u_i` = cumulative median inner-loop run time / total, at
`θ = 135° + 5·360°·u`, `z = 6 + 62·u`. Lanes at R ∓ 0.72 (inner / outer loop). Because the
turns are whole, JY01 and JY30 sit at the same plan angle, so the top and foot bridges to the
spine are vertically aligned. A train on link a → b is at `u = lerp(u_a, u_b, ease(f))` on its
lane; on the closing link it travels lane → axis → spine → axis → lane in proportion to the
lengths. Rooms are radial boxes beyond the ramp edge: width `0.9 + 4.6·k`, depth
`1.4 + 3.1·k`, height `1.5 + 2.1·k` with `k = √(boardings / max)`.

**5 · Projection and painter's sort.** The 04-trusswall projector, `iso30` (true isometric at
45° azimuth): one 3 × 3 matrix per frame, `P = V · Rz(azimuth)`. Every element is an item with
a depth (the projected depth of its centre): ramp pieces (5 × 64 deck quads with their visible
rim and lanes), platform strips, lattice bays (16 columns × 25 rings, X-braced on alternate
bays), spine and bridge segments, rooms (floor, back walls with mullions, crowd dots, then
the outline of the cut-away front walls and ceiling), and train streak segments. Items are
sorted far to near and concatenated. Which walls are "back" is decided per frame from the view
direction, so rooms stay cut-away toward the camera as it orbits. The plinth and the far hall
walls are always farthest.

**6 · Motion blur.** Each live run is sampled at 11 times over the last 3.08 min of timetable
(the time one frame covers, `minutesPerFrame()`) and drawn as segments that thicken and brighten toward the head,
plus a head dot. A run that has just arrived keeps a fading tail for one frame.

**7 · Labels.** Station labels are screen-aligned, placed greedily (near side and busier
stations first) with vertical nudges and a left/right swap to avoid each other; a label that
finds no room is dropped for that frame. Back-side labels are drawn at 55 %.

**8 · Overlay.** Title, clock, status and the 5-minute day profile (bars before "now" in cyan,
after in cyan_lo), legend, and the credit (uppercase, 11 px, paper at 70 %, bottom-left).
Japanese runs inside Latin lines are split into `tspan`s with the JP font.

**9 · Frame piping.** As 04-trusswall: worker threads each own a prepared dataset and resvg;
frames go to `ffmpeg -f image2pipe` strictly in order, with `renders/07-yamanote.wav` as a
second input encoded to AAC in the same pass. About 1 s per frame per worker, roughly 6 to 7
minutes for the clip on 12 workers.

## Things to try

- `--poster-minute 1200` for a 20:00 poster, `--poster-minute 300` for the first trains.
- In `src/scene.js` `GEO`: `turns: 3` for a squat, wide tower; `turns: 8` for a needle.
- `shutter` 6 to 8 min for a pure river of light; 0.5 for crisp capsules.
- Colour by train set instead of direction (51 sets) using tints of cyan and violet only.
- Render the Saturday/holiday timetable: the boards link `...1.html` instead of `...0.html`.
- With an ODPT key, render `data/yamanote-odpt.json` and diff it against the JR East build.
- In `src/audio.js`: `PENTATONIC = [0, 3, 5, 7, 10]` for a minor pentatonic night; a longer
  `tau` for a pad, a shorter one for rain.

## Honest notes

- The ridership is per station for all JR East lines (Shinjuku's 666,809 includes Chuo,
  Saikyo, Shonan-Shinjuku line passengers); there is no published Yamanote-only figure.
- The timetable is a plan, the "weekday" of the 2026-12 edition, not what ran on a given day.
- The 20 s dwell, the easing between stations and straight map links are modelled.
- Painter's sorting by item centre can misorder where a large back room meets thin lattice
  lines; it is rare and small at this scale.
- The A1 print SVG's time-distance panel draws every run as a line, so it is effectively the
  timetable in picture form; it is a render, like the video, but keep it in mind if the
  licence question ever tightens.
- The live page's position along a link is an estimate (time since first seen / median link
  time), and ODPT coverage of JR East positions depends on your key and platform.
- The JR East pages are not openly licensed; facts are used with citation and the raw HTML is
  not redistributed. If the site changes its HTML, `src/data.js` parsers are the place to fix.
