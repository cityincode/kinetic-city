"""Depth planes.

Everything in the scene belongs to exactly one depth plane. The full render draws the planes
far -> near (painter's algorithm at the coarse level, then depth-sorted inside each plane).
The layer export renders each plane alone onto a transparent canvas so the After Effects
assembly (project 05) can re-composite and push them further apart in z.

    L0_sky   sky gradient only (fully opaque backplate)
    L1_far   night harbour plane, faceted storm massif, the city on the upper slope
    L2_mid   the dense city band along the foot of the ridge
    L3_near  city spilling onto the harbour plain, reflections, mid-air fragments, hairlines
    L4_fg    a handful of large fragments close to the lens
"""
from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Layer:
    index: int
    name: str
    depth: float   # 0 = far ... 1 = near (manifest contract)


LAYERS = (
    Layer(0, "L0_sky", 0.0),
    Layer(1, "L1_far", 0.25),
    Layer(2, "L2_mid", 0.5),
    Layer(3, "L3_near", 0.75),
    Layer(4, "L4_fg", 1.0),
)

BY_NAME = {l.name: l for l in LAYERS}


def layer_index(name: str) -> int:
    return BY_NAME[name].index


def manifest(project: str, width: int, height: int, fps: int, frames: int, scale: float,
             extra: dict | None = None) -> dict:
    m = {
        "project": project,
        "width": width,
        "height": height,
        "fps": fps,
        "frames": frames,
        "scale": scale,
        "layers": [{"name": l.name, "depth": l.depth, "dir": l.name} for l in LAYERS],
    }
    if extra:
        m.update(extra)
    return m
