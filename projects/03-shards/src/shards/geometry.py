"""Shard geometry: slabs (extruded, skewed boxes), planar fragments, the ridge massif.

All functions are vectorised over N elements with numpy, so one call builds thousands.

Slab local space: the slab stands on its base at y = 0, centred on x and z.

        3-------2          top face   (3, 2, 6, 7)
       /|      /|          front face (0, 1, 2, 3)  normal -z
      7-------6 |          the top edge can be narrower (taper) and slid sideways
      | 0-----|-1          (shear) which turns a box into a leaning blade/spike.
      |/      |/
      4-------5
"""
from __future__ import annotations

import numpy as np

from .camera import smoothstep

# Quad faces of a slab (indices into the 8 vertices). Order: front, back, left, right, top, bottom.
SLAB_FACES = np.array([
    [0, 1, 2, 3],
    [5, 4, 7, 6],
    [4, 0, 3, 7],
    [1, 5, 6, 2],
    [3, 2, 6, 7],
    [4, 5, 1, 0],
])
SIDE_FACES = (0, 1, 2, 3)

_XS = np.array([-1, 1, 1, -1, -1, 1, 1, -1], float)
_YS = np.array([0, 0, 1, 1, 0, 0, 1, 1], float)
_ZS = np.array([-1, -1, -1, -1, 1, 1, 1, 1], float)


def normalize(v, axis=-1, eps=1e-12):
    v = np.asarray(v, float)
    return v / np.maximum(np.linalg.norm(v, axis=axis, keepdims=True), eps)


# --------------------------------------------------------------------------- slabs
def slab_local(w, d, h, shear=None, taper=None) -> np.ndarray:
    """Local vertices (N, 8, 3) of N slabs of width w, thickness d, height h.

    taper: top-width / bottom-width (1 = box, ~0 = spike/triangle silhouette).
    shear: sideways slide of the top edge per unit height (a parallelogram lean)."""
    w, d, h = (np.atleast_1d(np.asarray(a, float)) for a in (w, d, h))
    n = len(w)
    shear = np.zeros(n) if shear is None else np.atleast_1d(np.asarray(shear, float))
    taper = np.ones(n) if taper is None else np.atleast_1d(np.asarray(taper, float))
    top = _YS[None, :]
    widthscale = 1.0 + (taper[:, None] - 1.0) * top
    v = np.empty((n, 8, 3))
    v[..., 0] = _XS[None, :] * (w[:, None] / 2) * widthscale + top * (shear * h)[:, None]
    v[..., 1] = _YS[None, :] * h[:, None]
    v[..., 2] = _ZS[None, :] * (d[:, None] / 2)
    return v


def lean_basis(lean_dir, tilt, yaw) -> np.ndarray:
    """Orientation matrices (N, 3, 3), columns = local x, y, z in world space.

    The slab's up axis is tipped by ``tilt`` radians toward the horizontal ``lean_dir``
    (this is the radial splay away from the explosion origin); ``yaw`` turns its face."""
    lean_dir = normalize(np.asarray(lean_dir, float))
    tilt = np.asarray(tilt, float)
    yaw = np.asarray(yaw, float)
    Y = np.array([0.0, 1.0, 0.0])
    up = np.cos(tilt)[:, None] * Y + np.sin(tilt)[:, None] * lean_dir
    f0 = np.stack([np.sin(yaw), np.zeros_like(yaw), np.cos(yaw)], axis=-1)
    right = normalize(np.cross(up, f0))
    fwd = np.cross(right, up)
    return np.stack([right, up, fwd], axis=-1)


def axis_basis(axis, ref, spin) -> np.ndarray:
    """Orientation (N, 3, 3) whose local x is ``axis``; the plane rolls by ``spin`` around it.
    ``ref`` is any vector not parallel to axis, used to pick the initial roll."""
    ax = normalize(axis)
    n0 = normalize(np.cross(ax, ref))
    b0 = np.cross(n0, ax)
    c, s = np.cos(spin)[:, None], np.sin(spin)[:, None]
    ly = c * b0 + s * n0      # in-plane y
    lz = -s * b0 + c * n0     # plane normal
    return np.stack([ax, ly, lz], axis=-1)


def transform(local, basis, anchor, scale=1.0) -> np.ndarray:
    """World vertices = anchor + basis @ (local * scale), all batched."""
    scale = np.asarray(scale, float)
    if scale.ndim == 1:
        scale = scale[:, None, None]
    return anchor[:, None, :] + np.einsum("nij,nkj->nki", basis, local * scale)


def quad_normals(V, faces=SLAB_FACES) -> tuple[np.ndarray, np.ndarray]:
    """Outward unit normals and centres for quad faces of convex solids.

    Uses the cross product of the two diagonals, which stays valid when an edge collapses
    (a fully tapered top), then flips any normal that points toward the solid's centre."""
    Q = V[:, faces]                                   # (N, F, 4, 3)
    n = np.cross(Q[:, :, 2] - Q[:, :, 0], Q[:, :, 3] - Q[:, :, 1])
    centres = Q.mean(axis=2)
    body = V.mean(axis=1)[:, None, :]
    flip = np.sum(n * (centres - body), axis=-1) < 0
    n[flip] *= -1
    return normalize(n), centres


# --------------------------------------------------------------------------- fragments
def fragment_local(rng: np.random.Generator, n: int, length, width, tri_frac=0.3) -> np.ndarray:
    """Flat, elongated, skewed quads (some collapsed into triangles) in the local x-y plane.
    Returns (N, 4, 3). The long axis is local x."""
    L = rng.uniform(*length, n)
    W = L / rng.uniform(*width, n)            # width given as an aspect-ratio range
    sk = rng.uniform(-0.45, 0.45, (n, 2)) * L[:, None]
    v = np.zeros((n, 4, 3))
    v[:, 0, :2] = np.stack([-L / 2, -W / 2], -1)
    v[:, 1, :2] = np.stack([L / 2 + sk[:, 0] * 0.3, -W / 2], -1)
    v[:, 2, :2] = np.stack([L / 2 + sk[:, 1], W / 2], -1)
    v[:, 3, :2] = np.stack([-L / 2 + sk[:, 0], W / 2], -1)
    tri = rng.random(n) < tri_frac
    v[tri, 3] = v[tri, 2]                     # collapse an edge -> triangle (still 4 verts)
    return v


def plane_normals(V) -> np.ndarray:
    """Unit normal of planar quads (N, 4, 3) via the diagonals."""
    return normalize(np.cross(V[:, 2] - V[:, 0], V[:, 3] - V[:, 1]))


# --------------------------------------------------------------------------- clipping
def clip_near(poly_c: np.ndarray, near: float) -> np.ndarray:
    """Sutherland-Hodgman clip of one camera-space polygon (k, 3) against z = near.
    Returns the kept polygon (m, 3); m may be 0."""
    out = []
    k = len(poly_c)
    for i in range(k):
        a, b = poly_c[i], poly_c[(i + 1) % k]
        ina, inb = a[2] >= near, b[2] >= near
        if ina:
            out.append(a)
        if ina != inb:
            t = (near - a[2]) / (b[2] - a[2])
            out.append(a + t * (b - a))
    return np.array(out).reshape(-1, 3)


def polygon_area(pts: np.ndarray) -> np.ndarray:
    """Unsigned shoelace area of 2-D polygons (..., k, 2)."""
    x, y = pts[..., 0], pts[..., 1]
    return 0.5 * np.abs(np.sum(x * np.roll(y, -1, -1) - np.roll(x, -1, -1) * y, axis=-1))


# --------------------------------------------------------------------------- the ridge
class Ridge:
    """A curved mountain ridge described by three curves in x (all from data/city.json):

        foot(x)  -- z where the slope leaves the ground plane
        crest(x) -- z of the ridge line
        peak(x)  -- height of the ridge line

    A point's *slope coordinate* s = (z - foot)/(crest - foot) is 0 at the foot, 1 on the
    crest, negative out on the plain. The city is scattered by a density in (x, s)."""

    def __init__(self, cfg: dict):
        self.c = cfg

    def foot(self, x):
        a = self.c["foot"]
        return a[0] + a[1] * x + a[2] * x * x

    def crest(self, x):
        a = self.c["crest"]
        return a[0] + a[1] * x + a[2] * x * x

    def peak(self, x):
        a = self.c["peak"]
        return a[0] + a[1] * x + a[2] * np.sin(x / a[3]) + a[4] * np.sin(x / a[5] + 1.3)

    def s(self, x, z):
        f = self.foot(x)
        return (z - f) / (self.crest(x) - f)

    def height(self, x, z):
        s = self.s(x, z)
        H = self.peak(x)
        rise = np.clip(s, 0, 1) ** 1.25
        # behind the crest the massif rolls on into further, hazier ranges
        back = 0.78 + 0.22 * np.cos((s - 1.0) * 2.2) + 0.12 * np.sin(x / 90.0 + s * 1.7)
        return H * np.where(s <= 1.0, rise, back)


def build_mountain(ridge: Ridge, cfg: dict, rng: np.random.Generator) -> dict:
    """Faceted massif: a jittered height grid, each cell split into two triangles along a
    random diagonal. Big flat triangles shaded by their normal give the crystalline look."""
    xs = np.linspace(cfg["x"][0], cfg["x"][1], cfg["nx"])
    # cells grow with distance (u**p spacing): fine facets up close, coarse far away
    u = np.linspace(0.0, 1.0, cfg["nz"])
    zs = cfg["z"][0] + (cfg["z"][1] - cfg["z"][0]) * u ** cfg.get("z_power", 1.0)
    X, Z = np.meshgrid(xs, zs)                         # (nz, nx)
    dx = xs[1] - xs[0]
    dz = np.gradient(zs)[:, None]
    Xj = X + rng.uniform(-0.35, 0.35, X.shape) * dx
    Zj = Z + rng.uniform(-0.35, 0.35, Z.shape) * dz
    Hs = ridge.height(Xj, Zj)
    rough = 1.0 + rng.normal(0, cfg.get("jitter", 0.1), X.shape)
    Y = np.where(Hs > 0.5, Hs * rough, 0.0)
    verts = np.stack([Xj, Y, Zj], -1).reshape(-1, 3)
    nz, nx = X.shape
    tris = []
    flip = rng.random((nz - 1, nx - 1)) < 0.5
    for j in range(nz - 1):
        for i in range(nx - 1):
            a = j * nx + i
            b, c, d = a + 1, a + nx, a + nx + 1
            if flip[j, i]:
                tris += [(a, b, d), (a, d, c)]
            else:
                tris += [(a, b, c), (b, d, c)]
    tris = np.array(tris)
    T = verts[tris]                                     # (T, 3, 3)
    keep = T[:, :, 1].max(axis=1) > 0.3                 # drop cells lying flat on the plain
    tris, T = tris[keep], T[keep]
    n = normalize(np.cross(T[:, 1] - T[:, 0], T[:, 2] - T[:, 0]))
    n[n[:, 1] < 0] *= -1                                # heightfield: normals point up
    return {"verts": verts, "tris": tris, "normals": n, "tone": rng.random(len(tris))}
