"""Scene construction and frame rendering (numpy for maths, Pillow ImageDraw for pixels).

Per frame:
  1. evaluate the camera track and every element's explosion progress at time t
  2. build world vertices for all slabs/fragments in one vectorised pass
  3. world -> camera -> pixels (perspective divide), back-face cull, Lambert shade, haze
  4. draw the depth planes far -> near; inside a plane, sort elements far -> near
  5. supersampled canvas (2x) -> box-filter reduce -> grain/paper pass -> uint8
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from PIL import Image, ImageChops, ImageDraw

from . import geometry as G
from .camera import CameraTrack, ease_out_quart
from .layers import LAYERS
from .rng import frame_rng, make_rng

WHITE = np.array([255.0, 255.0, 255.0])


def hex_rgb(h: str) -> np.ndarray:
    h = h.lstrip("#")
    return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)


def mix(a, b, t):
    t = np.asarray(t, float)
    return a + (b - a) * (t[..., None] if t.ndim else t)


def load_config(path: str | Path) -> dict:
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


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
        self.origin = np.array(cfg["explosion"]["origin"], float)
        self.ridge = G.Ridge(cfg["ridge"])
        self.mountain = G.build_mountain(self.ridge, cfg["mountain"],
                                         make_rng(self.seed, "mountain"))
        self._mountain_colours()
        self._build_slabs()
        self._build_fragments()
        self._build_lines()
        self._mottle = {}

    # ------------------------------------------------------------------ helpers
    def _pick_colours(self, rng, n, weights):
        names = list(weights)
        p = np.array([weights[k] for k in names], float)
        idx = rng.choice(len(names), n, p=p / p.sum())
        cols = np.stack([self.pal[names[i]] for i in idx]) if n else np.zeros((0, 3))
        # small per-element tint so no two shards are exactly the same paint
        cols = cols * rng.uniform(0.94, 1.04, (n, 1)) + rng.normal(0, 4, (n, 3))
        accent = np.isin(np.array(names)[idx], ["salmon", "signal_red"]) if n else np.zeros(0, bool)
        return cols.clip(0, 255), accent

    def _haze(self, cols, dist):
        hz = self.cfg["haze"]
        k = hz["max"] * (1.0 - np.exp(-np.asarray(dist) / hz["distance"]))
        return mix(cols, hex_rgb(hz["color"]), k)

    def _sample_city(self, rng, n, zband):
        c = self.cfg["city"]
        prof = np.array(c["s_profile"], float)
        xs, zs = [], []
        got = 0
        while got < n:
            m = 40000
            x = rng.uniform(*c["x_range"], m)
            z = rng.uniform(*zband, m)
            s = self.ridge.s(x, z)
            dx = np.exp(-0.5 * ((x - c["x_center"]) / c["x_sigma"]) ** 2)
            dens = np.interp(s, prof[:, 0], prof[:, 1], left=0, right=0) * (
                c["x_floor"] + (1 - c["x_floor"]) * dx)
            # out on the plain the city only survives in a "spill": a tongue of shards
            # that slides diagonally toward the viewer instead of an even carpet
            sp = c["spill"]
            tongue = np.exp(-0.5 * ((x - (sp["x0"] + sp["dx_per_s"] * -s)) / sp["width"]) ** 2)
            dens = np.where(s < 0, dens * (sp["floor"] + (1 - sp["floor"]) * tongue), dens)
            k = rng.random(m) < dens
            xs.append(x[k]); zs.append(z[k]); got += int(k.sum())
        return np.concatenate(xs)[:n], np.concatenate(zs)[:n]

    def _delays(self, rng, pos):
        ex = self.cfg["explosion"]
        d = np.linalg.norm(pos - self.origin, axis=1)
        return ex["shock_spread"] * d / 400.0 + rng.uniform(0, 0.25, len(d)), d

    # ------------------------------------------------------------------ builders
    def _mountain_colours(self):
        m = self.mountain
        lam = np.clip(-(m["normals"] @ self.light), 0, 1)
        slate, ice, paper = self.pal["slate"], self.pal["ice"], self.pal["paper"]
        lilac = hex_rgb(self.cfg["sky"]["zenith"])
        shadow = mix(ice, slate, 0.8)
        c = np.where((lam < 0.45)[:, None], mix(shadow, ice, lam / 0.45),
                     mix(ice, paper, (lam - 0.45) / 0.55))
        c = mix(c, lilac, 0.25 * (m["tone"] > 0.8))
        c = c * (0.96 + 0.08 * m["tone"])[:, None]
        m["colour"] = c.clip(0, 255)
        m["outline"] = m["tone"] < 0.22

    def _build_slabs(self):
        cfg, c = self.cfg, self.cfg["city"]
        parts = []
        for li, name in ((1, "L1_far"), (2, "L2_mid"), (3, "L3_near")):
            spec = cfg["layers"][name]
            n = int(spec.get("slabs", 0))
            if n == 0:
                continue
            rng = make_rng(self.seed, "slabs", name)
            x, z = self._sample_city(rng, n, spec["z"])
            y = np.maximum(self.ridge.height(x, z), 0.0) - 0.6
            kind = rng.random(n)
            is_slab = kind < c["slab_fraction"]
            is_spike = (~is_slab) & (kind < c["slab_fraction"] + c["spike_fraction"])
            w = np.where(is_slab, rng.uniform(8, 22, n), rng.uniform(1.2, 5.0, n))
            d = np.where(is_slab, rng.uniform(2.5, 7, n), rng.uniform(0.4, 2.4, n))
            h = np.where(is_slab, rng.uniform(2.5, 8, n),
                         np.clip(np.exp(rng.normal(math.log(13), 0.5, n)), 5, 55))
            # plain (s<0) towers a bit taller: the city "spills" in thin blades
            s = self.ridge.s(x, z)
            h = h * np.where(s < 0, 1.25, 1.0)
            taper = np.where(is_spike, rng.uniform(0.0, 0.18, n), rng.uniform(0.75, 1.0, n))
            shear = np.where(is_spike, rng.uniform(-0.3, 0.3, n), rng.normal(0, 0.05, n))
            local = G.slab_local(w, d, h, shear, taper)

            anchor = np.stack([x, y, z], -1)
            radial = anchor - self.origin
            radial[:, 1] = 0
            lean = G.normalize(radial)
            delay, dist = self._delays(rng, anchor)
            splay = math.radians(c["splay_deg"])
            tilt = splay * np.clip(dist / 260, 0.1, 1.0) * rng.uniform(0.5, 1.25, n) \
                + rng.normal(0, math.radians(3), n)
            yaw = np.arctan2(lean[:, 0], lean[:, 2]) + rng.normal(0, 0.2, n)
            cols, accent = self._pick_colours(rng, n, cfg["palette_weights"]["slabs"])
            parts.append(dict(
                layer=np.full(n, li), local=local, anchor=anchor, lean=lean, tilt=tilt,
                yaw=yaw, yaw0=yaw + rng.normal(0, 1.6, n), delay=delay, col=cols,
                accent=accent, windows=rng.random(n) < c["window_fraction"],
                outline=rng.random(n) < c["outline_fraction"],
                reflect=(y < 1.0), wseed=rng.integers(2, 7, n)))
        self.slabs = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}

    def _build_fragments(self):
        cfg = self.cfg
        parts = []
        sizes = {1: (5, 18), 2: (3, 14), 3: (2.5, 12), 4: (10, 26)}
        for li, name in ((1, "L1_far"), (2, "L2_mid"), (3, "L3_near"), (4, "L4_fg")):
            spec = cfg["layers"][name]
            n = int(spec.get("fragments", 0))
            if n == 0:
                continue
            rng = make_rng(self.seed, "fragments", name)
            z = rng.uniform(*spec["z"], n)
            if li == 4:
                x = rng.uniform(-120, 70, n)
                y = rng.uniform(4, 70, n)
            else:
                # fan into the sky up and to the left of the burst, thinning with height
                x = rng.uniform(-380, 240, n)
                x = np.where(rng.random(n) < 0.55, x, rng.normal(-90, 90, n))
                ground = np.maximum(self.ridge.height(x, z), 0.0)
                y = ground + 6 + 135 * rng.random(n) ** 1.6
            anchor = np.stack([x, y, z], -1)
            radial = G.normalize(anchor - self.origin)
            axis = G.normalize(radial + rng.normal(0, 0.35, (n, 3)))
            local = G.fragment_local(rng, n, sizes[li], (2.0, 7.0))
            delay, dist = self._delays(rng, anchor)
            cols, accent = self._pick_colours(rng, n, cfg["palette_weights"]["fragments"])
            drift = cfg["explosion"]["fragment_drift"] * rng.uniform(0.4, 1.3, n)
            if li == 4:
                drift *= 0.35
            parts.append(dict(
                layer=np.full(n, li), local=local, anchor=anchor, axis=axis,
                ref=G.normalize(rng.normal(0, 1, (n, 3))), spin0=rng.uniform(0, 2 * np.pi, n),
                spin_rate=rng.normal(0, 0.22, n), vel=radial * drift[:, None], delay=delay,
                col=cols, accent=accent, outline=rng.random(n) < 0.12))
        self.frags = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}

    def _build_lines(self):
        cfg = self.cfg
        parts = []
        ink, red, slate = self.pal["ink"], self.pal["signal_red"], self.pal["slate"]
        for li, name in ((2, "L2_mid"), (3, "L3_near"), (4, "L4_fg")):
            spec = cfg["layers"][name]
            n = int(spec.get("lines", 0))
            if n == 0:
                continue
            rng = make_rng(self.seed, "lines", name)
            z = rng.uniform(*spec["z"], n)
            x = rng.uniform(-260, 160, n)
            on_ground = (rng.random(n) < 0.35) & (li == 3)
            y = np.where(on_ground, 0.08, np.maximum(self.ridge.height(x, z), 0) + rng.uniform(8, 110, n))
            if li == 4:
                x = rng.uniform(-100, 50, n)
                y = rng.uniform(5, 60, n)
            a = np.stack([x, y, z], -1)
            dirv = G.normalize(a - self.origin + rng.normal(0, 25, (n, 3)))
            dirv[on_ground, 1] = 0
            dirv = G.normalize(dirv)
            length = rng.uniform(20, 90, n) * (0.5 if li == 4 else 1.0)
            pick = rng.random(n)
            col = np.where((pick < 0.5)[:, None], ink, np.where((pick < 0.8)[:, None], red, slate))
            delay, _ = self._delays(rng, a)
            parts.append(dict(layer=np.full(n, li), a=a, b=a + dirv * length[:, None],
                              col=col, alpha=rng.uniform(110, 220, n),
                              width=rng.integers(1, 3, n), delay=delay,
                              vel=dirv * cfg["explosion"]["fragment_drift"] * 0.5))
        self.lines = {k: np.concatenate([p[k] for p in parts]) for k in parts[0]}

    # ------------------------------------------------------------------ animation
    def progress(self, t, delay):
        """Linear flight time p in [0,1] for each element (staggered by its delay)."""
        ex = self.cfg["explosion"]
        return np.clip((t - ex["start"] - delay) / ex["duration"], 0.0, 1.0)

    def _fly(self, final, p, dist_scale=1.0):
        """Position on the burst path: compressed cluster at the origin -> final spot,
        with a little ballistic arc lift mid-flight. Position follows ease_out_quart(p) --
        a violent start that settles softly -- while the lift follows sin(pi * p), so it is
        back to zero exactly when the element lands."""
        ex = self.cfg["explosion"]
        e = ease_out_quart(p)
        c0 = ex["compress"]
        k = c0 + (1 - c0) * e
        dist = np.linalg.norm(final - self.origin, axis=1)
        pos = self.origin + (final - self.origin) * k[:, None]
        pos[:, 1] += ex["arc_height"] * dist * np.sin(np.pi * p) * dist_scale
        return pos

    def slab_world(self, t):
        S = self.slabs
        p = self.progress(t, S["delay"])
        e = ease_out_quart(p)
        anchor = self._fly(S["anchor"], p)
        scale = self.cfg["explosion"]["start_scale"] + (1 - self.cfg["explosion"]["start_scale"]) * e
        basis = G.lean_basis(S["lean"], S["tilt"] * e, S["yaw0"] + (S["yaw"] - S["yaw0"]) * e)
        return G.transform(S["local"], basis, anchor, scale), e

    def frag_world(self, t):
        F = self.frags
        p = self.progress(t, F["delay"])
        e = ease_out_quart(p)
        ex = self.cfg["explosion"]
        since = np.maximum(t - ex["start"] - F["delay"], 0.0)
        anchor = self._fly(F["anchor"], p, 0.6) + F["vel"] * since[:, None]
        scale = ex["start_scale"] + (1 - ex["start_scale"]) * e
        basis = G.axis_basis(F["axis"], F["ref"], F["spin0"] + F["spin_rate"] * since)
        return G.transform(F["local"], basis, anchor, scale), e

    def line_world(self, t):
        Ln = self.lines
        p = self.progress(t, Ln["delay"])
        e = ease_out_quart(p)
        since = np.maximum(t - self.cfg["explosion"]["start"] - Ln["delay"], 0.0)
        a = self._fly(Ln["a"], p, 0.0) + Ln["vel"] * since[:, None]
        # the line "draws itself" outward as it lands
        b = a + (Ln["b"] - Ln["a"]) * e[:, None]
        return a, b, e

    # ------------------------------------------------------------------ backdrop
    def backdrop(self, cam, W, H):
        """Sky and ground computed per pixel from the view ray, so the horizon and the
        gradient follow camera roll/pitch exactly. Returns (sky RGB, ground RGB, ground alpha)."""
        d = cam.ray_dirs(W, H)
        sk = self.cfg["sky"]
        el = d[..., 1]
        t = np.clip(el / 0.42, 0, 1)
        hor, midc, zen = hex_rgb(sk["horizon"]), hex_rgb(sk["mid"]), hex_rgb(sk["zenith"])
        sky = np.where((t < 0.35)[..., None], mix(hor, midc, t / 0.35),
                       mix(midc, zen, (t - 0.35) / 0.65))
        az = np.arctan2(d[..., 0], d[..., 2])
        glow = np.exp(-np.maximum(el, 0) * 7.0) * (0.5 + 0.5 * np.cos(az - math.radians(sk["glow_azimuth_deg"])))
        sky = mix(sky, hex_rgb(sk["glow"]), 0.45 * glow)

        gd = self.cfg["ground"]
        down = np.minimum(el, -1e-4)
        dist = cam.pos[1] / -down
        k = 1.0 - np.exp(-dist / gd["falloff"])
        ground = mix(hex_rgb(gd["near"]), hex_rgb(gd["far"]), k)
        # faint horizontal brush streaks on the plain (world-anchored, so they parallax too)
        gx = cam.pos[0] + d[..., 0] * dist
        gz = cam.pos[2] + d[..., 2] * dist
        streak = np.sin(gz * 0.21 + 0.9 * np.sin(gx * 0.013)) * np.exp(-dist / 260.0)
        ground = ground * (1 + 0.035 * streak)[..., None]
        ga = np.clip(-el * 900.0, 0, 1)           # soft 1-px horizon edge
        return (Image.fromarray(sky.clip(0, 255).astype(np.uint8)),
                Image.fromarray(ground.clip(0, 255).astype(np.uint8)),
                Image.fromarray((ga * 255).astype(np.uint8)))

    # ------------------------------------------------------------------ drawing
    def _draw_mountain(self, P: Painter, cam, CW, CH):
        m = self.mountain
        T = m["verts"][m["tris"]]
        Tc = cam.to_camera(T)
        ok = (Tc[..., 2] > cam.near).all(axis=1)
        pts = cam.project(Tc, CW, CH)
        depth = Tc[..., 2].mean(axis=1)
        dist = np.linalg.norm(T.mean(axis=1) - cam.pos, axis=1)
        cols = self._haze(m["colour"], dist)
        edge = self._haze(mix(self.pal["slate"], self.pal["ice"], 0.2), dist)
        on = ok & (pts[..., 0].max(1) > 0) & (pts[..., 0].min(1) < CW) & \
            (pts[..., 1].max(1) > 0) & (pts[..., 1].min(1) < CH)
        order = np.argsort(-depth)
        lst = pts.tolist()
        for i in order:
            if not on[i]:
                continue
            poly = [tuple(p) for p in lst[i]]
            P.poly(poly, cols[i])
            if m["outline"][i]:
                P.line(poly + [poly[0]], edge[i], 70, 1)

    def _slab_frame(self, t, cam, CW, CH):
        V, e = self.slab_world(t)
        S = self.slabs
        Vc = cam.to_camera(V)
        pts = cam.project(Vc, CW, CH)
        n, centres = G.quad_normals(V)
        vis = np.sum(n * (centres - cam.pos), axis=-1) < 0
        lam = np.clip(-(n @ self.light), 0, 1)
        base = S["col"][:, None, :]
        shadow = mix(base, self.pal["slate"] * 0.72, 0.55)
        lit = mix(base, WHITE, 0.10)
        cols = mix(shadow, lit, 0.12 + 0.88 * lam)
        dist = np.linalg.norm(S["anchor"] - cam.pos, axis=1)
        cols = self._haze(cols, dist[:, None])
        zc = Vc[..., 2]
        return dict(V=V, Vc=Vc, pts=pts, vis=vis, cols=cols, depth=zc.mean(1),
                    behind=(zc < cam.near).all(1), partial=(zc < cam.near).any(1), e=e,
                    landed=V[..., 1].min(1) < 1.5,
                    dist=dist)

    def _frag_frame(self, t, cam, CW, CH):
        V, e = self.frag_world(t)
        F = self.frags
        Vc = cam.to_camera(V)
        pts = cam.project(Vc, CW, CH)
        nrm = G.plane_normals(V)
        lam = np.abs(nrm @ self.light)                   # two-sided card
        base = F["col"]
        cols = mix(mix(base, self.pal["slate"] * 0.8, 0.45), mix(base, WHITE, 0.12),
                   0.2 + 0.8 * lam)
        dist = np.linalg.norm(V.mean(1) - cam.pos, axis=1)
        cols = self._haze(cols, dist)
        zc = Vc[..., 2]
        return dict(V=V, Vc=Vc, pts=pts, cols=cols, depth=zc.mean(1),
                    behind=(zc < cam.near).all(1), partial=(zc < cam.near).any(1), e=e,
                    dist=dist)

    def _draw_reflections(self, P: Painter, sf, idx, cam, CW, CH):
        """Mirror the slabs standing on the plain through y = 0 and paint the mirror image
        as a dark translucent streak in the blue -- the long 'drips' below the city."""
        S = self.slabs
        sel = idx[S["reflect"][idx] & sf["landed"][idx] & ~sf["partial"][idx]]
        if len(sel) == 0:
            return
        V = sf["V"][sel].copy()
        V[..., 1] *= -1
        Vc = cam.to_camera(V)
        if (Vc[..., 2] < cam.near).any():
            keep = (Vc[..., 2] >= cam.near).all(1)
            sel, V, Vc = sel[keep], V[keep], Vc[keep]
        pts = cam.project(Vc, CW, CH)
        n, centres = G.quad_normals(V)
        vis = np.sum(n * (centres - cam.pos), axis=-1) < 0
        dark = mix(hex_rgb(self.cfg["ground"]["near"]) * 0.55, S["col"][sel], 0.12)
        order = np.argsort(-Vc[..., 2].mean(1))
        lst = pts.tolist()
        for j in order:
            for f in range(6):
                if vis[j, f]:
                    P.poly([tuple(lst[j][k]) for k in G.SLAB_FACES[f]], dark[j], 120)

    def _draw_slab(self, P: Painter, sf, i, cam, CW, CH, big):
        S = self.slabs
        if sf["partial"][i]:
            faces = []
            for f in range(6):
                if sf["vis"][i, f]:
                    pc = G.clip_near(sf["Vc"][i, G.SLAB_FACES[f]], cam.near)
                    if len(pc) >= 3:
                        faces.append((f, cam.project(pc, CW, CH)))
        else:
            faces = [(f, sf["pts"][i, G.SLAB_FACES[f]]) for f in range(6) if sf["vis"][i, f]]
        for f, q in faces:
            c = sf["cols"][i, f]
            area = G.polygon_area(q)
            if area > big:
                P.gradient_poly(q, (c * 1.07).clip(0, 255), c * 0.90)
            else:
                P.poly([tuple(p) for p in q.tolist()], c)
            if S["windows"][i] and f in G.SIDE_FACES and area > big * 0.04 and len(q) == 4:
                k = int(S["wseed"][i])
                wcol = self.pal["salmon"] if (S["accent"][i] or k == 6) else c * 0.72
                wcol = self._haze(wcol, sf["dist"][i])
                for s in np.linspace(0.15, 0.85, k):
                    a = q[0] + (q[3] - q[0]) * s
                    b = q[1] + (q[2] - q[1]) * s
                    P.line([tuple(a), tuple(b)], wcol, 150, 1)
            if S["outline"][i]:
                poly = [tuple(p) for p in q.tolist()]
                P.line(poly + [poly[0]], self._haze(self.pal["ink"] * 1.0 + 40, sf["dist"][i]), 90, 1)

    def _draw_frag(self, P: Painter, ff, i, cam, CW, CH, big):
        F = self.frags
        if ff["partial"][i]:
            pc = G.clip_near(ff["Vc"][i], cam.near)
            if len(pc) < 3:
                return
            q = cam.project(pc, CW, CH)
        else:
            q = ff["pts"][i]
        c = ff["cols"][i]
        area = G.polygon_area(q)
        if area < 0.5:
            return
        if area > big:
            P.gradient_poly(q, (c * 1.08).clip(0, 255), c * 0.86)
        else:
            P.poly([tuple(p) for p in q.tolist()], c)
        if F["outline"][i]:
            poly = [tuple(p) for p in q.tolist()]
            P.line(poly + [poly[0]], self.pal["ink"] + 30, 110, 1)

    def _draw_lines(self, P: Painter, lf, idx, cam, CW, CH, ss):
        a, b, e = lf
        Ln = self.lines
        for i in idx:
            if e[i] <= 0.02:
                continue
            seg = cam.to_camera(np.stack([a[i], b[i]]))
            za, zb = seg[0, 2], seg[1, 2]
            if za < cam.near and zb < cam.near:
                continue
            if za < cam.near or zb < cam.near:      # slide the hidden end onto the near plane
                s = (cam.near - za) / (zb - za)
                cut = seg[0] + s * (seg[1] - seg[0])
                seg = np.stack([cut, seg[1]]) if za < cam.near else np.stack([seg[0], cut])
            q = cam.project(seg, CW, CH)
            P.line([tuple(q[0]), tuple(q[1])], Ln["col"][i], Ln["alpha"][i] * min(1, e[i] * 1.5),
                   int(Ln["width"][i]) * max(1, ss // 2))

    # ------------------------------------------------------------------ frame
    def render(self, frame: int, layers=None, scale: float = 1.0, transparent=False,
               grain=True) -> tuple[np.ndarray, np.ndarray | None]:
        cfg = self.cfg
        t = frame / cfg["fps"]
        cam = self.track.at(t)
        W, H = int(round(cfg["width"] * scale)), int(round(cfg["height"] * scale))
        ss = int(cfg["supersample"])
        CW, CH = W * ss, H * ss
        which = set(range(len(LAYERS))) if layers is None else set(layers)
        P = Painter((CW, CH), track_alpha=transparent)
        big = 0.004 * CW * CH
        sky, ground, galpha = self.backdrop(cam, W, H)
        up = lambda im: im.resize((CW, CH), Image.BILINEAR)
        if 0 in which:
            P.paste(up(sky), Image.new("L", (CW, CH), 255))
        if 1 in which:
            P.paste(up(ground), up(galpha))
            self._draw_mountain(P, cam, CW, CH)

        sf = self._slab_frame(t, cam, CW, CH)
        ff = self._frag_frame(t, cam, CW, CH)
        lf = self.line_world(t)
        S, F, Ln = self.slabs, self.frags, self.lines
        for L in (1, 2, 3, 4):
            if L not in which:
                continue
            sidx = np.nonzero((S["layer"] == L) & ~sf["behind"])[0]
            fidx = np.nonzero((F["layer"] == L) & ~ff["behind"])[0]
            self._draw_reflections(P, sf, sidx, cam, CW, CH)
            items = [(sf["depth"][i], 0, i) for i in sidx] + [(ff["depth"][i], 1, i) for i in fidx]
            items.sort(key=lambda it: -it[0])
            for _, kind, i in items:
                box = (sf if kind == 0 else ff)["pts"][i]
                if box[:, 0].max() < 0 or box[:, 0].min() > CW or box[:, 1].max() < 0 \
                        or box[:, 1].min() > CH:
                    continue
                if kind == 0:
                    self._draw_slab(P, sf, i, cam, CW, CH, big)
                else:
                    self._draw_frag(P, ff, i, cam, CW, CH, big)
            self._draw_lines(P, lf, np.nonzero(Ln["layer"] == L)[0], cam, CW, CH, ss)

        rgb, alpha = P.finish(ss)
        if grain:
            rgb = self.post(rgb, frame, W, H, alpha)
        return rgb.clip(0, 255).astype(np.uint8), (None if alpha is None else alpha.astype(np.uint8))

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
            self._mottle[key] = (1.0 + 0.012 * m) * (1.0 - 0.22 * v)
        out = rgb * self._mottle[key][..., None]
        g = frame_rng(self.seed, frame, "grain").normal(0, 1, (H, W)).astype(np.float32)
        out = out + 4.0 * g[..., None]
        return out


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
