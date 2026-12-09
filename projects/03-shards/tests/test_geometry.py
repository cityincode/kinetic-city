"""Geometry / camera sanity checks. Run: python -m pytest tests  (or: python tests/test_geometry.py)"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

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


if __name__ == "__main__":
    for name, fn in list(globals().items()):
        if name.startswith("test_"):
            fn()
            print("ok ", name)
