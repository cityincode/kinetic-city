"""Scene construction and frame rendering (numpy for maths, Pillow ImageDraw for pixels).

The scene is a data portrait of Central -> The Peak:
  * the ground is the LandsD 5 m DTM (resampled to 30 m, triangulated every 60 m)
  * every shard is one LandsD building: plan = its footprint's oriented box, height =
    TopHeight - BaseHeight, standing on its surveyed BaseHeight
  * the night plane is Victoria Harbour; the cyan hairline on it is the OSM coastline

Per frame:
  1. evaluate the camera track and every building's rise/lift progress at time t
  2. build world vertices for all buildings and roof plates in one vectorised pass
  3. world -> camera -> pixels, back-face cull, Lambert shade, haze
  4. draw the depth planes far -> near; inside a plane, terrain facets, footprints,
     buildings and hairlines are sorted together far -> near (painter's algorithm)
  5. supersampled canvas (2x) -> box-filter reduce -> grain/paper pass -> captions -> uint8
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFont

from . import geo
from . import geometry as G
from .camera import CameraTrack, ease_out_quart, smoothstep
from .layers import LAYERS
from .rng import frame_rng, make_rng

def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def mix(a, b, t):
    t = np.asarray(t, float)
    return a + (b - a) * (t[..., None] if t.ndim else t)


def ease_out_back(x, k=1.25):
    x = np.clip(x, 0.0, 1.0)
    return 1 + (k + 1) * (x - 1) ** 3 + k * (x - 1) ** 2


def resolve_colour(spec, named: dict) -> str:
    """A colour in city.json is a hex string, a house-style name ("storm", "night_hi") or a
    mix ``[a, b, w]`` of two such colours. Returns a hex string."""
    if isinstance(spec, (list, tuple)):
        a, b, w = spec
        c = mix(hex_rgb(resolve_colour(a, named)), hex_rgb(resolve_colour(b, named)), float(w))
        return "#" + "".join(f"{int(round(v)):02X}" for v in np.clip(c, 0, 255))
    if isinstance(spec, str) and spec.startswith("#"):
        return spec
    return named[spec]


def load_config(path: str | Path) -> dict:
    """Read city.json and the series house style (``house_style``, a path relative to this
    file). Every house colour (palette + tints) becomes a palette entry; ``palette`` in
    city.json only adds chapter-specific mixes, and sky / ground / haze colours may name
    house colours instead of repeating hex."""
    with open(path, "r", encoding="utf-8") as fh:
        cfg = json.load(fh)
    base = Path(path).resolve().parent
    for key in ("buildings", "terrain"):
        with open(base / cfg["data"][key], "r", encoding="utf-8") as fh:
            cfg["_" + key] = json.load(fh)
    hs_path = (base / cfg["house_style"]).resolve()
    with open(hs_path, "r", encoding="utf-8") as fh:
        hs = json.load(fh)
    named = {**hs["palette"], **hs["tints"]}
    named.update({k: resolve_colour(v, named) for k, v in cfg.get("palette", {}).items()})
    cfg["palette"] = named
    for sec, keys in (("sky", ("zenith", "mid", "horizon", "glow")), ("ground", ("near", "far")),
                      ("haze", ("color",))):
        for k in keys:
            cfg[sec][k] = resolve_colour(cfg[sec][k], named)
    cfg["_house"] = hs
    # the series typeface: house-style.json gives it relative to the repo root (shared/..)
    cfg["_font_path"] = str(hs_path.parent.parent / hs["type"]["latin_file"])
    return cfg


# =========================================================================== painter
class Painter:
    """Thin wrapper over ImageDraw.

    Always draws onto an RGB canvas with alpha *blending* (ImageDraw "RGBA" mode on an RGB
    image). For layer export the canvas starts black and we also record coverage in two masks:
    opaque fills and translucent strokes. Because the background is black, the RGB canvas is
    already colour premultiplied by coverage, so the final RGBA is simply rgb / alpha."""

    def __init__(self, size, track_alpha=False, background=(0, 0, 0)):
        self.size = size
        self.img = Image.new("RGB", size, background)
        self.draw = ImageDraw.Draw(self.img, "RGBA")
        self.track = track_alpha
        if track_alpha:
            self.a_op = Image.new("L", size, 0)
            self.a_soft = Image.new("L", size, 0)
            self.d_op = ImageDraw.Draw(self.a_op)
            self.d_soft = ImageDraw.Draw(self.a_soft)

    def poly(self, pts, rgb, alpha=255):
        fill = (int(rgb[0]), int(rgb[1]), int(rgb[2]), int(alpha))
        self.draw.polygon(pts, fill=fill)
        if self.track:
            (self.d_op if alpha >= 255 else self.d_soft).polygon(pts, fill=int(alpha))

    def line(self, pts, rgb, alpha=255, width=1):
        self.draw.line(pts, fill=(int(rgb[0]), int(rgb[1]), int(rgb[2]), int(alpha)), width=width)
        if self.track:
            self.d_soft.line(pts, fill=int(alpha), width=width)

    def paste(self, rgb_img: Image.Image, mask: Image.Image):
        self.img.paste(rgb_img, (0, 0), mask)
        if self.track:
            self.a_op = ImageChops.lighter(self.a_op, mask)
            self.d_op = ImageDraw.Draw(self.a_op)

    def gradient_poly(self, pts: np.ndarray, c0, c1):
        """Fill a polygon with a vertical linear gradient c0 (top) -> c1 (bottom).
        Rasterise the polygon into a bbox-sized mask, paste a numpy gradient through it."""
        W, H = self.size
        x0 = max(int(math.floor(pts[:, 0].min())), 0)
        y0 = max(int(math.floor(pts[:, 1].min())), 0)
        x1 = min(int(math.ceil(pts[:, 0].max())) + 1, W)
        y1 = min(int(math.ceil(pts[:, 1].max())) + 1, H)
        if x1 <= x0 or y1 <= y0:
            return
        mask = Image.new("L", (x1 - x0, y1 - y0), 0)
        local = [(float(x - x0), float(y - y0)) for x, y in pts]
        ImageDraw.Draw(mask).polygon(local, fill=255)
        ytop, ybot = pts[:, 1].min(), pts[:, 1].max()
        t = np.clip((np.arange(y0, y1) - ytop) / max(ybot - ytop, 1.0), 0, 1)
        rows = (c0[None, :] + (c1 - c0)[None, :] * t[:, None]).clip(0, 255).astype(np.uint8)
        patch = np.broadcast_to(rows[:, None, :], (y1 - y0, x1 - x0, 3))
        self.img.paste(Image.fromarray(np.ascontiguousarray(patch)), (x0, y0), mask)
        if self.track:
            self.a_op.paste(255, (x0, y0, x1, y1), mask)

    def finish(self, ss: int):
        """Box-filter the supersampled canvas down by ``ss`` (each output pixel is the mean
        of ss*ss samples -> anti-aliased edges). Returns float rgb (H, W, 3), alpha or None."""
        rgb = np.asarray(self.img.reduce(ss), np.float32)
        if not self.track:
            return rgb, None
        a = ImageChops.lighter(self.a_op, self.a_soft).reduce(ss)
        alpha = np.asarray(a, np.float32)
        safe = np.maximum(alpha, 1.0)[..., None] / 255.0
        rgb = np.where(alpha[..., None] > 0, rgb / safe, 0.0).clip(0, 255)
        return rgb, alpha


# =========================================================================== scene
class Scene:
    def __init__(self, cfg: dict):
        self.cfg = cfg
        self.seed = int(cfg["seed"])
        self.pal = {k: hex_rgb(v) for k, v in cfg["palette"].items()}
        self.track = CameraTrack(cfg["camera"])
        self.light = G.normalize(np.array(cfg["light"]["dir"], float))
        self.vex = float(cfg["vertical_exaggeration"])
        self.bands = cfg["layer_bands"]
        self.terrain = G.Terrain(cfg["_terrain"])
        self._build_buildings()
        self._build_terrain()
        self._build_plates()
        self._build_frags()
        self._build_static_lines()
        # own stream, so adding it leaves every other seeded draw (geometry, paint) unchanged
        self._refl_pick = make_rng(self.seed, "reflections").random(self.B["n"])
        self._mottle = {}
        self._fonts = {}

    # ------------------------------------------------------------------ helpers
    def _layer_of(self, z):
        """Depth plane from scene z (metres south of the origin): the waterfront is near,
        Mid-Levels mid, the upper slopes and The Peak far."""
        z = np.asarray(z, float)
        return np.where(z < self.bands["near_max_z"], 3, np.where(z < self.bands["mid_max_z"], 2, 1))

    def _pick_colours(self, rng, n, weights):
        names = list(weights)
        p = np.array([weights[k] for k in names], float)
        idx = rng.choice(len(names), n, p=p / p.sum())
        cols = np.stack([self.pal[names[i]] for i in idx]) if n else np.zeros((0, 3))
        # small per-element tint so no two shards are exactly the same paint
        cols = cols * rng.uniform(0.94, 1.04, (n, 1)) + rng.normal(0, 4, (n, 3))
        return cols.clip(0, 255), np.array(names)[idx]

    def _haze(self, cols, dist):
        hz = self.cfg["haze"]
        k = hz["max"] * (1.0 - np.exp(-np.asarray(dist) / hz["distance"]))
        return mix(cols, hex_rgb(hz["color"]), k)

    # ------------------------------------------------------------------ builders
    def _build_buildings(self):
        cfg, bc = self.cfg, self.cfg["buildings"]
        data = cfg["_buildings"]
        f = {k: i for i, k in enumerate(data["fields"])}
        rows = data["rows"]
        col = lambda k: [r[f[k]] for r in rows]
        n = len(rows)
        cx, cy = np.array(col("cx"), float), np.array(col("cy"), float)
        L = np.maximum(np.array(col("length"), float), 1.5)
        W = np.maximum(np.array(col("width"), float), 1.0)
        ang = np.radians(np.array(col("angle_deg"), float))
        base = np.array(col("base_mpd"), float)
        h = np.maximum(np.array(col("height_m"), float), 1.0)
        src = np.array(col("height_src"))
        year = np.array([y or 0 for y in col("op_year")], int)
        storeys = np.array([s or 0 for s in col("storeys")], int)
        dco = np.array(col("dist_coast_m"), float)
        rng = make_rng(self.seed, "buildings")

        # ---- the "explosion" order (see README): first the structures with NO occupation
        # permit on record, as a wave climbing from the waterfront; then every permitted
        # building in the order of its OP year, 1948 -> 2026.
        tl = cfg["timeline"]
        undated = year == 0
        delay = np.empty(n)
        rank = np.argsort(np.argsort(dco[undated])) / max(undated.sum() - 1, 1)
        delay[undated] = tl["undated"][0] + rank * (tl["undated"][1] - tl["undated"][0])
        y0, y1 = tl["years"]
        delay[~undated] = tl["dated"][0] + (year[~undated] - y0) / (y1 - y0) * (
            tl["dated"][1] - tl["dated"][0])
        delay += rng.uniform(0, tl["jitter"], n)

        # ---- the lean comes from the ground: every building tips down the fall line by a
        # fraction of the real slope under it (flat reclamation stays upright)
        fall, slope = self.terrain.fall(cx, cy)
        lean = np.stack([-fall[:, 0], np.zeros(n), -fall[:, 1]], -1)       # local -> scene
        lean = G.normalize(np.where((slope > 1e-3)[:, None], lean, [[0.0, 0.0, -1.0]]))
        ex = cfg["explosion"]
        tilt = slope * ex["tilt_per_slope"] + rng.normal(0, math.radians(ex["tilt_noise_deg"]), n)
        lift = ex["lift_per_height"] * h + ex["lift_base"]

        # ---- shard style (a drawing convention, like vertical exaggeration -- see README):
        # each real building keeps its footprint position, long side, orientation and permit
        # timing, but is drawn as a blade: thinned across its short side, stretched upward
        # (taller buildings more), tapered and sheared, and splayed in a fan away from the
        # harbour-front origin on top of its real fall line.
        sh = cfg.get("shard_style")
        taper = np.ones(n)
        shear = np.zeros(n)
        if sh:
            hn = (h / h.max()) ** sh["stretch_pow"]
            h = h * (sh["stretch"][0] + (sh["stretch"][1] - sh["stretch"][0]) * hn)
            W = np.maximum(W * rng.uniform(*sh["thin"], n), 0.8)
            L = L * rng.uniform(*sh["long"], n)
            taper = np.where((rng.random(n) < sh["taper_frac"]) & (h > sh["taper_min_h"]), rng.uniform(*sh["taper"], n), 1.0)
            shear = rng.uniform(-sh["shear"], sh["shear"], n)
            a0 = geo.local_to_scene(cx, cy, 0.0, self.vex)
            rad = a0 - np.array([sh["origin"][0], 0.0, sh["origin"][1]])
            rad[:, 1] = 0.0
            lean = G.normalize(lean * sh["fall_weight"] + G.normalize(rad))
            fan = math.radians(sh["splay_deg"]) * rng.uniform(0.35, 1.0, n)
            tilt = tilt * sh["fall_weight"] + fan
            lift = ex["lift_per_height"] * h + ex["lift_base"]

        # ---- paint (house style "Neon and typhoon"): storm greys dealt per building by seeded
        # dice. Two accents are taken from the data instead of the dice: the oldest
        # occupation permits are violet (the extremes), the newest magenta (the one thing to
        # look at, scarce: 64 of 5,588 buildings).
        cols, _ = self._pick_colours(rng, n, cfg["palette_weights"]["slabs"])
        old = (year > 0) & (year < bc["old_before"])
        new = year >= bc["new_from"]
        cols[old] = mix(cols[old], self.pal["violet"], 0.9)
        cols[new] = mix(cols[new], self.pal["magenta"], 0.94)
        accent = np.where(new, 2, np.where(old, 1, 0))
        assumed = src != "landsd"

        anchor = geo.local_to_scene(cx, cy, base, self.vex)
        # footprint corners on the ground (scene), for the plan drawn under each building
        u = np.stack([np.cos(ang), np.sin(ang)], -1)
        v = np.stack([-np.sin(ang), np.cos(ang)], -1)
        corners = np.stack([np.array([cx, cy]).T + (sx * L / 2)[:, None] * u + (sy * W / 2)[:, None] * v
                            for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))], 1)    # (n,4,2)
        gz = self.terrain.z(corners[..., 0].ravel(), corners[..., 1].ravel()).reshape(n, 4)
        gz = np.maximum(gz, np.minimum(base[:, None], gz + 2.0)) + 0.4
        fp = geo.local_to_scene(corners[..., 0], corners[..., 1], gz, self.vex)

        # tallest towers get red plumb lines (roof -> footprint) once lifted
        order = np.argsort(-h)
        plumb = np.zeros(n, bool)
        plumb[order[:bc["plumb_lines"]]] = True
        self.B = dict(
            n=n, anchor=anchor, L=L, W=W, h=h, yaw=math.pi - ang, lean=lean, tilt=tilt,
            taper=taper, shear=shear,
            lift=lift, delay=delay, col=cols, accent=accent, assumed=assumed, year=year, storeys=storeys,
            layer=self._layer_of(anchor[:, 2]), fp=fp, reflect=(base < 12) & (dco < 160),
            outline=assumed | (rng.random(n) < bc["outline_fraction"]), plumb=plumb,
            name=np.array(col("name")), order=order)
        self.n_dated, self.n_undated = int((~undated).sum()), int(undated.sum())

    def _build_terrain(self):
        m = G.build_terrain_mesh(self.terrain, int(self.cfg["terrain"]["decimate"]), self.vex)
        # the faceted massif at night: Lambert night_hi -> storm -> a lit storm, a faint
        # magenta glow cast on some facets, hairline edges on a few -- on the real DTM surface
        rng = make_rng(self.seed, "terrain")
        tone = rng.random(len(m["tris"]))
        lam = np.clip(-(m["normals"] @ self.light), 0, 1)
        dark, mid, lit = self.pal["night_hi"], self.pal["storm_dk"], self.pal["massif_lit"]
        c = np.where((lam < 0.45)[:, None], mix(dark, mid, lam / 0.45),
                     mix(mid, lit, (lam - 0.45) / 0.55))
        c = mix(c, self.pal["glow_lo"], 0.3 * (tone > 0.85))
        c = c * (0.96 + 0.08 * tone)[:, None]
        m["colour"] = c.clip(0, 255)
        m["outline"] = tone < 0.12
        m["layer"] = self._layer_of(self.mesh_centres(m)[:, 2])
        self.mesh = m

    @staticmethod
    def mesh_centres(m):
        return m["verts"][m["tris"]].mean(1)

    def _build_plates(self):
        """Roof plates of the tallest towers peel off after they land and drift out over the
        harbour, toward the lens. The tallest few are in the foreground plane (L4)."""
        pc = self.cfg["plates"]
        B = self.B
        idx = B["order"][:pc["count"]]
        rng = make_rng(self.seed, "plates")
        n = len(idx)
        local = np.zeros((n, 4, 3))
        L, W = B["L"][idx], B["W"][idx]
        for k, (sx, sy) in enumerate(((-1, -1), (1, -1), (1, 1), (-1, 1))):
            local[:, k, 0] = sx * L / 2
            local[:, k, 1] = sy * W / 2
        k = pc["fg_count"]
        local[:k, :, 1] *= pc.get("fg_sliver", 1.0)          # fg plates: thin blades, not slabs
        local[:, :, 1] *= pc.get("sliver", 1.0)
        yaw = B["yaw"][idx]
        axis = np.stack([np.cos(yaw), np.zeros(n), -np.sin(yaw)], -1)
        ref = np.cross([0.0, 1.0, 0.0], axis)
        heading = G.normalize(np.stack([rng.normal(0, 0.35, n), rng.uniform(0.15, 0.45, n),
                                        -np.ones(n)], -1))
        vel = heading * (pc["speed"] * rng.uniform(0.8, 1.2, n))[:, None]
        # the tallest few are thrown at the lens: aim each one at a point a few hundred metres
        # in front of where the camera ends up, so it sweeps past in the foreground plane
        ex, tl = self.cfg["explosion"], self.cfg["duration"]
        end = self.track.at(tl)
        R = end.basis
        land = ex["start"] + B["delay"][idx] + ex["duration"] + pc["after"]
        k = pc["fg_count"]
        ahead = rng.uniform(*pc["fg_ahead"], k)
        side = rng.uniform(*pc["fg_spread"], k)
        lift = rng.uniform(-60, 120, k)
        target = end.pos + R[:, 2] * ahead[:, None] + R[:, 0] * side[:, None] + R[:, 1] * lift[:, None]
        roof = B["anchor"][idx[:k]] + np.array([0, 1, 0]) * (B["h"][idx[:k]] * self.vex
                                                             + B["lift"][idx[:k]] * self.vex)[:, None]
        vel[:k] = (target - roof) / np.maximum(tl - land[:k], 0.5)[:, None]
        self.P = dict(idx=idx, local=local, axis=axis, ref=ref,
                      vel=vel, spin_rate=rng.normal(0, 0.35, n),
                      tumble=rng.uniform(0.2, 0.6, n),
                      layer=np.where(np.arange(n) < pc["fg_count"], 4, 3),
                      col=self._pick_colours(rng, n, self.cfg["palette_weights"]["fragments"])[0])

    def _build_frags(self):
        """Flying fragments, as in the first batch -- but each one splinters off a real
        building: it leaves the facade (at a random storey) when that building lifts off and
        flies out along the building's own fall line and upward. Bigger buildings shed more
        and larger splinters. (A drawing convention, not data: see README.)"""
        fc, B = self.cfg["fragments"], self.B
        rng = make_rng(self.seed, "fragments")
        n = int(fc["count"])
        w = B["h"] ** 1.3
        src = rng.choice(B["n"], n, p=w / w.sum())
        up = np.array([0.0, 1.0, 0.0])
        dirv = G.normalize(B["lean"][src] * rng.uniform(0.3, 1.2, (n, 1))
                           + up * rng.uniform(0.2, 1.1, (n, 1)) + rng.normal(0, 0.45, (n, 3)))
        dist = rng.uniform(*fc["distance"], n) * (0.6 + B["h"][src] / 120.0)
        size = np.clip(np.sqrt(B["L"][src] * B["W"][src]) * rng.uniform(0.35, 1.2, n), *fc["size"])
        local = G.fragment_local(rng, n, (1.0, 1.0), (2.0, 7.0)) * size[:, None, None]
        start = B["anchor"][src] + up * ((B["h"][src] * rng.uniform(0.35, 1.0, n)
                                          + B["lift"][src]) * self.vex)[:, None]
        final = start + dirv * dist[:, None]
        cols, names = self._pick_colours(rng, n, self.cfg["palette_weights"]["fragments"])
        self.Fr = dict(src=src, start=start, final=final, local=local,
                       axis=G.normalize(dirv + rng.normal(0, 0.35, (n, 3))),
                       ref=G.normalize(rng.normal(0, 1, (n, 3))),
                       spin0=rng.uniform(0, 2 * np.pi, n), spin_rate=rng.normal(0, 0.25, n),
                       vel=dirv * (fc["drift"] * rng.uniform(0.4, 1.3, n))[:, None],
                       delay=B["delay"][src] + 0.25 + rng.uniform(0, 0.4, n),
                       col=cols, outline=rng.random(n) < 0.12,
                       layer=self._layer_of(final[:, 2]))
        # long hairlines in the air (paper / cyan data lines / a few magenta), from tall roofs
        k = int(fc["air_lines"])
        tall = B["order"][:200]
        a_src = rng.choice(tall, k)
        a = B["anchor"][a_src] + up * ((B["h"][a_src] + B["lift"][a_src]) * self.vex)[:, None]
        d = G.normalize(B["lean"][a_src] + up * rng.uniform(0.1, 0.9, (k, 1)) + rng.normal(0, 0.5, (k, 3)))
        a = a + d * rng.uniform(10, 80, (k, 1))
        pick = rng.random(k)
        col = np.where((pick < 0.5)[:, None], self.pal["paper"],
                       np.where((pick < 0.8)[:, None], self.pal["cyan"], self.pal["magenta"]))
        self.Air = dict(a=a, d=d, length=rng.uniform(*fc["air_length"], k), col=col,
                        alpha=rng.uniform(110, 210, k), delay=B["delay"][a_src] + 0.4,
                        layer=self._layer_of(a[:, 2]))

    def frag_world(self, t):
        Fr, ex = self.Fr, self.cfg["explosion"]
        p = np.clip((t - ex["start"] - Fr["delay"]) / ex["duration"], 0, 1)
        e = ease_out_quart(p)
        since = np.maximum(t - ex["start"] - Fr["delay"], 0.0)
        pos = Fr["start"] + (Fr["final"] - Fr["start"]) * e[:, None] + Fr["vel"] * since[:, None]
        scale = 0.15 + 0.85 * e
        basis = G.axis_basis(Fr["axis"], Fr["ref"], Fr["spin0"] + Fr["spin_rate"] * since)
        return G.transform(Fr["local"], basis, pos, scale), p

    def _build_static_lines(self):
        """Hairlines that are part of the ground: the OSM coastline on the water and the
        terrain contours (every 50 m) traced by marching squares on the DTM grid."""
        T, lc = self.terrain, self.cfg["lines"]
        segs, cols, alph, widths = [], [], [], []
        for line in self.cfg["_terrain"]["coastline"]:
            p = np.array(line, float)
            if len(p) < 2:
                continue
            s = geo.local_to_scene(p[:, 0], p[:, 1], 0.25, self.vex)
            segs.append(np.stack([s[:-1], s[1:]], 1))
            cols += [self.pal["cyan"]] * (len(p) - 1)
            alph += [lc["coast_alpha"]] * (len(p) - 1)
            widths += [2] * (len(p) - 1)
        for lev in np.arange(lc["contour_every"], T.Z.max(), lc["contour_every"]):
            cs = geo.contour_segments(T.Z, T.xs, T.ys, lev)
            if len(cs) == 0:
                continue
            s = geo.local_to_scene(cs[..., 0], cs[..., 1], lev + 1.0, self.vex)
            segs.append(s)
            major = int(round(lev)) % 100 == 0
            cols += [self.pal["cyan_lo"] if major else self.pal["storm"]] * len(cs)
            alph += [lc["contour_alpha"] * (1.3 if major else 0.8)] * len(cs)
            widths += [1] * len(cs)
        S = np.concatenate(segs)
        self.lines = dict(seg=S, col=np.array(cols), alpha=np.array(alph),
                          width=np.array(widths), layer=self._layer_of(S[:, :, 2].mean(1)))

    # ------------------------------------------------------------------ animation
    def progress(self, t):
        ex = self.cfg["explosion"]
        return np.clip((t - ex["start"] - self.B["delay"]) / ex["duration"], 0.0, 1.0)

    def building_world(self, t):
        """Each building: extrude out of its footprint (with a little overshoot), then lift
        off the ground and tip down the fall line -- an exploded section of the hillside."""
        B = self.B
        p = self.progress(t)
        rise = ease_out_back(p / 0.55)
        off = ease_out_quart(smoothstep(0.3, 1.0, p))
        local = G.slab_local(B["L"], B["W"], np.maximum(B["h"] * self.vex * rise, 0.05),
                             shear=B["shear"] * off, taper=1.0 + (B["taper"] - 1.0) * off)
        basis = G.lean_basis(B["lean"], B["tilt"] * off, B["yaw"])
        anchor = B["anchor"].copy()
        anchor[:, 1] += B["lift"] * self.vex * off
        return G.transform(local, basis, anchor), p, off

    def plate_world(self, t, Vb):
        P, B = self.P, self.B
        ex = self.cfg["explosion"]
        land = ex["start"] + B["delay"][P["idx"]] + ex["duration"] + self.cfg["plates"]["after"]
        since = np.maximum(t - land, 0.0)
        Vi = Vb[P["idx"]]
        roof_c = Vi[:, G.TOP_VERTS].mean(1)
        up = G.normalize(roof_c - Vi[:, G.BASE_VERTS].mean(1))
        start = roof_c + up * 1.5
        pos = start + P["vel"] * since[:, None]
        spin = P["spin_rate"] * since + P["tumble"] * np.minimum(since, 2.0)
        basis = G.axis_basis(P["axis"], P["ref"], spin)
        V = G.transform(P["local"], basis, pos)
        return V, since > 0

    # ------------------------------------------------------------------ backdrop
    def backdrop(self, cam, W, H):
        """Sky and harbour computed per pixel from the view ray, so the horizon and the
        gradient follow camera roll/pitch exactly. Returns (sky RGB, ground RGB, ground alpha)."""
        d = cam.ray_dirs(W, H)
        sk = self.cfg["sky"]
        el = d[..., 1]
        t = np.clip(el / 0.42, 0, 1)
        hor, midc, zen = hex_rgb(sk["horizon"]), hex_rgb(sk["mid"]), hex_rgb(sk["zenith"])
        sky = np.where((t < 0.3)[..., None], mix(hor, midc, t / 0.3),
                       mix(midc, zen, (t - 0.3) / 0.7))
        az = np.arctan2(d[..., 0], d[..., 2])
        glow = np.exp(-np.maximum(el, 0) * 6.0) * (0.5 + 0.5 * np.cos(az - math.radians(sk["glow_azimuth_deg"])))
        sky = mix(sky, hex_rgb(sk["glow"]), 0.4 * glow)

        gd = self.cfg["ground"]
        down = np.minimum(el, -1e-4)
        dist = cam.pos[1] / -down
        k = 1.0 - np.exp(-dist / gd["falloff"])
        ground = mix(hex_rgb(gd["near"]), hex_rgb(gd["far"]), k)
        # faint brush streaks on the water (world-anchored, so they parallax too)
        gx = cam.pos[0] + d[..., 0] * dist
        gz = cam.pos[2] + d[..., 2] * dist
        streak = np.sin(gz * 0.045 + 0.9 * np.sin(gx * 0.004)) * np.exp(-dist / 2500.0)
        # ...lit from the city: a faint cyan shimmer on the crests (additive, reads on night)
        ground = ground * (1 + 0.04 * streak)[..., None] + (
            self.pal["cyan_lo"] * 0.05 * np.clip(streak, 0, 1)[..., None])
        ga = np.clip(-el * 900.0, 0, 1)
        return (Image.fromarray(sky.clip(0, 255).astype(np.uint8)),
                Image.fromarray(ground.clip(0, 255).astype(np.uint8)),
                Image.fromarray((ga * 255).astype(np.uint8)))

    # ------------------------------------------------------------------ per-frame geometry
    def _building_frame(self, t, cam, CW, CH):
        V, p, off = self.building_world(t)
        B = self.B
        Vc = cam.to_camera(V)
        pts = cam.project(Vc, CW, CH)
        n, centres = G.quad_normals(V)
        vis = np.sum(n * (centres - cam.pos), axis=-1) < 0
        lam = np.clip(-(n @ self.light), 0, 1)
        base = B["col"][:, None, :]
        # lit by the city at night: the lit face lifts toward storm_hi, the shadow faces sink
        # toward night_hi. Accent (violet / magenta) buildings keep more of their hue in shadow.
        acc = (B["accent"] > 0)[:, None]                               # (n, 1) -> per face
        shadow = mix(base, self.pal["night_hi"], np.where(acc, 0.45, 0.8))
        lit = mix(base, self.pal["storm_hi"], np.where(acc, 0.1, 0.35))
        cols = mix(shadow, lit, np.clip(lam * 1.25, 0, 1) ** 0.8)
        dist = np.linalg.norm(B["anchor"] - cam.pos, axis=1)
        cols = self._haze(cols, dist[:, None])
        zc = Vc[..., 2]
        # sort key: mean depth of the base -> drawn after the terrain facet it stands on
        key = Vc[:, G.BASE_VERTS, 2].mean(1)
        return dict(V=V, Vc=Vc, pts=pts, vis=vis, cols=cols, key=key, p=p, off=off,
                    behind=(zc < cam.near).all(1), partial=(zc < cam.near).any(1), dist=dist)

    # ------------------------------------------------------------------ drawing
    def _draw_tri(self, P, pts, col, outline_col=None):
        poly = [tuple(q) for q in pts]
        P.poly(poly, col)
        if outline_col is not None:
            P.line(poly + [poly[0]], outline_col, 60, 1)

    def _draw_reflections(self, P: Painter, bf, cam, CW, CH):
        """Mirror the waterfront buildings through the water surface (y = 0) and paint the
        image as a dark translucent streak in the harbour."""
        B = self.B
        sel = np.nonzero(B["reflect"] & (bf["p"] > 0.05) & ~bf["partial"])[0]
        if len(sel) == 0:
            return
        V = bf["V"][sel].copy()
        V[..., 1] *= -1
        Vc = cam.to_camera(V)
        keep = (Vc[..., 2] >= cam.near).all(1)
        sel, V, Vc = sel[keep], V[keep], Vc[keep]
        pts = cam.project(Vc, CW, CH)
        n, centres = G.quad_normals(V)
        vis = np.sum(n * (centres - cam.pos), axis=-1) < 0
        # neon in the water: most reflections cyan, magenta under the newest permits and a
        # seeded few others, violet under the oldest
        tint = np.where(B["accent"][sel] == 2, 0, np.where(B["accent"][sel] == 1, 2,
                        np.where(self._refl_pick[sel] < 0.22, 0, 1)))
        neon = np.stack([self.pal["magenta_lo"], self.pal["cyan_lo"], self.pal["violet"] * 0.6])[tint]
        dark = mix(hex_rgb(self.cfg["ground"]["near"]), neon, 0.55)
        order = np.argsort(-Vc[..., 2].mean(1))
        lst = pts.tolist()
        for j in order:
            for f in range(6):
                if vis[j, f]:
                    P.poly([tuple(lst[j][k]) for k in G.SLAB_FACES[f]], dark[j], 80)

    def _draw_building(self, P: Painter, bf, i, cam, CW, CH, big, ss):
        B = self.B
        if bf["partial"][i]:
            faces = []
            for f in range(6):
                if bf["vis"][i, f]:
                    pc = G.clip_near(bf["Vc"][i, G.SLAB_FACES[f]], cam.near)
                    if len(pc) >= 3:
                        faces.append((f, cam.project(pc, CW, CH)))
        else:
            faces = [(f, bf["pts"][i, G.SLAB_FACES[f]]) for f in range(6) if bf["vis"][i, f]]
        alpha = 130 if B["assumed"][i] else 255
        for f, q in faces:
            c = bf["cols"][i, f]
            area = G.polygon_area(q)
            if area > big and alpha == 255:
                # up-lit from the street: darker at the top of a big face, brighter below
                P.gradient_poly(q, c * 0.88, (c * 1.1).clip(0, 255))
            else:
                P.poly([tuple(p) for p in q.tolist()], c, alpha)
            # real storeys: one hairline per floor when there is room, else every k-th
            st = int(B["storeys"][i])
            if st >= 4 and f in G.SIDE_FACES and len(q) == 4 and area > 60 * ss * ss:
                hpx = 0.5 * (np.hypot(*(q[3] - q[0])) + np.hypot(*(q[2] - q[1])))
                every = max(1, int(math.ceil(3.2 * ss / max(hpx / st, 1e-6))))
                lines = np.arange(every, st, every) / st
                if len(lines) <= 60:
                    lc = self._haze(mix(c, self.pal["paper"], 0.4), bf["dist"][i])
                    for s in lines:
                        a = q[0] + (q[3] - q[0]) * s
                        b = q[1] + (q[2] - q[1]) * s
                        P.line([tuple(a), tuple(b)], lc, 64, 1)
            if B["outline"][i]:
                poly = [tuple(p) for p in q.tolist()]
                P.line(poly + [poly[0]], self._haze(self.pal["paper"], bf["dist"][i]), 120, 1)

    def _draw_segment(self, P, a, b, col, alpha, width, cam, CW, CH):
        seg = cam.to_camera(np.stack([a, b]))
        za, zb = seg[0, 2], seg[1, 2]
        if za < cam.near and zb < cam.near:
            return
        if za < cam.near or zb < cam.near:
            s = (cam.near - za) / (zb - za)
            cut = seg[0] + s * (seg[1] - seg[0])
            seg = np.stack([cut, seg[1]]) if za < cam.near else np.stack([seg[0], cut])
        q = cam.project(seg, CW, CH)
        P.line([tuple(q[0]), tuple(q[1])], col, alpha, width)

    # ------------------------------------------------------------------ frame
    def render(self, frame: int, layers=None, scale: float = 1.0, transparent=False,
               grain=True, captions=None) -> tuple[np.ndarray, np.ndarray | None]:
        cfg = self.cfg
        t = frame / cfg["fps"]
        cam = self.track.at(t)
        W, H = int(round(cfg["width"] * scale)), int(round(cfg["height"] * scale))
        ss = int(cfg["supersample"])
        CW, CH = W * ss, H * ss
        which = set(range(len(LAYERS))) if layers is None else set(layers)
        if captions is None:
            captions = layers is None
        P = Painter((CW, CH), track_alpha=transparent)
        big = 0.0015 * CW * CH
        sky, ground, galpha = self.backdrop(cam, W, H)
        up = lambda im: im.resize((CW, CH), Image.BILINEAR)
        if 0 in which:
            P.paste(up(sky), Image.new("L", (CW, CH), 255))
        if 1 in which:
            P.paste(up(ground), up(galpha))

        bf = self._building_frame(t, cam, CW, CH)
        B, M, Ln = self.B, self.mesh, self.lines

        # terrain facets
        T = M["verts"][M["tris"]]
        Tc = cam.to_camera(T)
        tri_ok = (Tc[..., 2] > cam.near).all(1)
        tri_pts = cam.project(Tc, CW, CH)
        tri_key = Tc[..., 2].max(1)
        tdist = np.linalg.norm(T.mean(1) - cam.pos, axis=1)
        tri_cols = self._haze(M["colour"], tdist)
        tri_edge = self._haze(self.pal["storm_hi"], tdist)
        # footprints (plans on the ground): a storm plan before the building rises, a
        # night_lo "shadow" of the plot once it has lifted off
        F = B["fp"]
        Fc = cam.to_camera(F)
        f_ok = (Fc[..., 2] > cam.near).all(1)
        f_pts = cam.project(Fc, CW, CH)
        f_key = Fc[..., 2].mean(1) + 0.01
        fdist = np.linalg.norm(F.mean(1) - cam.pos, axis=1)
        plan = self.pal["storm_dk"]
        shade = self.pal["night_lo"]
        f_cols = self._haze(mix(plan, shade, np.clip(bf["off"] * 1.4, 0, 1)), fdist)
        # static hairlines
        Sc = cam.to_camera(Ln["seg"])
        s_key = Sc[..., 2].max(1) - 0.5
        hw = max(1, ss // 2)

        plates_V, plates_on = self.plate_world(t, bf["V"])
        PL = self.P
        FV, fp_ = self.frag_world(t)
        Fr = self.Fr
        FVc = cam.to_camera(FV)
        fr_ok = (FVc[..., 2] > cam.near).all(1) & (fp_ > 0)
        fr_pts = cam.project(FVc, CW, CH)
        fr_key = FVc[..., 2].mean(1)
        lam_f = np.abs(G.plane_normals(FV) @ self.light)
        fr_cols = mix(mix(Fr["col"], self.pal["night_hi"], 0.5), mix(Fr["col"], self.pal["storm_hi"], 0.12),
                      0.2 + 0.8 * lam_f)
        fr_cols = self._haze(fr_cols, np.linalg.norm(FV.mean(1) - cam.pos, axis=1))
        Air, exs = self.Air, self.cfg["explosion"]
        air_e = ease_out_quart(np.clip((t - exs["start"] - Air["delay"]) / exs["duration"], 0, 1))

        for L in (1, 2, 3, 4):
            if L not in which:
                continue
            items = []
            if L == 3:
                self._draw_reflections(P, bf, cam, CW, CH)
            ti = np.nonzero((M["layer"] == L) & tri_ok)[0]
            items += [(tri_key[i], 0, i) for i in ti]
            bi = np.nonzero((B["layer"] == L))[0]
            items += [(f_key[i], 1, i) for i in bi if f_ok[i]]
            items += [(bf["key"][i], 2, i) for i in bi
                      if bf["p"][i] > 0 and not bf["behind"][i]]
            si = np.nonzero(Ln["layer"] == L)[0]
            items += [(s_key[i], 3, i) for i in si]
            items += [(fr_key[i], 4, i) for i in np.nonzero((Fr["layer"] == L) & fr_ok)[0]]
            items.sort(key=lambda it: -it[0])
            for _, kind, i in items:
                if kind == 0:
                    q = tri_pts[i]
                    if q[:, 0].max() < 0 or q[:, 0].min() > CW or q[:, 1].max() < 0 or q[:, 1].min() > CH:
                        continue
                    poly = [tuple(v) for v in q.tolist()]
                    P.poly(poly, tri_cols[i])
                    if M["outline"][i]:
                        P.line(poly + [poly[0]], tri_edge[i], 70, 1)
                elif kind == 1:
                    q = f_pts[i]
                    if q[:, 0].max() < 0 or q[:, 0].min() > CW or q[:, 1].max() < 0 or q[:, 1].min() > CH:
                        continue
                    P.poly([tuple(v) for v in q.tolist()], f_cols[i], 235)
                elif kind == 2:
                    q = bf["pts"][i]
                    if q[:, 0].max() < 0 or q[:, 0].min() > CW or q[:, 1].max() < 0 or q[:, 1].min() > CH:
                        continue
                    self._draw_building(P, bf, i, cam, CW, CH, big, ss)
                elif kind == 4:
                    q = fr_pts[i]
                    if q[:, 0].max() < 0 or q[:, 0].min() > CW or q[:, 1].max() < 0 or q[:, 1].min() > CH:
                        continue
                    if G.polygon_area(q) < 0.5:
                        continue
                    poly = [tuple(v) for v in q.tolist()]
                    if G.polygon_area(q) > big:
                        P.gradient_poly(q, (fr_cols[i] * 1.08).clip(0, 255), fr_cols[i] * 0.86)
                    else:
                        P.poly(poly, fr_cols[i])
                    if Fr["outline"][i]:
                        P.line(poly + [poly[0]], self.pal["paper"], 90, 1)
                else:
                    a, b = Ln["seg"][i]
                    self._draw_segment(P, a, b, Ln["col"][i], Ln["alpha"][i],
                                       int(Ln["width"][i]) * hw, cam, CW, CH)
            # plumb lines: roof centre -> its footprint, for the tallest towers
            for i in np.nonzero(B["plumb"] & (B["layer"] == L) & (bf["off"] > 0.02))[0]:
                top = bf["V"][i, G.TOP_VERTS].mean(0)
                foot = B["fp"][i].mean(0)
                self._draw_segment(P, top + [0, 25, 0], foot, self.pal["cyan"],
                                   200 * min(1.0, bf["off"][i] * 2), hw, cam, CW, CH)
            for i in np.nonzero((Air["layer"] == L) & (air_e > 0.02))[0]:
                a = Air["a"][i]
                self._draw_segment(P, a, a + Air["d"][i] * Air["length"][i] * air_e[i], Air["col"][i],
                                   Air["alpha"][i] * min(1, air_e[i] * 1.5), hw, cam, CW, CH)
            # roof plates of this plane, far -> near
            pi = np.nonzero((PL["layer"] == L) & plates_on)[0]
            if len(pi):
                Vc = cam.to_camera(plates_V[pi])
                nrm = G.plane_normals(plates_V[pi])
                lam = np.abs(nrm @ self.light)
                for j in np.argsort(-Vc[..., 2].mean(1)):
                    if (Vc[j, :, 2] < cam.near).any():
                        continue
                    q = cam.project(Vc[j], CW, CH)
                    c = mix(mix(PL["col"][pi[j]], self.pal["night_hi"], 0.6), PL["col"][pi[j]], lam[j])
                    c = self._haze(c, np.linalg.norm(plates_V[pi[j]].mean(0) - cam.pos))
                    poly = [tuple(v) for v in q.tolist()]
                    P.poly(poly, c)
                    P.line(poly + [poly[0]], self.pal["paper"], 110, hw)

        rgb, alpha = P.finish(ss)
        if grain:
            rgb = self.post(rgb, frame, W, H, alpha)
        out = rgb.clip(0, 255).astype(np.uint8)
        if captions:
            out = self.captions(out, t, W, H)
        return out, (None if alpha is None else alpha.astype(np.uint8))

    # ------------------------------------------------------------------ painterly pass
    def post(self, rgb, frame, W, H, alpha=None):
        """Paper mottling (static, low frequency) + film grain (new every frame) + a soft
        vignette. Pure numpy on the final-size image."""
        key = (W, H)
        if key not in self._mottle:
            r = make_rng(self.seed, "mottle")
            small = r.normal(0, 1, (H // 24 + 2, W // 24 + 2)).astype(np.float32)
            m = np.asarray(Image.fromarray(small, "F").resize((W, H), Image.BICUBIC))
            yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
            v = ((xx / W - 0.5) ** 2 + (yy / H - 0.5) ** 2 * 0.8)
            self._mottle[key] = (1.0 + 0.012 * m) * (1.0 - 0.2 * v)
        out = rgb * self._mottle[key][..., None]
        g = frame_rng(self.seed, frame, "grain").normal(0, 1, (H, W)).astype(np.float32)
        out = out + 3.0 * g[..., None]
        return out

    # ------------------------------------------------------------------ captions
    def _font(self, size, weight="Regular"):
        """JetBrains Mono (house typeface, variable font) at a named weight."""
        key = (size, weight)
        if key not in self._fonts:
            f = ImageFont.truetype(self.cfg["_font_path"], size)
            f.set_variation_by_name(weight)
            self._fonts[key] = f
        return self._fonts[key]

    @staticmethod
    def _tracked(d, xy, text, font, fill, tracking):
        """Draw ``text`` letter by letter with extra tracking (em fraction). Returns width."""
        x, y = xy
        extra = tracking * font.size
        for ch in text:
            d.text((x, y), ch, font=font, fill=fill)
            x += d.textlength(ch, font=font) + extra
        return x - xy[0] - extra

    @staticmethod
    def _tracked_len(d, text, font, tracking):
        return sum(d.textlength(ch, font=font) for ch in text) + tracking * font.size * (len(text) - 1)

    def current_year_label(self, t):
        ex, tl = self.cfg["explosion"], self.cfg["timeline"]
        local = t - ex["start"]
        if local < tl["undated"][0]:
            return ""
        if local < tl["dated"][0]:
            return "NO PERMIT ON RECORD"
        y0, y1 = tl["years"]
        k = np.clip((local - tl["dated"][0]) / (tl["dated"][1] - tl["dated"][0]), 0, 1)
        if k >= 1.0:
            return f"OCCUPATION PERMITS  {y0}-{y1}"
        return f"OCCUPATION PERMIT  {int(round(y0 + k * (y1 - y0)))}"

    def captions(self, img: np.ndarray, t: float, W: int, H: int) -> np.ndarray:
        """Small typeset captions: place, live permit year, and the data credit."""
        cap = self.cfg["captions"]
        s = W / 1920.0
        im = Image.fromarray(img)
        d = ImageDraw.Draw(im, "RGBA")
        paper = tuple(int(v) for v in self.pal["paper"])
        label = paper + (235,)
        credit = paper + (178,)                     # house rule: credit in paper at 70 %
        m = int(48 * s)
        fade = float(smoothstep(0.2, 1.0, t))
        a = lambda c: c[:3] + (int(c[3] * fade),)
        lab = self.current_year_label(t)
        if lab:
            f = self._font(max(int(15 * s), 8), "Medium")
            w = self._tracked_len(d, lab, f, 0.08)
            self._tracked(d, (W - m - w, H - m - int(15 * s)), lab, f, a(label), 0.08)
        f = self._font(max(int(12 * s), 6))
        self._tracked(d, (m, H - m - int(13 * s)), cap["credit"], f, a(credit), 0.04)
        return np.asarray(im)


# =========================================================================== worker API
_SCENE: Scene | None = None
_OPTS: dict = {}


def worker_init(cfg_path: str, opts: dict):
    global _SCENE, _OPTS
    _SCENE = Scene(load_config(cfg_path))
    _OPTS = opts


def worker_frame(frame: int) -> bytes:
    rgb, _ = _SCENE.render(frame, scale=_OPTS.get("scale", 1.0))
    return rgb.tobytes()


def worker_layers(frame: int) -> int:
    """Render each depth plane of one frame and write the PNGs. Returns the frame index."""
    out = Path(_OPTS["out"])
    for layer in LAYERS:
        rgb, alpha = _SCENE.render(frame, layers=[layer.index], scale=_OPTS["scale"],
                                   transparent=True, grain=_OPTS.get("grain", False))
        rgba = np.dstack([rgb, alpha])
        Image.fromarray(rgba, "RGBA").save(out / layer.name / f"frame_{frame:05d}.png",
                                          optimize=False, compress_level=6)
    return frame
