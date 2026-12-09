# 06 · MINIBUS · a green minibus climbs to The Peak

**CH. 06 / MINIBUS.** Chapter 06 of *KINETIC CITY*, one more reading of the same real ground,
Central → Mid-Levels → The Peak (`shared/place.json`). This chapter reads the strip the way most
people actually ride it: **green minibus HKI 1**, Central (Hong Kong Station) to The Peak, seven
stops and 418 m of climb, as published by the Transport Department's GMB open data.

It is the quiet chapter. One chubby, rounded minibus of our own design (cyan roof, glassy
windows, two blinking headlight eyes, pink cheeks, a little violet puff) putters up a single
hill line, resting at each stop dot. Lots of paper, very few marks. In the 14 s archive clip a
real weekday of the timetable passes: the clock runs from 05:20 to 00:40, a tick drops onto the
day strip for every scheduled departure, and the minibus sleeps (violet "z z z") before the
first departure and after the last. The live page does the same on today's real ETAs.

![poster](renders/06-minibus-poster.png)

**Palette & type.** A light chapter: **paper** `#EDEAE2` ground, **night** `#0E1A2B` line work
and type. **Cyan** `#29C4D6` is the minibus roof (instead of real-life green) and marks data:
stops already reached, departure ticks, the road under the route. **Magenta** `#E2367A` is
scarce: the stop the minibus is resting at (or a live "NOW"), the tail light. **Violet**
`#9B6BFF` is "now" and sleep: the strip's now-dot, the z's, "ROUTE 1 IS ASLEEP". Soft tints:
cyan `#BFEDF2` / `#CDEFF3` / `#D3EEF0`, magenta `#F6C3D7`, violet `#CFBDFF` / `#DCCDFF`. No
orange, amber, salmon or ochre anywhere (a test scans every file of the chapter for orange-ish
hex values, and the Lottie's colours). Type: **JetBrains Mono** (`shared/fonts/`) uppercase,
tracked; **Noto Sans TC** for the Chinese stop names (a 8 KB subset in `assets/fonts/`, SIL
OFL, so renders do not depend on system fonts).

## Data

| | |
|---|---|
| **Dataset** | Transport Department, HKSAR: **Green Minibus open data** (route, route-stop, stop, ETA), API base `https://data.etagmb.gov.hk`, listed on DATA.GOV.HK |
| **Calls** | `/route/HKI/1` (route id 2006408, both directions, headway tables) · `/route-stop/2006408/2` (Central → Peak, 7 stops; `/1` kept for reference) · `/stop/{stop_id}` ×7 (WGS84 + HK80 coordinates) · `/eta/route-stop/2006408/2/{1..7}` (one snapshot, for scheduled running times) |
| **Elevation** | Lands Department, HKSAR: **Digital Terrain Model 5 m** (`https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip`, HK1980 Grid ASCII), bilinear at each stop's HK80 coordinate. The 28.7 MB zip is reused from chapter 02/03's `data/raw/` if present, else downloaded; the seven heights are cached in `data/raw/elevation.json` |
| **Licence** | DATA.GOV.HK Terms and Conditions of Use: free for commercial and non-commercial use **with attribution**; IP remains with the HKSAR Government; data provided "as is". |
| **Credit on screen** | `DATA: TRANSPORT DEPARTMENT, HKSAR · GMB OPEN DATA · LANDS DEPARTMENT DTM · DATA.GOV.HK` (+ `· LIVE ETA` on the live page) |
| **Retrieved** | 2026-12-09 HKT (2026-12-08 Pacific); headway table last updated by TD 2026-10-27; ETA snapshot 14:40 HKT Wed 9 Dec 2026. Raw responses in `data/raw/` (~20 KB), processed `data/hk-gmb-1.json` (8 KB) |

What the data says:

| stop | name (official, EN) | ground height | scheduled min from stop 1 |
|---|---|---|---|
| 01 | Hong Kong Station Minibus Terminus | 3.1 m | 0 |
| 02 | Man Cheung Street, near Two IFC | 4.4 m | 4.3 |
| 03 | Connaught Road Central outside City Hall | 5.0 m | 10.3 |
| 04 | Cotton Tree Drive, outside Hong Kong Squash Centre | 24.0 m | 11.9 |
| 05 | Peak Road, near Sky Court Block 7 | 306.2 m | 21.0 |
| 06 | Mount Kellett Road, near Matilda International Hospital | 416.8 m | 28.5 |
| 07 | The Peak Galleria (Bus Terminus under) | 418.2 m | 32.8 |

Weekday (Mon-Sat) timetable, Central → Peak: 06:20-07:00 every 5-7 min, 07:00-09:00 every 10-12,
09:00-16:00 every 15, 16:00-20:30 every 10-12, 20:30-00:00 every 10-15. Sundays and holidays
publish the same bands for this direction. That gives **96 departures** a day.

**Transform** (`src/route.js`, run by `scripts/fetch-data.mjs`):

| visual | data | rule |
|---|---|---|
| stop dot, across | scheduled running time from stop 1 | earliest "Scheduled" (未開出) ETA at stop k minus the earliest at stop 1, from one snapshot (both belong to the next minibus that has not left yet); then relaxed so no two stops are closer than a label (150 px) |
| stop dot, up | ground height at the stop | LandsD 5 m DTM, bilinear; linear from 3 m to 418 m |
| the road | the stops | Fritsch-Carlson monotone cubic through the dots (never overshoots a stop) |
| ticks on the day strip | departures | one per departure implied by the headway table: from each band's start, every `frequency` min (the lower bound when a range like 10-12 is published), up to the band's end; overlaps merged |
| "NEXT FROM CENTRAL" / "EVERY n MIN" | the same departures and bands | |
| clip clock | 05:20 → 00:40 | piecewise linear: 2 s for the hour before the first departure, 10 s for the service day, 2 s for the hour after |
| the minibus in the clip | departures so far | **one climb per 32 departures** (3 climbs a day), time on each segment in proportion to its scheduled running time, a short rest at each stop dot, so it hurries when the timetable is busy (mornings, evenings) and dawdles at midday |
| sleep | timetable | before the first and after the last departure |

**Honest caveats.**
- **It is a diagram, and says so** on screen (`DIAGRAM · ACROSS: SCHEDULED MINUTES FROM
  CENTRAL · UP: GROUND HEIGHT AT EACH STOP (LANDSD DTM)`). The road between the dots is a
  smooth curve, not the real road profile (Peak Road winds; the true ground between stops is not
  sampled). With x in minutes the climb from Cotton Tree Drive to Peak Road looks steep because
  it is both high and only 9 scheduled minutes.
- **In the clip the minibus is a character, not a tracked vehicle.** Its climbs count
  departures (32 per climb); it is not one particular minibus and does not move at real speed.
  Only the clock, the ticks, the countdown and the bands are read directly from the timetable.
- Departures use the **lower bound** of each published range, so they are the busiest version
  of the schedule; the real count on a given day can be lower. The day strip says "a tick per
  departure", not "trips run".
- Scheduled running times come from **one ETA snapshot** (14:40 HKT on a Wednesday); they may
  differ at peak hours. If a future fetch cannot derive them, x falls back to straight-line
  distance between stops and the label changes to say so.
- Public holidays are not detected (the API has no calendar): the live page uses the Sunday /
  holiday table on Sundays only. For this direction the two tables are the same anyway.

## Run / render

```bash
cd projects/06-minibus
npm install                       # puppeteer-core (renders), lottie-web (only to vendor the player)

npm run fetch                     # GMB API -> data/raw/ -> data/hk-gmb-1.json (+ LandsD DTM heights)
npm run fetch:offline             # re-process data/raw/ only
npm run build-lottie              # src/character.js -> assets/minibus.json + jsx/Minibus_Build.jsx
npm run vendor                    # node_modules/lottie-web -> live/vendor/lottie_light.min.js (+ licence)
npm run check                     # node --test: transform, live states, Lottie, house rules
npm run render                    # renders/06-minibus.mp4 + renders/06-minibus-poster.png
npm run render:social             # renders/06-minibus-social.mp4 (1080 x 1350)
node scripts/render.mjs --stills 20,140,234,400        # QA PNGs -> renders/.frames/
node scripts/render.mjs --poster-only --poster-frame 300
npm run serve                     # http://localhost:8146/projects/06-minibus/live/
```

Chrome for rendering: `--chrome <exe>` or `CHROME_PATH`, else a local chrome-headless-shell /
Chrome install is looked for (see `findChrome()` in `scripts/render.mjs`).

Outputs

| file | what |
|---|---|
| `renders/06-minibus.mp4` | 1920×1080, 30 fps, 14 s (420 f), H.264 High, yuv420p, CRF 16, about 1 MB |
| `renders/06-minibus-poster.png` | 1920×1080 still of frame 234 (16:35, climbing past Cotton Tree Drive) |
| `renders/06-minibus-social.mp4` | 1080×1350 (4:5) cut of the same 420 frames; stop labels stagger in two rows |
| `assets/minibus.json` | the character, Lottie 5.7 (400×300, 30 fps, 120 f, markers `drive` 0-59, `sleep` 60-119) |
| `jsx/Minibus_Build.jsx` | After Effects ExtendScript that builds the same character as shape layers |

## Live

`live/index.html` (GitHub Pages: `https://cityincode.github.io/kinetic-city/projects/06-minibus/live/`)
is plain static files with relative paths: it imports `../src/scene.js`, `../src/route.js` and
`../src/live-state.js` as ES modules, reads `../data/hk-gmb-1.json` and `../assets/minibus.json`,
and plays the character with the vendored `live/vendor/lottie_light.min.js` (lottie-web 5.13.0,
MIT, licence alongside).

- **Data, straight from the source.** The GMB API answers `GET` with
  `Access-Control-Allow-Origin: *` (checked 2026-12-09 with `curl` and an `Origin` header on
  `/route`, `/route-stop`, `/stop`, `/eta/route-stop` and `/eta/stop`; simple GETs need no
  preflight), so the page fetches `/eta/route-stop/2006408/2/{1..7}` itself every **60 s**. No
  change to `shared/live/collect.mjs` or the `live-data` workflow was needed. The route id is
  looked up once from `/route/HKI/1` in case TD reissues it. Clock skew is corrected from the
  API's `generated_timestamp`.
- **Where the minibuses are.** Minibuses only move forward, so the tracked (not "Scheduled") ETAs
  at stop k are every minibus on the road that has not reached k yet. The number between stop
  k-1 and k is `tracked(k) - tracked(k-1)`, the ones with the smallest ETAs at k; each sits at
  `1 - minutes left / scheduled segment time` along the segment (`busesOnRoute()`). The
  character is the minibus lowest on the hill (the one you could still catch); any others are
  small cyan capsules. Positions are recomputed every animation frame from the ETA timestamps,
  so they creep forward between refreshes, and the drawn position eases toward the estimate so a
  refresh never makes it jump.
- **Stop labels** read `N MIN` (live ETA) or `NOW` (magenta, under a minute), `HH:MM` dimmed
  with `TIMETABLE` when the only ETA is a scheduled departure, `PAUSED` when TD flags the stop's
  ETA off, `·` when nothing is listed.
- **Fallbacks, always said out loud.** Feed unreachable: violet `LIVE ETAS UNAVAILABLE ·
  SHOWING THE TIMETABLE`, the countdown comes from the timetable and says `TIMETABLE, NOT LIVE`,
  and the last good reading is kept for at most 5 minutes. Feed fine but no ETAs (night, or
  service suspended): the minibus sleeps at Central, `ROUTE 1 IS ASLEEP` and the first
  departure from the timetable. Running but nobody on the hill: it waits at Central with
  `WAITING AT CENTRAL · LEAVES CENTRAL HH:MM`.
- **Layout.** 1920×1080 sheet scaled to the window; tall windows (phones) switch to the portrait
  sheet (1080 wide, height from the window, staggered labels). `?offline` simulates a dead feed,
  `?portrait` / `?landscape` force a layout.

Local check: `npm run serve`, open `http://localhost:8146/projects/06-minibus/live/`.

## The character in After Effects

`jsx/Minibus_Build.jsx` (File > Scripts > Run Script File...) makes a 400×300, 30 fps, 4 s comp
`MINIBUS_char` with comp markers `drive` / `sleep` and seven shape layers (`face` parented to
`body`, two wheels, two puffs, shadow), with the same shapes, colours and keyframes as the
Lottie, so it can be hand-polished (easing, squash, a better blink) and re-exported with
Bodymovin to replace `assets/minibus.json`. **It was written without access to After Effects
and has never been run there.** It is plain ES3 ExtendScript using documented match names
(`ADBE Vector Shape - Rect`, `ADBE Vector Group`, ...), checked only for syntax (`node
--check`). Keys are linear or hold; the Lottie uses soft eases. Expect to fix small things.
Both files are generated from one spec (`src/character.js`); edit the spec, not the outputs.

## Files

```
src/route.js        pure transforms: coordinates, DTM sampling helpers, gap relaxation, headways ->
                    departures, scheduled running times, buses between stops, the clip clock
src/scene.js        layout (stops -> dots, monotone road) and the SVG drawing (title, clock, stops,
                    labels, day strip, zzz, credit); heroPlacement() sits both wheels on the road
src/clip.js         one weekday -> 420 precomputed frame states (deterministic)
src/live-state.js   live ETAs + now -> what to draw, including every fallback
src/character.js    the minibus spec -> Lottie JSON and After Effects JSX
scripts/fetch-data.mjs    API + DTM -> data/raw/ -> data/hk-gmb-1.json
scripts/build-lottie.mjs  writes assets/minibus.json and jsx/Minibus_Build.jsx
scripts/render.mjs        puppeteer-core -> render/frame.html -> PNG -> ffmpeg (H.264, yuv420p)
scripts/serve.mjs         zero-dep static server for the repo root (paths as on Pages)
scripts/vendor.mjs        copies lottie_light.min.js + MIT licence into live/vendor/
render/frame.html, frame.js, fonts.css   the frame page (?w=&h=, window.renderFrame(f))
live/index.html, live.js, vendor/        the live page
assets/minibus.json, assets/fonts/       Lottie, Noto Sans TC subset + OFL
test/route.test.js        9 tests (node:test)
```

## How it works

**1 · Real stops, real heights.** The stop API gives WGS84 and HK1980 Grid coordinates. The
fetch script streams the LandsD DTM zip through `zlib.inflateRaw` (no unzip, no 300 MB temp
file), reads only the grid rows around the seven stops, and samples bilinearly. The Central
stops sit on reclaimed land at 3-5 m; Peak Road is at 306 m; the last two stops are both at
about 417 m, so the line flattens at the top.

**2 · The road.** Stops become points (x from scheduled minutes, y from height), the ends are
extended flat past the termini (drawn faint), and a Fritsch-Carlson monotone cubic joins them,
so the road climbs smoothly without dipping. The same Hermite spline is evaluated to place the
minibus: its tilt is the chord between its two wheel contact points (±38°), so both wheels sit
on the road even where the curve bends.

**3 · The clip.** `buildClip()` walks the 420 frames in order once: clock, departures so far,
climb progress, rest/drive, Lottie frame (the drive loop slows to 40 % while resting), fade
out at the summit and fade in at Central between climbs. Any frame is then a pure lookup, so
`renderFrame(f)` can be called in any order and renders are byte-stable.

**4 · The Lottie.** Seven shape layers. `body` bobs 5 px four times per 2 s loop and breathes
(scale 101.5 / 97 from the bottom edge) while asleep; `face` is parented to it, its eyes blink
at frame 40 and close at 60; the wheels turn 720° over the drive loop (a cyan dot shows the
turn); two violet puffs leave the rear. The roof is a closed bezier that follows the body's
rounded corners exactly (cubic arcs, `k = 4/3·tan(θ/4)·r`).

**5 · Frames.** `scripts/render.mjs` serves the repo root, opens `render/frame.html` in headless
Chrome (LCD text off, sRGB), screenshots each frame and pipes PNGs into
`ffmpeg -f image2pipe ... -c:v libx264 -pix_fmt yuv420p -crf 16 -tune animation`. About 35 s
for 420 frames.

## Things to try

- `buildClip(data, L, { perClimb: 16 })` (six climbs a day) or `dayType: 'holiday'`.
- Swap x back to straight-line distance (delete `scheduledMinutesFromFirstStop`): the Central
  stops bunch up and the hill gets steeper; the label changes by itself.
- Draw the other direction (`route-stop/2006408/1`, Peak → Central) as a second, downhill
  character on the same road, using its own headways (first 06:45, last 00:25).
- Polish the character in AE with `Minibus_Build.jsx`, export with Bodymovin, drop the JSON in
  `assets/`, and the clip and live page pick it up (keep the 400×300 canvas and the two markers).

## Notes and limits

- The live position of each minibus is an **estimate** from ETAs and scheduled segment times,
  not GPS. The ETA endpoint lists at most three arrivals per stop, so with many minibuses on the
  hill at once (peak hours) the count can be short.
- The live page is only as fresh as the API; if TD changes the stop list, stops whose id no
  longer matches the committed list read `N/A` until `npm run fetch` is re-run.
- The Noto Sans TC subset (`assets/fonts/NotoSansTC-500-subset.woff2`) only holds the characters
  used on screen. It was taken once from Google Fonts (`fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@500&text=...`);
  new Chinese text needs a new subset, otherwise the browser falls back to a system font.
- Not wired into the root `index.html` or README yet (left for the owner).
