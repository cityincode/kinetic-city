# Real-data contract (Hong Kong)

The four chapters are **parallel readings of one real place**, defined in `shared/place.json`
(Central → Mid-Levels → The Peak). Each chapter reads a different real dataset about that
ground through its own drawing system. They are not one shared 3D city.

Every chapter must:

1. **Fetch reproducibly.** A script (`scripts/fetch-data.*` or `python -m ... fetch`) downloads
   raw data into `data/raw/` (git-ignored if > 5 MB) and writes a small processed file
   (`data/hk-*.json`, committed) that the renderer reads. Rendering must work offline from
   the processed file.
2. **Use real data and label it honestly.** If the ideal dataset doesn't exist openly, use the
   closest real proxy and call it what it is (e.g. never call vehicle counts "footfall").
   Never invent values and present them as data.
3. **Credit on screen and in the README.** A small source line in the render
   (e.g. `DATA: LANDS DEPARTMENT, HKSAR / © OPENSTREETMAP CONTRIBUTORS · 2025`) and a README
   "Data" section: source URL, licence/terms, retrieval date, fields used, and how the code
   transforms them.
4. **Let the data change the composition**, not just tweak parameters. The real ground
   (harbour edge, slope, street grid, density) should visibly shape the image, moving the
   piece away from its style reference and toward this place.
5. **Be polite to servers.** Cache downloads, rate-limit API calls, send a generic
   User-Agent (`superstructure-portfolio/1.0`) with no personal details.

Preferred open sources (verify each yourself; they may have moved):
- DATA.GOV.HK (Hong Kong government open data portal, incl. historical archive API)
- CSDI portal (Common Spatial Data Infrastructure; Lands Department building and terrain data)
- Hong Kong Observatory open data API (data.weather.gov.hk)
- OpenStreetMap via Overpass API (ODbL; attribution required)
