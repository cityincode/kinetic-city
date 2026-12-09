"""Fetch + process the real data for Central -> The Peak.

    python -m shards.cli fetch              # download what is missing into data/raw/, then process
    python -m shards.cli fetch --refresh    # re-download everything
    python -m shards.cli fetch --offline    # only re-process the cached raw files

Sources (see README "Data"):
  * Lands Department (LandsD) "Building" dataset on the CSDI portal, OGC WFS
    (footprints + BaseHeight/TopHeight in mPD + storeys) and its non-spatial tables
    BuildingRelateOPStructure -> OPStructure -> OP (Occupation Permit number and date).
  * LandsD 5 m Digital Terrain Model (whole territory, ESRI ASCII grid, HK1980 Grid).
  * Geodetic Survey of Hong Kong coordinate-conversion API (WGS84 -> HK1980 Grid control
    points, to place the DTM).
  * OpenStreetMap natural=coastline via the Overpass API.

Writes the two small, committed files the renderer reads offline:
  data/hk-buildings.json   one row per LandsD building (oriented box, heights, OP year...)
  data/hk-terrain.json     30 m elevation grid (mPD) + the harbour coastline in local metres

Only stdlib urllib + numpy. Every request carries the generic User-Agent below, downloads
are cached in data/raw/ and calls are spaced >= 1 s apart.
"""
from __future__ import annotations

import csv
import html
import io
import json
import math
import time
import urllib.parse
import urllib.request
import zipfile
from datetime import date
from pathlib import Path

import numpy as np

from . import geo

UA = "superstructure-portfolio/1.0"
WFS = ("https://portal.csdi.gov.hk/server/services/common/"
       "landsd_rcd_1637211194312_35158/MapServer/WFSServer")
DTM_URL = "https://www.landsd.gov.hk/landsd_psi_data/SMO/data/Whole_HK_DTM_5m.zip"
GEODETIC = "https://www.geodetic.gov.hk/transform/v2/"
OVERPASS = "https://overpass-api.de/api/interpreter"
FLOOR_M = 3.2           # storey height used when only a storey count is known
TERRAIN_STEP = 30.0     # metres between processed elevation samples

_last_call = [0.0]


def _get(url: str, data: bytes | None = None, timeout=300) -> bytes:
    wait = 1.0 - (time.monotonic() - _last_call[0])
    if wait > 0:
        time.sleep(wait)
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    finally:
        _last_call[0] = time.monotonic()


def _cached(path: Path, fetch, refresh: bool, offline: bool) -> Path:
    if path.exists() and not refresh:
        return path
    if offline:
        raise SystemExit(f"missing raw file {path} (run without --offline)")
    print(f"  fetching -> {path.name}", flush=True)
    blob = fetch()
    path.write_bytes(blob)
    return path


# =========================================================================== download
def download(place: dict, raw: Path, refresh=False, offline=False) -> dict:
    raw.mkdir(parents=True, exist_ok=True)
    b = place["bbox"]
    files = {}

    # LandsD buildings in the bbox (GeoJSON, WGS84)
    q = urllib.parse.urlencode({
        "service": "wfs", "version": "2.0.0", "request": "GetFeature",
        "typeNames": "csdi:Building", "outputFormat": "GEOJSON", "srsName": "EPSG:4326",
        "bbox": f"{b['south']},{b['west']},{b['north']},{b['east']},urn:ogc:def:crs:EPSG::4326"})
    files["buildings"] = _cached(raw / "bldg.geojson", lambda: _get(f"{WFS}?{q}"),
                                 refresh, offline)

    # Occupation-permit tables (territory-wide, paged 10 000 rows per request)
    # (short cache names: the repo lives in a deep Windows path, MAX_PATH = 260)
    for typ, short in (("BuildingRelateOPStructure", "op_rel"), ("OPStructure", "op_str"),
                       ("OP", "op")):
        def pages(typ=typ):
            out, start, header = [], 0, None
            while True:
                qq = urllib.parse.urlencode({
                    "service": "wfs", "version": "2.0.0", "request": "GetFeature",
                    "typeNames": f"csdi:{typ}", "outputFormat": "CSV",
                    "startIndex": start, "count": 10000})
                txt = _get(f"{WFS}?{qq}").decode("utf-8-sig")
                lines = txt.splitlines()
                if not lines:
                    break
                header = header or lines[0]
                body = lines[1:]
                out += body
                print(f"    {typ}: {len(out)} rows", flush=True)
                if len(body) < 10000:
                    break
                start += 10000
            return ("\n".join([header] + out) + "\n").encode("utf-8")
        files[typ] = _cached(raw / f"{short}.csv", pages, refresh, offline)

    # WGS84 -> HK1980 Grid control points (3 x 3 over the bbox, plus a margin)
    def control():
        pts = []
        for lat in np.linspace(b["south"] - 0.005, b["north"] + 0.005, 3):
            for lon in np.linspace(b["west"] - 0.005, b["east"] + 0.005, 3):
                qq = urllib.parse.urlencode({"inSys": "wgsgeog", "outSys": "hkgrid",
                                             "lat": f"{lat:.6f}", "long": f"{lon:.6f}"})
                r = json.loads(_get(f"{GEODETIC}?{qq}"))
                pts.append({"lon": float(lon), "lat": float(lat), "E": r["hkE"], "N": r["hkN"]})
        return json.dumps(pts, indent=1).encode()
    files["control"] = _cached(raw / "hk80.json", control, refresh, offline)

    # LandsD 5 m DTM (28.7 MB zip, 302 MB ASCII inside -- we stream only our window)
    files["dtm"] = _cached(raw / "dtm5m.zip", lambda: _get(DTM_URL, timeout=900),
                           refresh, offline)

    # OSM coastline (a little wider than the bbox so it runs off the edges cleanly)
    def coast():
        m = 0.005
        oq = (f'[out:json][timeout:90];way["natural"="coastline"]'
              f'({b["south"] - m},{b["west"] - m},{b["north"] + m},{b["east"] + m});out geom;')
        return _get(OVERPASS, urllib.parse.urlencode({"data": oq}).encode())
    files["coast"] = _cached(raw / "coast.json", coast, refresh, offline)
    return files


# =========================================================================== processing
def _read_csv(path: Path) -> list[dict]:
    with open(path, "r", encoding="utf-8", newline="") as fh:
        return list(csv.DictReader(fh))


def _op_years(files) -> dict:
    """BuildingCSUID -> earliest Occupation Permit year (int)."""
    rel = _read_csv(files["BuildingRelateOPStructure"])
    ops = _read_csv(files["OPStructure"])
    opd = _read_csv(files["OP"])
    op_date = {}
    for r in opd:
        d = (r.get("OPDate") or "")[:10]
        if len(d) == 10 and d[:4].isdigit():
            op_date[html.unescape(r["OPNo"])] = int(d[:4])
    struct_ops = {}
    for r in ops:
        struct_ops.setdefault(r["BuildingStructureID"], []).append(html.unescape(r["OPNo"]))
    years = {}
    for r in rel:
        for opno in struct_ops.get(r["BuildingStructureID"], []):
            y = op_date.get(opno)
            if y:
                k = r["BuildingCSUID"]
                years[k] = min(y, years.get(k, 9999))
    return years


def _read_dtm_window(zpath: Path, E0, E1, N0, N1):
    """Stream the ESRI ASCII grid out of the zip and keep only rows/cols inside [E0,E1]x[N0,N1]."""
    with zipfile.ZipFile(zpath) as z:
        name = [n for n in z.namelist() if n.lower().endswith(".asc")][0]
        with z.open(name) as fh:
            f = io.TextIOWrapper(fh, encoding="ascii")
            hdr = {}
            for _ in range(6):
                k, v = f.readline().split()
                hdr[k.lower()] = float(v)
            nrows, ncols = int(hdr["nrows"]), int(hdr["ncols"])
            cs, xll, yll = hdr["cellsize"], hdr["xllcorner"], hdr["yllcorner"]
            nodata = hdr.get("nodata_value", -9999)
            c0 = max(int((E0 - xll) / cs) - 2, 0)
            c1 = min(int((E1 - xll) / cs) + 3, ncols)
            r0 = max(int((yll + nrows * cs - N1) / cs) - 2, 0)
            r1 = min(int((yll + nrows * cs - N0) / cs) + 3, nrows)
            rows = []
            for r in range(r1):
                line = f.readline()
                if r >= r0:
                    rows.append(np.array(line.split()[c0:c1], float))
    Z = np.array(rows)
    Z[Z == nodata] = 0.0
    # cell centres; row 0 is the northern-most
    Es = xll + (np.arange(c0, c1) + 0.5) * cs
    Ns = yll + (nrows - np.arange(r0, r1) - 0.5) * cs
    return Z, Es, Ns


def _bilinear(Z, Es, Ns, E, N):
    fx = (E - Es[0]) / (Es[1] - Es[0])
    fy = (N - Ns[0]) / (Ns[1] - Ns[0])          # Ns decreasing -> positive steps
    i0 = np.clip(np.floor(fx).astype(int), 0, len(Es) - 2)
    j0 = np.clip(np.floor(fy).astype(int), 0, len(Ns) - 2)
    tx, ty = np.clip(fx - i0, 0, 1), np.clip(fy - j0, 0, 1)
    z00, z01 = Z[j0, i0], Z[j0, i0 + 1]
    z10, z11 = Z[j0 + 1, i0], Z[j0 + 1, i0 + 1]
    return (z00 * (1 - tx) + z01 * tx) * (1 - ty) + (z10 * (1 - tx) + z11 * tx) * ty


def process(place: dict, files: dict, out_dir: Path) -> None:
    origin, b = place["origin"], place["bbox"]
    today = date.today().isoformat()

    # ---- coordinate control: lon/lat -> HK1980 Grid
    ctrl = json.loads(Path(files["control"]).read_text())
    A = geo.fit_affine(np.array([[c["lon"], c["lat"]] for c in ctrl]),
                       np.array([[c["E"], c["N"]] for c in ctrl]))
    resid = np.abs(geo.apply_affine(A, [[c["lon"], c["lat"]] for c in ctrl])
                   - np.array([[c["E"], c["N"]] for c in ctrl])).max()

    # ---- terrain grid in local metres
    lo = geo.lonlat_to_local(b["west"], b["south"], origin)
    hi = geo.lonlat_to_local(b["east"], b["north"], origin)
    xs = np.arange(lo[0], hi[0] + 1e-6, TERRAIN_STEP)
    ys = np.arange(lo[1], hi[1] + 1e-6, TERRAIN_STEP)
    X, Y = np.meshgrid(xs, ys)
    ll = geo.local_to_lonlat(X.ravel(), Y.ravel(), origin)
    EN = geo.apply_affine(A, ll)
    print("  reading DTM window ...", flush=True)
    Zd, Es, Ns = _read_dtm_window(files["dtm"], EN[:, 0].min() - 20, EN[:, 0].max() + 20,
                                  EN[:, 1].min() - 20, EN[:, 1].max() + 20)
    Zg = _bilinear(Zd, Es, Ns, EN[:, 0], EN[:, 1]).reshape(X.shape)

    def ground_at(px, py):
        e = geo.apply_affine(A, geo.local_to_lonlat(px, py, origin))
        return _bilinear(Zd, Es, Ns, e[:, 0], e[:, 1])

    # ---- coastline
    osm = json.loads(Path(files["coast"]).read_bytes())
    coast = []
    for el in osm.get("elements", []):
        g = el.get("geometry") or []
        if len(g) < 2:
            continue
        pts = geo.lonlat_to_local([p["lon"] for p in g], [p["lat"] for p in g], origin)
        # keep the Hong Kong Island shore inside the bbox (+60 m); drop Kowloon's
        inside = (np.abs(pts[:, 0]) <= hi[0] + 60) & (pts[:, 1] >= lo[1] - 60) & (pts[:, 1] <= hi[1] + 60)
        if inside.sum() >= 2:
            coast.append(geo.simplify(pts[inside], 2.0))
    terrain = {
        "place": place["name"],
        "source": {
            "elevation": "Lands Department, HKSAR - Digital Terrain Model (5 m grid), "
                         "DATA.GOV.HK, " + DTM_URL,
            "coastline": "OpenStreetMap contributors, natural=coastline via Overpass API (ODbL)",
            "georeference": "Geodetic Survey of Hong Kong coordinate conversion API, "
                            f"affine fit residual {resid:.3f} m",
            "retrieved": today,
        },
        "units": "local metres (shared/place.json); z in mPD",
        "step": TERRAIN_STEP, "x0": round(float(xs[0]), 2), "y0": round(float(ys[0]), 2),
        "nx": len(xs), "ny": len(ys),
        "z_dm": [int(round(v * 10)) for v in Zg.ravel()],
        "z_note": "row-major, rows run south -> north, decimetres above Principal Datum; "
                  "0 = sea in the DTM",
        "coastline": [[[round(float(x), 1), round(float(y), 1)] for x, y in c] for c in coast],
    }

    # ---- buildings
    years = _op_years(files)
    gj = json.loads(Path(files["buildings"]).read_bytes())
    rows = []
    stats = {"landsd": 0, "storeys_x3.2": 0, "assumed_1_storey": 0, "op_year": 0}
    for f in gj["features"]:
        p = f["properties"]
        ring = np.array(f["geometry"]["coordinates"][0][0], float)
        loc = geo.lonlat_to_local(ring[:, 0], ring[:, 1], origin)
        cx, cy, L, W, ang = geo.oriented_box(loc)
        area = geo.polygon_area(loc)
        base, top, st = p.get("BaseHeight"), p.get("TopHeight"), p.get("Storeys")
        gnd = float(ground_at(np.array([cx]), np.array([cy]))[0])
        if base is None:
            base = gnd
        if top is not None and top > base:
            h, src = top - base, "landsd"
        elif st:
            h, src = st * FLOOR_M, "storeys_x3.2"
        else:
            h, src = FLOOR_M, "assumed_1_storey"
        stats[src] += 1
        oy = years.get(p["BuildingCSUID"])
        stats["op_year"] += oy is not None
        rows.append([p["BuildingCSUID"], p.get("BuildingNameEN") or "",
                     p.get("BuildingBlockType") or "",
                     round(cx, 1), round(cy, 1), round(L, 1), round(W, 1),
                     round(math.degrees(ang), 1), round(area, 0),
                     round(base, 1), round(base + h, 1), round(h, 1), src, st, oy])
    rows.sort(key=lambda r: r[0])
    cxy = np.array([[r[3], r[4]] for r in rows])
    dco = geo.dist_to_polylines(cxy, coast)
    for r, d in zip(rows, dco):
        r.append(round(float(d), 1))
    buildings = {
        "place": place["name"],
        "source": {
            "buildings": "Lands Department, HKSAR - Building (iB1000 / CSDI portal WFS "
                         "landsd_rcd_1637211194312_35158), DATA.GOV.HK terms",
            "occupation_permits": "same dataset: BuildingRelateOPStructure -> OPStructure -> OP",
            "retrieved": today,
        },
        "units": "local metres (shared/place.json); heights in m, base/top in mPD",
        "height_sources": {
            "landsd": "TopHeight - BaseHeight, both surveyed by LandsD",
            "storeys_x3.2": f"ESTIMATED: Storeys x {FLOOR_M} m (no TopHeight)",
            "assumed_1_storey": f"ASSUMED: no height or storeys published; drawn as one "
                                f"{FLOOR_M} m storey (open-sided / temporary structures)",
        },
        "counts": {"buildings": len(rows), **stats},
        "fields": ["id", "name", "type", "cx", "cy", "length", "width", "angle_deg",
                   "area_m2", "base_mpd", "top_mpd", "height_m", "height_src", "storeys",
                   "op_year", "dist_coast_m"],
        "rows": rows,
    }
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "hk-terrain.json").write_text(json.dumps(terrain, separators=(",", ":")),
                                             encoding="utf-8")
    (out_dir / "hk-buildings.json").write_text(
        json.dumps(buildings, ensure_ascii=False, separators=(",", ":")).replace("],[", "],\n["),
        encoding="utf-8")
    print(f"  terrain {len(ys)}x{len(xs)} @ {TERRAIN_STEP:.0f} m, z {Zg.min():.0f}..{Zg.max():.0f} mPD, "
          f"{len(coast)} coastline ways (affine residual {resid:.3f} m)")
    print(f"  buildings {len(rows)}: {stats}")


def run(project_dir: Path, refresh=False, offline=False):
    place_path = project_dir.parents[1] / "shared" / "place.json"
    place = json.loads(place_path.read_text(encoding="utf-8"))
    raw = project_dir / "data" / "raw"
    files = download(place, raw, refresh, offline)
    process(place, files, project_dir / "data")
