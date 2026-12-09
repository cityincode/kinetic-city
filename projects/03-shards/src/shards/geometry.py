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
BASE_VERTS = [0, 1, 4, 5]
TOP_VERTS = [2, 3, 6, 7]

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


# --------------------------------------------------------------------------- real terrain
class Terrain:
    """The LandsD elevation grid (data/hk-terrain.json) as a continuous surface.

    Grid z[j, i] is mPD at local metres (x0 + i*step, y0 + j*step); rows run south -> north.
    ``z(x, y)`` is bilinear; ``fall(x, y)`` is the downhill direction and slope angle from a
    lightly smoothed copy (so single noisy cells do not flip a tower's lean)."""

    def __init__(self, data: dict):
        self.step = float(data["step"])
        self.x0, self.y0 = float(data["x0"]), float(data["y0"])
        self.nx, self.ny = int(data["nx"]), int(data["ny"])
        self.Z = np.array(data["z_dm"], float).reshape(self.ny, self.nx) / 10.0
        self.xs = self.x0 + self.step * np.arange(self.nx)
        self.ys = self.y0 + self.step * np.arange(self.ny)
        Zs = self.Z.copy()
        for _ in range(2):                                  # two 3x3 box passes ~ 90 m blur
            P = np.pad(Zs, 1, mode="edge")
            Zs = sum(P[1 + dy:1 + dy + self.ny, 1 + dx:1 + dx + self.nx]
                     for dy in (-1, 0, 1) for dx in (-1, 0, 1)) / 9.0
        gy, gx = np.gradient(Zs, self.step)
        self.gx, self.gy = gx, gy

    def _bil(self, G, x, y):
        fx = np.clip((np.asarray(x, float) - self.x0) / self.step, 0, self.nx - 1 - 1e-9)
        fy = np.clip((np.asarray(y, float) - self.y0) / self.step, 0, self.ny - 1 - 1e-9)
        i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
        tx, ty = fx - i, fy - j
        return ((G[j, i] * (1 - tx) + G[j, i + 1] * tx) * (1 - ty)
                + (G[j + 1, i] * (1 - tx) + G[j + 1, i + 1] * tx) * ty)

    def z(self, x, y):
        return self._bil(self.Z, x, y)

    def fall(self, x, y):
        """(downhill unit vector in local east/north (N, 2), slope angle in radians (N,))."""
        gx, gy = self._bil(self.gx, x, y), self._bil(self.gy, x, y)
        g = np.hypot(gx, gy)
        d = -np.stack([gx, gy], -1) / np.maximum(g, 1e-9)[:, None]
        return d, np.arctan(g)


def build_terrain_mesh(T: Terrain, decimate: int, vexag: float) -> dict:
    """Triangulate the elevation grid (every ``decimate``-th sample). Each cell is split along
    the diagonal that follows the ground better (the shorter height difference), so ridges
    and gullies stay crisp. Cells lying entirely in the sea (z <= 0.3 m) are dropped: the
    harbour is the deep-blue backdrop plane."""
    xs, ys = T.xs[::decimate], T.ys[::decimate]
    Z = T.Z[::decimate, ::decimate]
    X, Y = np.meshgrid(xs, ys)
    # scene coords: X = -east, Y = mPD * vexag, Z = -north (viewer in the harbour, facing south)
    verts = np.stack([-X, Z * vexag, -Y], -1).reshape(-1, 3)
    ny, nx = Z.shape
    j, i = np.mgrid[0:ny - 1, 0:nx - 1]
    a = (j * nx + i).ravel()
    b, c, d = a + 1, a + nx, a + nx + 1
    zf = Z.ravel()
    diag_ad = np.abs(zf[a] - zf[d]) <= np.abs(zf[b] - zf[c])
    t1 = np.where(diag_ad[:, None], np.stack([a, b, d], 1), np.stack([a, b, c], 1))
    t2 = np.where(diag_ad[:, None], np.stack([a, d, c], 1), np.stack([b, d, c], 1))
    tris = np.concatenate([t1, t2])
    Tv = verts[tris]
    keep = Tv[:, :, 1].max(axis=1) > 0.3
    tris, Tv = tris[keep], Tv[keep]
    n = normalize(np.cross(Tv[:, 1] - Tv[:, 0], Tv[:, 2] - Tv[:, 0]))
    n[n[:, 1] < 0] *= -1                                # heightfield: normals point up
    return {"verts": verts, "tris": tris, "normals": n,
            "centre_local": np.stack([-Tv[:, :, 0].mean(1), -Tv[:, :, 2].mean(1)], -1),
            "z_mpd": Tv[:, :, 1].mean(1) / vexag}
