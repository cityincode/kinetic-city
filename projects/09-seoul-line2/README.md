# 09 · SEOUL LINE 2: one weekday of the loop, wound up a tower the Han runs through

Chapter 09 of *KINETIC CITY*, and episode two of **loop lines of the world** (episode one is
[07-yamanote](../07-yamanote/), Tokyo): **KINETIC CITY: Seoul**. It reads Seoul Metro
**Line 2** (2호선), the city's 43-station circle line, through one real weekday.

Same series grammar as Tokyo: a tall (1080 × 1920, 9:16) isometric drawing of one structure
on a plinth engraved with the real map; the stations climb it as a spiral ramp; every station is
a cut-away room sized by its real boardings; every train is a capsule placed from the published
timetable; a whole service day, first train to last, in 15 s, with a small clock; and a sound
layer generated from the same departures.

**Seoul's own tower.** Tokyo was a round lattice mast. Seoul is a stacked **apartment slab**,
the 아파트 block that is the city's most repeated building, and Line 2 is the one loop that
crosses the **Han twice**, so the slab is cut in two by the river:

- the **lower block is Gangbuk** (강북, north bank): the 20 north-bank stations, **238 Hapjeong
  at the foot**, climbing through Hongdae, City Hall and Wangsimni to **214 Gangbyeon**;
- between the blocks the tower stands on **bare pilotis in the river**: the Han is a translucent
  band at water level, oriented like the real river on the plinth map and drifting west;
- the ramp crosses that void on a **truss span: the Jamsil crossing** (잠실철교, Gangbyeon to
  Jamsillaru);
- the **upper block is Gangnam** (강남, south bank): the 23 south-bank stations, **215 Jamsillaru
  to 237 Dangsan at the crown**, through Gangnam, Sadang and Guro Digital Complex;
- the link that closes the loop, the **Dangsan crossing** (당산철교, Dangsan to Hapjeong), is a
  **glass tube** that drops from the crown to the foot, through the river again.

The ramp is not a circle but a **rounded rectangle** (a superellipse, exponent 4) that follows the
slab. Each block carries its painted name on its long face (강북, 강남), the way Seoul blocks
carry their 동 number. The **outer loop** (외선, clockwise on the map, 201 → 202 → ...) climbs
the outer lane; the **inner loop** (내선, counter-clockwise) comes down the inner lane. The
**Seongsu and Sinjeong branches** are noted and drawn as **small stubs** off 211 Seongsu and
234 Sindorim, with their real shuttles running on them as dots. Over 15 s the camera rises from
the plinth (first train, 05:17) to the crown (last train in, 01:14) and orbits 26°.

A strip under the title is the day itself: trains on the loop every 5 minutes, from the real
timetable, with a violet "now" cursor and the peak (60 trains at 08:20) marked. The small violet
clock is KST; the beacon on the rooftop mast blinks "now".

**Palette & type, house style "Neon and typhoon"** (`shared/HOUSE_STYLE.md`; every colour is
read from `shared/house-style.json` or mixed from it). **Night** ground, **paper** linework and
type, **storm** structure (slab, ramp deck, plinth). **Cyan** is data: inner-loop trains, boardings
numbers, lit rooms, the river, the day profile; outer-loop trains are paper leaning cyan.
**Magenta** is scarce: one train set followed all day (13 runs, 05:36 to 23:35), tagged with its
train number. **Violet** is "now" and extremes: clock, cursor, beacon, the peak. Line 2's
official green (`#00A84D`) appears once, as the small line badge next to the title. No
orange-family colour appears anywhere (a test checks the hue of every colour in every file and in
rendered frames). Type is **JetBrains Mono** (`shared/fonts/`) for Latin and **Noto Sans KR**
(`fonts/NotoSansKR-VF.ttf`, SIL OFL 1.1, `fonts/OFL.txt`, unmodified from google/fonts) for
Korean; `render.mjs` loads exactly these two files with system fonts off.

- **Tech:** plain Node ES modules → SVG strings → `@resvg/resvg-js` (PNG) → FFmpeg (H.264 +
  AAC), the 07-yamanote pipeline (axonometric projector, painter's sort, worker pool, ffmpeg
  pipe), plus a WAV synthesiser written in Node.
- **Only dependency:** `@resvg/resvg-js`. Fetching uses Node's built-in `fetch`.

## Data

| | |
|---|---|
| **Timetable** | Seoul Metro (서울교통공사), *서울 도시철도 열차운행시각표* (Seoul urban railway train timetable), data.go.kr dataset **15098251**, <https://www.data.go.kr/data/15098251/fileData.do>, file of **2026-09-14** (`20260901` edition). One row per train per station: line, station code, weekday / Saturday / holiday, direction (IN 내선, OUT 외선), train code, **arrival and departure to the half minute**, origin and destination. A **keyless file download** (no login, no key). Only Line 2 weekday (`DAY`) rows are used: 23,363 rows, 528 loop trips (267 outer, 261 inner; 430 of them full laps, Seongsu to Seongsu) and 448 branch shuttle trips. **This is the real per-train timetable**, nothing modelled. |
| **Ridership** | Seoul Metro, *역별 일별 시간대별 승하차인원 정보* (boardings and alightings per station, per day, per hour), data.go.kr dataset **15048032**, <https://www.data.go.kr/data/15048032/fileData.do>, file **2025-12-31** (calendar year 2025). Gate counts: 승차 = tapped in. The room size is the **average weekday boardings** over the **244 weekdays of 2025** (Monday to Friday, public holidays excluded, list in `src/data.js`), **Line 2 gates only** (Seoul Metro reports transfer stations per line). The line's hourly boardings (sum of the 43 stations) also drive the lit windows and the low drone. Keyless file download. |
| **Stations** | Wikidata (Query Service, SPARQL) for Korean and English labels and coordinates of the 51 items (43 loop + 8 branch stations) pinned in `src/data.js`. **Licence CC0.** Order and numbering (201 City Hall ... 243 Chungjeongno) are Seoul Metro's own, fixed in `src/data.js`. English names are Wikidata's English labels (the official English names, e.g. "City Hall", "Sports Complex"); labels on screen shorten "University" to "Univ.". |
| **Licences** | Both data.go.kr files are published with **이용허락범위: 제한 없음** (use permitted without restriction) and no fee; the source is credited on screen and here. So the **Line 2 extracts are committed** (`data/raw/line2-timetable-weekday.csv`, re-encoded UTF-8, and `data/raw/line2-ridership-2025.json`); only the two **full national files** (all lines, 32 MB and 24 MB) are **git-ignored, for size**. Wikidata CC0; Noto Sans KR and JetBrains Mono SIL OFL 1.1. Nothing used here needed to be withheld. |
| **Credit on screen** | `TIMETABLE: SEOUL METRO 열차운행시각표, WEEKDAY, 2026-09 EDITION, DATA.GO.KR` / `RIDERSHIP: SEOUL METRO 승하차인원 2025, WEEKDAY MEAN · STATIONS: WIKIDATA (CC0)` / `KINETIC CITY 09 · DRAWN IN CODE FROM REAL DATA · TRAIN SET CHAINING INFERRED` |
| **Retrieved** | 2026-12-09 (UTC). Processed dataset `data/line2.json` (about 420 KB, one run per line). |

**What is real and what is modelled.**

- **Real:** station order, numbering, Korean and English names, coordinates; average weekday
  boardings per station (2025) and the line's boardings per hour; every arrival and departure of
  every weekday train, its direction and train code; the branch shuttles; first train (05:17, a
  Sinjeong branch shuttle; first loop train 05:30 from Samseong), last arrival (01:14 on the
  Sinjeong branch; last loop arrival 01:00 at Euljiro 1-ga); dwell times; trains on the loop at
  any minute; the peak (60 at 08:20). Tests check that every link of the loop is run in both
  directions, that 430 full laps close on themselves, that every run moves forward in time between
  adjacent stations.
- **Inferred (labelled on screen):** **train sets.** The file has no set or rolling-stock id, only
  a train code per trip. A trip that ends at a station is chained to the next trip that starts
  there in the same direction within 2.5 min (a lap ending at Seongsu 08:28:30 and one leaving
  Seongsu 08:29:00 are the same train). The longest chain (13 trips, inner loop, 05:36 to 23:35)
  is the magenta set. Its train codes are real; that they are one physical train is an inference.
- **Modelled (small):** a train's motion between two stations is an eased interpolation between
  the published departure and the next published arrival (the timetable has no positions between
  stations). The plinth map joins stations by straight lines, and **the Han on the map is
  schematic**: a straight band through the middles of the two real crossing links, not the river's
  true course.
- **Drawing choices, not data:** the spiral spacing uses the median scheduled run time per link
  plus a half-minute stop; the Jamsil span is stretched to 0.42 of a turn so the river void can be
  seen; room footprints scale with the **square root** of boardings (so 243 Chungjeongno, 11,560,
  is still a room next to 222 Gangnam, 91,108); the slab, pilotis, painted names and the mast are
  form. Lit windows are a drawing too, but their share follows the real line-wide boardings of
  that hour. Weekday only: Saturdays and holidays run a different timetable (also in the file).
- **No live data:** this is one weekday of the published timetable, not train positions on a
  particular day (no delays, no service changes).

**Sound** (`src/audio.js`, written as a 48 kHz stereo WAV in Node, no samples). Every scheduled
departure in the day is one soft sine tone (21,555 tones in 13.5 s, so they fuse into a shimmer
that follows the timetable's density): **pitch = the height of the station on the spiral**,
quantised to a pentatonic scale over three octaves (Hapjeong at the foot lowest, Dangsan at the
crown highest), **pan = where the station sits in plan**. The magenta set's departures ring
louder with an octave partial, so its laps sound as a rising run about once a second (one lap of
the real timetable is about 89 minutes, about 1 s of video), dropping back when it falls down the
Dangsan tube. Departures onto either Han crossing add a quiet sub-octave. Under it, a low fifth
whose level follows the line's real boardings per hour. No compression: dawn is sparse and quiet,
the peaks dense. The WAV is exactly 720,000 frames = 15.000 s, the length of the 450-frame video.

**Live version (not built).** Seoul publishes real-time train positions
(`swopenapi.seoul.go.kr`, *realtimePosition*, per line) and the endpoint does answer browsers
(`Access-Control-Allow-Origin: *`, checked 2026-12-09). But it is not genuinely keyless: without a
registered key only the public `sample` demo key works, and it returns at most five rows (five
of the 52 trains on line 2 at the time of the check). Working around that cap would not be fair use
of a demo key, so no live page is built. A live version needs: a key registered on
data.seoul.go.kr by the user, kept server-side; a small proxy or edge function that polls line 2
every 10 to 20 s and serves the positions as JSON; and a client that reuses `src/scene.js`
unchanged (plain ES modules), placing each reported train at its station or link on the spiral
instead of reading the timetable. No key was registered for this project.

## Run / render

```bash
cd projects/09-seoul-line2
npm install

npm run fetch                   # Wikidata + data.go.kr files -> data/raw/ -> data/line2.json
npm run fetch:offline           # re-process data/raw/ only (no network)
node scripts/fetch-data.mjs --refresh   # download the national files again (a newer edition)

npm test                        # node --test: data integrity, time window, audio, house rules
npm run audio                   # renders/09-seoul-line2.wav (about 3 s)
npm run render                  # poster PNG, WAV, then renders/09-seoul-line2.mp4 with sound
npm run poster                  # just renders/09-seoul-line2-poster.png
npm run stills                  # renders/stills/09-seoul-line2-still-NNN.png
node scripts/render.mjs --poster-minute 1110      # an 18:30 poster
```

`npm run fetch` on a fresh clone uses the committed Line 2 extracts and only queries Wikidata if
`data/raw/wikidata-stations.json` is missing; `--refresh` downloads the two national files
(about 56 MB) and rebuilds the extracts.

Outputs:

| file | spec |
|---|---|
| `renders/09-seoul-line2.mp4` | 1080 × 1920, 30 fps, 450 frames = 15.0 s, H.264 (libx264, CRF 17, `-tune animation`), yuv420p, AAC 192 kb/s stereo, faststart |
| `renders/09-seoul-line2-poster.png` | 1080 × 1920, the whole tower at the morning peak (08:20, 60 trains) |
| `renders/stills/` | frames 40 (06:19), 140, 215 (15:10), 300, 400 of the clip |
| `renders/09-seoul-line2.wav` | the sound layer alone, 48 kHz stereo 16-bit, 15.000 s (git-ignored, rebuilt by `npm run audio`) |

Timeline (15 s): 0 to 0.4 s still at 04:55, before the first train; 0.4 to 13.9 s the service day
04:55 to 01:25 runs linearly (about 3 minutes of timetable per frame, so each capsule is drawn
with 3 minutes of motion blur and a bright head); 13.9 to 15 s the line is still, "LAST TRAIN
IN · LINE STILL". Picture and sound read the same clock (`src/timeline.js`).

## Files

```
scripts/fetch-data.mjs     Wikidata + data.go.kr (timetable, ridership) -> data/raw/ -> data/line2.json
scripts/render.mjs         SVG -> resvg -> ffmpeg (with the WAV); worker pool; poster; stills
scripts/audio.mjs          writes the WAV
src/data.js                station table, branches, CSV parsing (CP949), trips, set chaining, ridership, dataset
src/schedule.js            position of a run at minute t, active-run index, departures (pure)
src/timeline.js            frame <-> service-day minute <-> second, shared by picture and sound
src/scene.js               (dataset, frame) -> SVG: slab, river, ramp, rooms, tube, stubs, trains, map, overlay
src/audio.js               departures -> tones -> PCM -> WAV (pure)
src/geometry.js, svg.js    copied from 07-yamanote: projector, RNG, SVG string builder
fonts/                     Noto Sans KR variable TTF + OFL.txt
data/line2.json            the dataset
data/raw/                  Wikidata rows, Line 2 extracts and file metadata (committed); *-all.csv (ignored)
test/data.test.js          8 tests   test/audio.test.js 5 tests   test/style.test.js 6 tests (19)
```

## How it works

**1 · Stations.** `src/data.js` fixes the 43 loop stations in Seoul Metro order with their
Wikidata items, and the two branches (Seongsu: 용답, 신답, 용두, 신설동; Sinjeong: 도림천,
양천구청, 신정네거리, 까치산). The Han crossings are the links 214 → 215 and 237 → 238.

**2 · Timetable.** The national file is CP949; `decodeKR` reads it with the built-in
`TextDecoder('euc-kr')`. Rows of line 2, `DAY`, are grouped by direction and train code; each group
sorted by time is one trip `[[station, arr, dep], ...]`, minutes after 00:00 with the file's 24 and
25 o'clock kept as the same service day. Trips touching a branch station become branch shuttles.

**3 · Where is a train at minute t.** `positionAt(run, t)` finds the stop it is standing at
(between published arrival and departure) or the link it is on and the fraction along it.
`makeIndex` keeps runs sorted by start so a frame only looks at the 60 or so that can be running.

**4 · Tower geometry.** The ramp centre-line is the superellipse |x/9.4|⁴ + |y/6.8|⁴ = 1,
re-sampled by arc length so stations are spaced evenly in plan. Spiral order starts at Hapjeong,
so the two arcs are the two banks. Station p sits at the cumulative weighted run time `s_p`,
at plan position `0.56 + 5·s/S` laps (whole turns, so foot and crown share a plan position for the
tube) and at a height that is linear within each bank: 5 to 33 (Gangbuk), 33 to 41 over the
Jamsil span, 41 to 73 (Gangnam). The river is at 31.4, under the span. Lanes at ∓0.7 (inner,
outer). Rooms are boxes outward along the curve's normal: width `0.9 + 3.6·k`, depth
`1.35 + 2.8·k`, height `1.5 + 2.0·k` with `k = √(boardings / max)`; one dot per 1,000 boardings.

**5 · Projection and painter's sort, around a river.** The 04-trusswall projector, `iso30`. Every
element is an item with a depth; items are sorted far to near in three layers: the far city walls,
**everything below the water**, the translucent river band, then **everything above it**. A plane
seen from above covers exactly what is under it, so the lower block, the pilotis' feet and the
lower ramp read through the water while the span and the upper block stand over it. The tube and
pilotis are split at the waterline.

**6 · Motion blur, labels, overlay.** As 07-yamanote: each live run is sampled across the last
frame's 3 minutes and drawn as thickening, brightening segments with a head dot; labels treat
every room box (its projected outline), the slab and the river's painted name as obstacles: busiest
stations first, each takes the nearest free spot beside its room on the outer side of the spiral,
with a thin leader, and is dropped for that frame only if none is free (rooms behind the slab
usually are); the two crossing labels take the nearest free spot on the margins; text laid flat on
the facade and on the water is kept left-to-right and never mirrored as the camera orbits.

**7 · Sound.** See *Sound* above. `events()` lists the tones; `synth()` mixes them with rotating
phasors (cheap and exact), adds the drone, normalises to -3 dBFS; `wav()` writes 16-bit PCM.

**8 · Frame piping.** Worker threads each own a prepared dataset and resvg; frames go to
`ffmpeg -f image2pipe` strictly in order, with the WAV as the second input.

## Things to try

- `--poster-minute 1110` for the evening peak, `--poster-minute 335` for the first loop trains.
- In `src/scene.js` `GEO`: `pw: 2` for a round ramp (Tokyo's), `pw: 8` for an almost square one;
  `bridgeTurns: 0.8` for a long, slow Jamsil span.
- Render Saturday (`SAT`) or holiday (`END`) from the same file: change the `DAY` filters in
  `fetch-data.mjs` and run it with `--refresh`.
- Colour the 80 inferred train sets with tints of cyan and violet instead of by direction.

## Honest notes

- Boardings are gate counts on Line 2 gates; at transfer stations passengers who change lines
  inside the paid area are not counted, and 까치산 (Kkachisan, the Sinjeong branch terminus) has no
  Line 2 row in Seoul Metro's file (its gates are counted under Line 5), so its stub dot is drawn
  at the minimum size.
- The timetable is a plan, the weekday of the 2026-09 edition, not what ran on a given day.
- Train sets are inferred by chaining; motion between stations and the map's straight links and
  schematic river are modelled.
- Painter's sorting by item centre can misorder where a large room meets the slab face; it is rare
  and small at this scale.
