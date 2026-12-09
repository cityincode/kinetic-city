# House style: Neon and typhoon

One palette and one type system across every chapter, so four reference-led looks read as
one authored series. Values live in [house-style.json](house-style.json); code reads them
from there rather than hard-coding hex.

## Palette (from Hong Kong at night)

| Name | Hex | Source | Role |
|---|---|---|---|
| night | `#0E1A2B` | the harbour after dark | ground / background |
| paper | `#EDEAE2` | sodium-lit concrete, signage white | linework, type |
| storm | `#6C7480` | typhoon cloud, wet concrete | neutral structure |
| magenta | `#E2367A` | neon signage | primary accent, the one thing to look at |
| cyan | `#29C4D6` | signal lights, MTR glass | data highlights |
| violet | `#9B6BFF` | neon signs in the rain, night haze over the harbour | warnings, extremes, "now" |

Rules:
- Night is the ground in every chapter. Paper is for lines and type, never a large fill.
- No orange, ever: no orange, amber, salmon or ochre in any chapter, UI or render.
- Magenta is scarce: at most about 10% of the frame. Cyan marks data. Violet marks extremes.
- Tints in the json are for shading and depth only.
- Keep the reference forms (collage, isometric, exploded, ruled ribbons); the palette is what changes.

## Type

- Latin: **JetBrains Mono** (SIL OFL, in `shared/fonts/`, see `OFL.txt`). Titles uppercase,
  tracking 0.08em.
- Chinese: **Noto Sans TC** (Google Fonts) for bilingual captions.
- Data credit: uppercase, small, paper at 70%, bottom-left, same wording style in every chapter.
