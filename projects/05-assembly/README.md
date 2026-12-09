# 05 · ASSEMBLY: After Effects pipeline

The SUPERSTRUCTURE promo (about 40 s) is cut in After Effects from the code renders of
projects 01–04. A dockable ScriptUI panel reads a JSON shot list (`data/edit.json`) and builds:

- the project bins
- a 2.5D parallax precomp for each chapter (3D camera, a null-driven dolly, and depth layers with scale compensation)
- a 1920×1080 / 30 fps master with cross-wipe, venetian-blind and mask-based **shard** transitions
- per-character kinetic titles and coral accent "slams"
- a Track Null for the hands-on tracking pass
- an optional Render Queue entry

**Tech:** ExtendScript (ES3) for After Effects, plus Node tools for checking and previewing without AE. FFmpeg builds a fallback animatic.

```
05-assembly/
├─ jsx/Superstructure_Assemble.jsx   ScriptUI panel (entry point)
├─ jsx/lib/json.jsx                  JSON parser (no native JSON in old ExtendScript)
├─ jsx/lib/easing.jsx                KeyframeEase helpers
├─ jsx/lib/parallax.jsx              camera rig, depth → z, scale compensation, drift, tail modes
├─ jsx/lib/transitions.jsx           linear wipe, venetian blinds, shard masks, fade
├─ jsx/lib/kinetic.jsx               addKineticText(), addAccentSlam()
├─ expressions/*.txt                 standalone expression presets (commented)
├─ data/edit.json                    the shot list (the only file you edit to re-cut)
└─ tools/                            validate · es3-check · jsx-sim · mock-layers · ffmpeg-preview
```

## How to run

### 0. Check the edit (no AE needed)

```bash
cd projects/05-assembly
npm install                 # acorn, used by the ES3 checker and the simulator
npm run es3                 # every .jsx parses as ECMAScript 3, no ES5 library calls
npm run validate            # edit.json schema + referenced renders/manifests (missing = WARN)
npm run sim                 # dry-runs the JSX against a stubbed AE object model
npm run animatic            # renders/05-animatic.mp4 via ffmpeg (skips missing chapters)
```

You can test before the other projects have rendered:
`node tools/mock-layers.mjs --with-video` writes a fake repo root to `%TEMP%/superstructure-mock`.
Then run `node tools/validate.mjs --root <that path>` and do the same for `jsx-sim.mjs` and `ffmpeg-preview.mjs`.

### 1. Run in After Effects (2020 or later recommended; written for older builds too)

1. *Edit › Preferences › Scripting & Expressions*: turn on **Allow Scripts to Write Files and Access Network**. The script only reads files, but it creates the `renders/` folder when you queue a render.
2. **One-off:** *File › Scripts › Run Script File…* → `projects/05-assembly/jsx/Superstructure_Assemble.jsx`. A floating palette opens.
3. **Dockable:** copy `Superstructure_Assemble.jsx` **and the `lib/` folder next to it** into
   `C:\Program Files\Adobe\Adobe After Effects <ver>\Support Files\Scripts\ScriptUI Panels\`
   (macOS: `/Applications/Adobe After Effects <ver>/Scripts/ScriptUI Panels/`). Restart AE and open it from the **Window** menu. The `#include "lib/…"` paths are relative to the script file, so `lib/` has to come with it.
4. In the panel, **Browse…** to the repo root (the folder that contains `projects/`). The panel remembers it. Pick the options and click **Assemble SUPERSTRUCTURE**.
5. The whole build is one undo step (*Edit › Undo Superstructure Assemble*). Any error is shown in an alert with its line number, and the log stays in the panel.

### Render

- Tick *Add master to Render Queue*, or set `"render": {"queue": true}` in `edit.json`.
- The output-module template comes from `render.outputModuleTemplate`. The default is `"H.264 - Match Render Settings - 15 Mbps"` (AE 2023+). For older AE, create a template with that name or change the name in the JSON. If the template is missing, the script logs a WARN and uses AE's default.
- Output: `projects/05-assembly/renders/05-assembly.mp4`.

## What is automated, and what the artist does by hand

| Automated by the script | Hands-on in AE (by design) |
|---|---|
| Importing PNG sequences (sequence + forceAlphabetical, conformed fps, straight alpha) and mp4s | **Motion tracking** of chapter 02 (see below) |
| Chapter precomps with a camera rig, depth placement, scale compensation and drift | **Final grade**: adjustment layer with Lumetri/Curves, plus grain to marry the four render styles |
| Fallbacks when renders are missing: manifest → mp4 → labelled placeholder | **Sound design**: music, risers and whooshes on the transitions and the coral slams. Sync to markers. |
| Edit timing, overlaps and transitions from JSON | **Hand-keyframed polish**: graph-editor curves on the dolly, title timing against the music, tuning the shard stagger |
| Kinetic titles, subtitles, captions and accent slams | Font choice. The script uses Arial Bold as a safe default; swap in the display face. |
| Track Null and an instruction marker | Checking each chapter's layer depths and the Dolly/Sway/Drift sliders |
| Render Queue entry | |

### Motion-tracking pass (chapter 02 · CROWD)

The script creates **Track Null - CROWD**. The layer has an instruction marker and spans the CH02 shot in the master. The CROWD title is named `TITLE CROWD (parent me to Track Null)`.

1. In `SS_Master`, select layer **CH02 CROWD**, then go to *Window › Tracker › Track Motion*. AE opens the layer in the Layer panel.
2. Put Track Point 1 on a high-contrast feature that stays in view, such as a roof corner or the end of a conveyor tube. Enlarge the search region, because the dolly moves things a lot.
3. Click **Analyze forward** and step through the result. Fix any frames where the point drifts, then re-analyze from there.
4. Click **Edit Target…** → **Track Null - CROWD**, then **Apply** (X and Y).
5. Go to the **first tracked frame**. Pick-whip the title's *Parent* to **Track Null - CROWD**. The title now rides the footage. Parenting at the first tracked frame keeps its current offset, so the title doesn't jump.
6. Optional: parent the matching coral slam to the null as well, or use the *depth-parallax* preset so the title lags slightly.

The tracker needs a human: picking a good feature, judging confidence and fixing drift can't be done reliably from a script.

## How it works

### 1. Parallax scale math

An AE camera with Zoom **Z** sits at **z_cam = −Z** and looks down +z. Anything on the z = 0 plane renders at exactly 100 %. A layer pushed back to depth **z** is at distance **Z + z**, so it would render at `Z / (Z + z)` of its size. Pre-scaling it by the inverse cancels this:

```
scale = (Z + z) / Z  =  (z_cam − z) / z_cam      (× overscan, × cover-fit if the render isn't 1920×1080)
```

With Z = 2666.67:

- the far layer at z = +2400 gets 190 %
- the near layer at z = −600 gets 77.5 %

At frame 0 every layer lines up exactly like the flat render (`jsx-sim` checks this numerically). The rig then dollies the camera forward. Near layers (short distance) grow and slide more than far ones, and that difference *is* the parallax.

Manifest depth (0 = far, 1 = near) maps to z linearly: `z = zFar + (zNear − zFar) · depth`.

`overscan` (1.08) leaves `(overscan−1)/2 · 1920 ≈ 77 px` of slack per side. Rig sway of S px moves a layer by about `S · Z / distance` px on screen. Overscan has to cover that.

`validate` refuses a dolly that would push the camera through the nearest layer (`zNear > dolly − Z`).

### 2. Camera rig and expressions

- **Camera Rig** is a 3D null with four sliders: *Dolly*, *Sway*, *Drift* and *Dolly Progress*. *Dolly Progress* is keyframed 0 → 1 with a strong ease (influence 70 %). The Position expression is `value + [sin(t·0.45)·Sway, sin(t·0.9+1.3)·Sway·0.4, Progress·Dolly]`. The camera is parented to the rig, so you re-time the move with two keys and re-size it with one slider.
- Each depth layer gets a **drift** expression: a seeded sine whose amplitude is `Drift · depth`. Near planes float a little on their own, on top of the true camera parallax. It's deterministic because the seed is fixed per layer index.
- **Tail modes** (`shot.tail`: `freeze` | `loop` | `pingpong`): if a source is shorter than its shot, Time Remapping gets an expression. For example, the TRUSSWALL layer export is 5 s for a 10 s shot, so it ping-pongs.

### 3. Kinetic text (per-character animators)

```
Text layer
 ├─ Effects › "Tracking" (Slider)          keys: 240 → 30 → 45 → 160, KeyframeEase influence 85 %
 └─ Text › Animators
     ├─ "SS Reveal"   Range Selector (Shape = Ramp Up), Offset −100 % → +100 %
     │                Position [0, 90, 0], Opacity 0
     └─ "SS Tracking" Range Selector 0–100 %, Tracking Amount = effect("Tracking")(1)
```

Animator values are offsets, applied in proportion to how strongly each character is selected. With *Ramp Up*, characters to the left of the range are 0 % selected and characters to the right are 100 %. Sweeping Offset from −100 % to +100 % runs that ramp across the word, so letters rise and fade in one after another. The Offset keys use `KeyframeEase(0, 15)` in and `KeyframeEase(0, 85)` out, so the sweep starts fast and settles gently.

`easing.jsx` works out how many KeyframeEase objects each property needs: 1 for spatial or 1-D properties, n for non-spatial n-D. Getting that count wrong is the most common reason ease scripts throw.

### 4. Transitions

Each transition is applied to the incoming layer, which sits above the outgoing one and overlaps it by `transition.duration`.

- **Linear Wipe / Venetian Blinds:** Transition Completion is keyed from 100 % to 0 %. Parameters are addressed by index, so the script also works in localised AE.
- **Shard:** the frame is cut into a triangle fan around a seeded, jittered apex. The four corners are always among the perimeter points, so every triangle's outer edge lies on one side of the frame and the fan tiles the frame exactly (`jsx-sim` checks that the landed areas add up to 1920×1080). Each shard is an Add-mode mask. Its path is keyed from a "thrown" pose (shrunk, rotated and pushed outward along its centroid direction) to its landed pose, with staggered starts. Mask expansion of 2 px hides the anti-aliased seams.

### 5. ExtendScript rules this code follows

- ES3 only: `var`, no arrow functions, no `forEach`/`map`/`indexOf` on arrays, no `trim`, no `JSON`. `tools/es3-check.mjs` parses with acorn `ecmaVersion: 3, allowReserved: "never"` and scans tokens for ES5 library calls.
- References are fetched again after every `addProperty`, because adding a property invalidates sibling references in AE's DOM.
- Properties are addressed by matchName (`"ADBE Transform Group"`, `"ADBE Text Percent Offset"`…), never by display name.

### The animatic (no AE)

`tools/ffmpeg-preview.mjs` follows the same timeline rule as the JSX:

```
start[i] = end[i−1] − transition[i].duration
```

It normalises each available chapter mp4 (fps, cover-scale, `tpad` clone if it's too short), draws titles, captions and the accent bar with `drawtext`/`drawbox`, and chains `xfade`:

| edit.json transition | xfade |
|---|---|
| linear-wipe | wipeleft |
| venetian-blinds | hlslice |
| shard | diagtl |
| fade | fade |

Missing chapters, or chapters still rendering, are skipped and the timeline is re-flowed. If nothing is available it says so and exits 0.

The font is the house typeface, `shared/fonts/JetBrainsMono-VF.ttf` (see `shared/HOUSE_STYLE.md`). In `fontfile=` the drive colon has to be escaped as `\:` because `:` separates drawtext options. Caption text gets the same escaping (for example *CHAPTER 02 : …*).

## Expression presets (`expressions/`)

| File | Use |
|---|---|
| `wiggle-with-seed.txt` | wiggle with a fixed `seedRandom` per layer, plus an optional posterized "stop-motion" mode |
| `inertial-bounce.txt` | overshoot after the last key: damped sine `v·sin(ωt)/e^(kt)/ω` |
| `loopout-pingpong-drift.txt` | two eased keys become an endless float, plus a non-repeating secondary sine |
| `depth-parallax.txt` | 2D parallax without a camera. Reads the "Camera Rig" null's move and a per-layer *Depth* slider, then shifts by `depth²·strength`. |
| `text-tracking-slider.txt` | Tracking Amount driven by a "Tracking" slider, with a clamp and optional "breathing" |

## Reusable parts

- `jsx/lib/*.jsx` drops into any AE script.
- `edit.json` plus `validate.mjs` is a pattern for any JSON-driven edit.
- `jsx-sim.mjs` is a reusable way to unit-test ExtendScript logic in Node.
- `ffmpeg-preview.mjs` builds a stand-in cut from any shot list.

## Known risks (untested in AE: this machine has no After Effects)

`jsx-sim` checks the script's own logic, but its stubs accept every call. These AE-side assumptions still need a first run in AE:

- **Text matchNames.** The script assumes `"ADBE Text Position 3D"`, `"ADBE Text Range Advanced"` › `"ADBE Text Range Shape"` (value 2 = Ramp Up) and `"ADBE Text Levels Max Ease"`. If setting the shape fails, the script falls back to Square with Offset 0 → 100, which still works.
- **Effect parameter indices** for Linear Wipe and Venetian Blinds. Index 1 is Completion, then Angle/Direction, Width and Feather.
- **`camera.parent = rig`** is expected to keep the camera's world position (no-jump parenting). If the camera jumps, set its Position to `[50, 50, −Zoom]`. That is the rig null's anchor plus the camera distance.
- **Mask paths on the precomp layer** use layer-space pixels. This assumes the precomp is 1920×1080.
- **Output-module template names** differ between AE versions. A missing template only logs a WARN.
- **Fonts.** `JetBrainsMono-Bold` is a PostScript name: install JetBrains Mono (from `shared/fonts/`) before running the script. Older AE fails silently and keeps the default font.

## Things to try

- Set `shard.params.count` to 20 and `stagger` to 0.8 for a slower, more architectural shatter. Change `seed` until the apex sits on something interesting.
- Change `Shape` on *SS Reveal* to **Triangle** and animate *Amount* instead of Offset, so letters pop in from the middle out.
- Add a second animator with **Wiggly Selector** on Rotation for a jittery "typewriter" title on chapter 01.
- Keyframe the rig's **Dolly** slider negative for a pull-out on the end card, or add a Y-rotation on the rig for an orbit. The scale math still holds at frame 0.
- Use `inertial-bounce.txt` on the coral slam's Scale instead of the hand-set overshoot keys.
- Turn on Depth of Field on the camera with Focus Distance = Zoom. The z = 0 plane stays sharp and the near and far layers go soft.
- Swap `tail: "pingpong"` for `"loop"` on chapters whose exports were rendered as seamless loops.
