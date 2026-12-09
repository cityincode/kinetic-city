"""Pinhole camera, easing curves and keyframed camera moves.

Conventions (world space): +x right, +y up, +z away from the viewer, ground plane is y = 0.
Units are arbitrary "metres".

A camera has a position C and an orientation matrix R whose *columns* are the camera's
right, up and forward axes expressed in world space. A world point P goes to camera space by

    Pc = R^T (P - C)            (dot P-C with each camera axis)

and then to pixels by the pinhole (perspective-divide) rule

    sx = W/2 + f * Pc.x / Pc.z
    sy = H/2 - f * Pc.y / Pc.z  (minus: image rows grow downward)
    f  = (W/2) / tan(hfov/2)    (focal length in pixels from the horizontal field of view)

Dividing by depth Pc.z is the whole trick of perspective: things twice as far are drawn half
as large *and move half as far on screen* when the camera trucks -- that is the parallax.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np


# --------------------------------------------------------------------------- easing
def clamp01(x):
    return np.clip(x, 0.0, 1.0)


def ease_out_quart(x):
    x = clamp01(x)
    return 1.0 - (1.0 - x) ** 4


def ease_out_expo(x):
    x = clamp01(x)
    return np.where(x >= 1.0, 1.0, 1.0 - np.power(2.0, -10.0 * x))


def ease_in_out_cubic(x):
    x = clamp01(x)
    return np.where(x < 0.5, 4 * x ** 3, 1 - (-2 * x + 2) ** 3 / 2)


def smoothstep(e0, e1, x):
    t = clamp01((x - e0) / (e1 - e0))
    return t * t * (3 - 2 * t)


# --------------------------------------------------------------------------- rotations
def rot_x(a):
    """Pitch. Positive angle tips the forward axis DOWN (camera looks down)."""
    c, s = math.cos(a), math.sin(a)
    return np.array([[1, 0, 0], [0, c, -s], [0, s, c]], float)


def rot_y(a):
    """Yaw. Positive angle turns the forward axis toward +x (camera pans right)."""
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]], float)


def rot_z(a):
    """Roll. Positive angle lifts the camera's right axis; the horizon tilts."""
    c, s = math.cos(a), math.sin(a)
    return np.array([[c, -s, 0], [s, c, 0], [0, 0, 1]], float)


@dataclass
class Camera:
    pos: np.ndarray
    yaw: float = 0.0      # degrees
    pitch: float = 0.0    # degrees, + = looking down
    roll: float = 0.0     # degrees
    hfov: float = 60.0    # horizontal field of view, degrees
    near: float = 0.5

    @property
    def basis(self) -> np.ndarray:
        r = math.radians
        return rot_y(r(self.yaw)) @ rot_x(r(self.pitch)) @ rot_z(r(self.roll))

    def focal(self, width: float) -> float:
        return (width / 2.0) / math.tan(math.radians(self.hfov) / 2.0)

    def to_camera(self, P: np.ndarray) -> np.ndarray:
        """World -> camera space for an array of points (..., 3). Row-vector form of R^T(P-C)."""
        return (np.asarray(P, float) - self.pos) @ self.basis

    def project(self, Pc: np.ndarray, width: float, height: float) -> np.ndarray:
        """Camera space (..., 3) -> pixel coords (..., 2). Caller must handle z <= near."""
        f = self.focal(width)
        z = np.maximum(Pc[..., 2], 1e-6)
        sx = width / 2.0 + f * Pc[..., 0] / z
        sy = height / 2.0 - f * Pc[..., 1] / z
        return np.stack([sx, sy], axis=-1)

    def ray_dirs(self, width: int, height: int) -> np.ndarray:
        """Unit world-space view ray for every pixel centre, shape (H, W, 3)."""
        f = self.focal(width)
        xs = (np.arange(width) + 0.5 - width / 2.0) / f
        ys = -(np.arange(height) + 0.5 - height / 2.0) / f
        X, Y = np.meshgrid(xs, ys)
        d = np.stack([X, Y, np.ones_like(X)], axis=-1)
        d /= np.linalg.norm(d, axis=-1, keepdims=True)
        return d @ self.basis.T


class CameraTrack:
    """Keyframed camera. Each channel (x, y, z, yaw, pitch, roll, hfov) is a cubic Hermite
    spline through the keys. Interior tangents are finite differences of the neighbours
    (Catmull-Rom style) so the move never stops at a key; the first and last tangents are
    zero, so the whole move eases in and eases out."""

    CHANNELS = ("x", "y", "z", "yaw", "pitch", "roll", "hfov")

    def __init__(self, cfg: dict):
        keys = sorted(cfg["keys"], key=lambda k: k["t"])
        default_fov = cfg.get("hfov", 60.0)
        self.times = np.array([k["t"] for k in keys], float)
        rows = []
        for k in keys:
            rows.append([k["pos"][0], k["pos"][1], k["pos"][2], k.get("yaw", 0.0),
                         k.get("pitch", 0.0), k.get("roll", 0.0), k.get("hfov", default_fov)])
        self.values = np.array(rows, float)                     # (K, 7)
        K = len(keys)
        self.tangents = np.zeros_like(self.values)
        for i in range(1, K - 1):
            self.tangents[i] = (self.values[i + 1] - self.values[i - 1]) / (
                self.times[i + 1] - self.times[i - 1])
        self.near = cfg.get("near", 0.5)

    def sample(self, t: float) -> np.ndarray:
        T, V, M = self.times, self.values, self.tangents
        if len(T) == 1 or t <= T[0]:
            return V[0].copy()
        if t >= T[-1]:
            return V[-1].copy()
        i = int(np.searchsorted(T, t, side="right") - 1)
        h = T[i + 1] - T[i]
        u = (t - T[i]) / h
        h00 = 2 * u ** 3 - 3 * u ** 2 + 1
        h10 = u ** 3 - 2 * u ** 2 + u
        h01 = -2 * u ** 3 + 3 * u ** 2
        h11 = u ** 3 - u ** 2
        return h00 * V[i] + h10 * h * M[i] + h01 * V[i + 1] + h11 * h * M[i + 1]

    def at(self, t: float) -> Camera:
        v = self.sample(t)
        return Camera(pos=v[:3].copy(), yaw=v[3], pitch=v[4], roll=v[5], hfov=v[6],
                      near=self.near)
