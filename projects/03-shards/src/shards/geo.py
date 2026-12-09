"""Real-world coordinates -> scene coordinates, plus the small plane-geometry helpers the
data processing needs (oriented bounding boxes, polyline distance, contour tracing).

Three frames are involved:

  1. WGS84 lon/lat (degrees) -- what LandsD's WFS and OpenStreetMap give us.
  2. *Local metres* (shared/place.json, identical in every chapter):
         x = (lon - lon0) * 111320 * cos(lat0)     east
         y = (lat - lat0) * 110540                 north
     z is metres above Hong Kong Principal Datum (mPD).
  3. *Scene* (camera.py convention: +x right, +y up, +z away from the viewer).
     The viewer stands out in Victoria Harbour looking SOUTH, up the hill to The Peak, so
         scene X = -east      (facing south, west is on your right)
         scene Z = -north     (south = further away)
         scene Y = mPD * vertical_exaggeration

Everything here is plain numpy and pure, so it is unit-tested in tests/test_geometry.py.
"""
from __future__ import annotations

import math

import numpy as np

M_PER_DEG_LAT = 110540.0
M_PER_DEG_LON_EQ = 111320.0


# --------------------------------------------------------------------------- projections
def lonlat_to_local(lon, lat, origin) -> np.ndarray:
    """WGS84 degrees -> local metres (east, north) from ``origin`` = {"lon":..,"lat":..}."""
    lon0, lat0 = float(origin["lon"]), float(origin["lat"])
    x = (np.asarray(lon, float) - lon0) * M_PER_DEG_LON_EQ * math.cos(math.radians(lat0))
    y = (np.asarray(lat, float) - lat0) * M_PER_DEG_LAT
    return np.stack([x, y], axis=-1)


def local_to_lonlat(x, y, origin) -> np.ndarray:
    lon0, lat0 = float(origin["lon"]), float(origin["lat"])
    lon = lon0 + np.asarray(x, float) / (M_PER_DEG_LON_EQ * math.cos(math.radians(lat0)))
    lat = lat0 + np.asarray(y, float) / M_PER_DEG_LAT
    return np.stack([lon, lat], axis=-1)


def local_to_scene(x, y, z=0.0, vexag=1.0) -> np.ndarray:
    """Local metres (east, north, mPD) -> scene (X right, Y up, Z away). Viewer looks south."""
    x, y, z = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float), np.asarray(z, float))
    return np.stack([-x, z * vexag, -y], axis=-1)


def fit_affine(src: np.ndarray, dst: np.ndarray) -> np.ndarray:
    """Least-squares 2-D affine (3x2) with dst ~= [src, 1] @ A. Used to map lon/lat to the
    HK1980 Grid from a handful of control points (over 3 km the projection is affine to mm)."""
    X = np.hstack([src, np.ones((len(src), 1))])
    A, *_ = np.linalg.lstsq(X, dst, rcond=None)
    return A


def apply_affine(A, pts) -> np.ndarray:
    pts = np.asarray(pts, float)
    return np.hstack([pts, np.ones((len(pts), 1))]) @ A


# --------------------------------------------------------------------------- footprints
def convex_hull(pts: np.ndarray) -> np.ndarray:
    """Monotone-chain convex hull of 2-D points, counter-clockwise, no repeated end point."""
    p = np.unique(np.asarray(pts, float), axis=0)
    if len(p) < 3:
        return p
    p = p[np.lexsort((p[:, 1], p[:, 0]))]

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for q in p:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], q) <= 0:
            lower.pop()
        lower.append(q)
    for q in p[::-1]:
        while len(upper) >= 2 and cross(upper[-2], upper[-1], q) <= 0:
            upper.pop()
        upper.append(q)
    return np.array(lower[:-1] + upper[:-1])


def oriented_box(pts: np.ndarray) -> tuple[float, float, float, float, float]:
    """Minimum-area oriented bounding rectangle of a footprint.

    Rotating-calipers shortcut: the best rectangle has one side flush with a convex-hull
    edge, so try every hull-edge angle and keep the smallest area.
    Returns (cx, cy, length, width, angle_rad) with length >= width and ``angle`` the
    direction of the long side, measured from east toward north."""
    h = convex_hull(pts)
    if len(h) < 3:
        c = np.asarray(pts, float).mean(0)
        return float(c[0]), float(c[1]), 1.0, 1.0, 0.0
    e = np.roll(h, -1, axis=0) - h
    ang = np.unique(np.mod(np.arctan2(e[:, 1], e[:, 0]), math.pi / 2))
    best = None
    for a in ang:
        c, s = math.cos(a), math.sin(a)
        u = h @ np.array([c, s])
        v = h @ np.array([-s, c])
        area = (u.max() - u.min()) * (v.max() - v.min())
        if best is None or area < best[0]:
            best = (area, a, u.min(), u.max(), v.min(), v.max())
    _, a, u0, u1, v0, v1 = best
    c, s = math.cos(a), math.sin(a)
    uc, vc = (u0 + u1) / 2, (v0 + v1) / 2
    cx, cy = uc * c - vc * s, uc * s + vc * c
    L, W = u1 - u0, v1 - v0
    if W > L:
        L, W, a = W, L, a + math.pi / 2
    a = (a + math.pi / 2) % math.pi - math.pi / 2           # long axis in (-90, 90] deg
    return float(cx), float(cy), float(L), float(W), float(a)


def polygon_area(pts) -> float:
    p = np.asarray(pts, float)
    x, y = p[:, 0], p[:, 1]
    return float(0.5 * abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))))


# --------------------------------------------------------------------------- polylines
def dist_to_polylines(pts: np.ndarray, lines: list[np.ndarray]) -> np.ndarray:
    """Shortest distance from each point (N, 2) to any segment of any polyline."""
    pts = np.asarray(pts, float)
    segs = [np.stack([l[:-1], l[1:]], 1) for l in lines if len(l) >= 2]
    if not segs:
        return np.full(len(pts), np.inf)
    S = np.concatenate(segs)                                # (M, 2, 2)
    a, b = S[:, 0], S[:, 1]
    ab = b - a
    L2 = np.maximum((ab ** 2).sum(1), 1e-9)
    out = np.empty(len(pts))
    for i0 in range(0, len(pts), 512):
        p = pts[i0:i0 + 512, None, :]
        t = np.clip(((p - a) * ab).sum(-1) / L2, 0, 1)
        q = a + t[..., None] * ab
        out[i0:i0 + 512] = np.sqrt(((p - q) ** 2).sum(-1)).min(1)
    return out


def simplify(line: np.ndarray, tol: float) -> np.ndarray:
    """Douglas-Peucker polyline simplification."""
    line = np.asarray(line, float)
    if len(line) < 3:
        return line
    a, b = line[0], line[-1]
    ab = b - a
    n = np.hypot(*ab)
    if n < 1e-9:
        d = np.hypot(*(line - a).T)
    else:
        d = np.abs(ab[0] * (line[:, 1] - a[1]) - ab[1] * (line[:, 0] - a[0])) / n
    i = int(np.argmax(d))
    if d[i] <= tol:
        return np.stack([a, b])
    left = simplify(line[:i + 1], tol)
    right = simplify(line[i:], tol)
    return np.vstack([left[:-1], right])


def contour_segments(Z: np.ndarray, xs: np.ndarray, ys: np.ndarray, level: float) -> np.ndarray:
    """Marching squares on a grid Z[j, i] sampled at (xs[i], ys[j]).
    Returns unconnected segments (K, 2, 2) of the iso-line Z = level (fine for hairlines)."""
    out = []
    ny, nx = Z.shape
    for j in range(ny - 1):
        for i in range(nx - 1):
            c = [(xs[i], ys[j], Z[j, i]), (xs[i + 1], ys[j], Z[j, i + 1]),
                 (xs[i + 1], ys[j + 1], Z[j + 1, i + 1]), (xs[i], ys[j + 1], Z[j + 1, i])]
            hits = []
            for k in range(4):
                (x0, y0, z0), (x1, y1, z1) = c[k], c[(k + 1) % 4]
                if (z0 - level) * (z1 - level) < 0:
                    t = (level - z0) / (z1 - z0)
                    hits.append((x0 + t * (x1 - x0), y0 + t * (y1 - y0)))
            if len(hits) == 2:
                out.append(hits)
            elif len(hits) == 4:                     # saddle: pair them in order
                out += [hits[:2], hits[2:]]
    return np.array(out, float).reshape(-1, 2, 2)
