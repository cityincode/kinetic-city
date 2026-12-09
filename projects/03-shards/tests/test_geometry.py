"""Geometry / camera sanity checks. Run: python -m pytest tests  (or: python tests/test_geometry.py)"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from shards import geo  # noqa: E402
from shards import geometry as G  # noqa: E402
from shards.camera import Camera, CameraTrack, ease_out_quart  # noqa: E402
from shards.rng import make_rng  # noqa: E402


def test_slab_dimensions():
    v = G.slab_local([4.0], [2.0], [10.0])
    assert v.shape == (1, 8, 3)
    assert np.isclose(v[0, :, 0].max() - v[0, :, 0].min(), 4.0)
    assert np.isclose(v[0, :, 1].max(), 10.0) and np.isclose(v[0, :, 1].min(), 0.0)
    assert np.isclose(v[0, :, 2].max() - v[0, :, 2].min(), 2.0)


def test_box_normals_point_outward():
    v = G.slab_local([2.0], [2.0], [2.0])
    n, _ = G.quad_normals(v)
    expected = np.array([[0, 0, -1], [0, 0, 1], [-1, 0, 0], [1, 0, 0], [0, 1, 0], [0, -1, 0]])
    assert np.allclose(n[0], expected)


def test_spike_top_normal_survives_collapse():
    v = G.slab_local([3.0], [1.0], [8.0], taper=[0.0])
    n, _ = G.quad_normals(v)
    assert np.all(np.isfinite(n))
    assert np.allclose(np.linalg.norm(n[0, :4], axis=-1), 1.0)


def test_lean_basis_is_orthonormal_and_tilts_away():
    R = G.lean_basis(np.array([[1.0, 0, 0]]), np.array([math.radians(30)]), np.array([0.3]))
    assert np.allclose(R[0].T @ R[0], np.eye(3), atol=1e-9)
    up = R[0][:, 1]
    assert up[0] > 0 and np.isclose(math.degrees(math.acos(up[1])), 30.0)


def test_clip_near_cuts_polygon():
    quad = np.array([[0, 0, -1.0], [1, 0, -1.0], [1, 0, 3.0], [0, 0, 3.0]])
    out = G.clip_near(quad, 0.5)
    assert len(out) == 4 and out[:, 2].min() >= 0.5 - 1e-9
    assert len(G.clip_near(quad - [0, 0, 10], 0.5)) == 0


def test_projection_centre_and_parallax():
    cam = Camera(pos=np.zeros(3), hfov=90.0)
    p = cam.project(cam.to_camera(np.array([[0, 0, 10.0], [1, 0, 10.0], [1, 0, 20.0]])), 200, 100)
    assert np.allclose(p[0], [100, 50])
    # f = 100 px at hfov 90 on a 200 px wide image; twice as far -> half the offset
    assert np.isclose(p[1, 0] - 100, 10.0) and np.isclose(p[2, 0] - 100, 5.0)


def test_camera_track_hits_keys_and_eases():
    tr = CameraTrack({"keys": [{"t": 0, "pos": [0, 0, 0]}, {"t": 2, "pos": [10, 0, 0]}]})
    assert np.allclose(tr.at(0).pos, [0, 0, 0]) and np.allclose(tr.at(2).pos, [10, 0, 0])
    assert np.isclose(tr.at(1).pos[0], 5.0)
    assert tr.at(0.1).pos[0] < 0.5 * 0.5    # slow start (eased), slower than linear


def test_ease_and_rng_are_deterministic():
    assert ease_out_quart(0.0) == 0.0 and ease_out_quart(1.0) == 1.0
    a = make_rng(7, "slabs", "L2_mid").random(5)
    b = make_rng(7, "slabs", "L2_mid").random(5)
    c = make_rng(7, "slabs", "L3_near").random(5)
    assert np.array_equal(a, b) and not np.array_equal(a, c)


ORIGIN = {"lon": 114.155, "lat": 22.2775}      # shared/place.json


def test_local_projection_of_real_coordinates():
    # the origin is (0, 0); one arc-minute north is 110540/60 m; east is scaled by cos(lat)
    assert np.allclose(geo.lonlat_to_local(114.155, 22.2775, ORIGIN), [0, 0])
    assert np.allclose(geo.lonlat_to_local(114.155, 22.2775 + 1 / 60, ORIGIN), [0, 110540 / 60])
    e = geo.lonlat_to_local(114.155 + 0.01, 22.2775, ORIGIN)[0]
    assert np.isclose(e, 0.01 * 111320 * math.cos(math.radians(22.2775)))
    # the place bbox is ~3.1 km x 2.8 km
    lo = geo.lonlat_to_local(114.140, 22.265, ORIGIN)
    hi = geo.lonlat_to_local(114.170, 22.290, ORIGIN)
    assert 3000 < hi[0] - lo[0] < 3200 and 2700 < hi[1] - lo[1] < 2800
    # round trip
    ll = geo.local_to_lonlat(*geo.lonlat_to_local(114.1588, 22.2850, ORIGIN), ORIGIN)
    assert np.allclose(ll, [114.1588, 22.2850], atol=1e-9)


def test_scene_axes_viewer_in_harbour_facing_south():
    # Two IFC (east of origin, near the harbour) vs Victoria Peak (west, south)
    ifc = geo.local_to_scene(*geo.lonlat_to_local(114.1588, 22.2850, ORIGIN), 412.0)
    peak = geo.local_to_scene(*geo.lonlat_to_local(114.1455, 22.2759, ORIGIN), 552.0)
    assert peak[0] > ifc[0]          # facing south, the (western) Peak is to the right
    assert peak[2] > ifc[2]          # and further away than the waterfront
    assert np.isclose(ifc[1], 412.0) and np.isclose(
        geo.local_to_scene(0, 0, 100.0, vexag=1.5)[1], 150.0)


def test_oriented_box_recovers_rotated_rectangle():
    a = math.radians(30)
    u, v = np.array([math.cos(a), math.sin(a)]), np.array([-math.sin(a), math.cos(a)])
    pts = np.array([c + sx * 20 * u + sy * 5 * v for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))
                    for c in [np.array([100.0, -50.0])]])
    cx, cy, L, W, ang = geo.oriented_box(pts)
    assert np.allclose([cx, cy, L, W], [100, -50, 40, 10], atol=1e-6)
    assert np.isclose(math.degrees(ang), 30.0)


def test_terrain_fall_line_points_downhill():
    # a plane rising 0.5 m per metre to the south: downhill is north, slope atan(0.5)
    xs, ys = np.arange(9) * 30.0, np.arange(9) * 30.0      # wide enough that edges do not bias the blur
    Z = -0.5 * ys[:, None] + 0 * xs[None, :] + 100
    T = G.Terrain({"step": 30, "x0": 0, "y0": 0, "nx": 9, "ny": 9,
                   "z_dm": (Z * 10).round().astype(int).ravel().tolist()})
    d, slope = T.fall(np.array([120.0]), np.array([120.0]))
    assert np.allclose(d[0], [0, 1], atol=1e-6) and np.isclose(slope[0], math.atan(0.5))
    assert np.isclose(T.z(45.0, 45.0), 100 - 22.5)


def test_scene_slab_yaw_follows_footprint():
    # a slab's long side must follow the footprint's long axis after the east/north -> scene flip
    a = math.radians(30)
    R = G.lean_basis(np.array([[0, 0, -1.0]]), np.array([0.0]), np.array([math.pi - a]))
    long_axis = R[0][:, 0]                                  # local x = length
    expect = geo.local_to_scene(math.cos(a), math.sin(a), 0.0)
    assert np.allclose(np.abs(long_axis @ expect), 1.0)


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok ", name)
