"""Seeded random streams.

Every subsystem asks for its own named stream, e.g. ``make_rng(seed, "slabs", "L2_mid")``.
The name is hashed into the numpy SeedSequence, so adding a new stream (or changing how many
numbers one stream draws) never shifts the numbers another stream produces. Per-frame noise
(film grain) uses ``frame_rng(seed, frame)`` so any frame can be rendered alone, in any order,
on any worker process, and still come out bit-identical.
"""
from __future__ import annotations

import hashlib

import numpy as np


def _key_to_int(key) -> int:
    digest = hashlib.sha1(str(key).encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "little")


def make_rng(seed: int, *keys) -> np.random.Generator:
    """A numpy Generator determined only by ``seed`` and the (string/int) ``keys``."""
    entropy = [int(seed) & 0xFFFFFFFF] + [_key_to_int(k) for k in keys]
    return np.random.default_rng(np.random.SeedSequence(entropy))


def frame_rng(seed: int, frame: int, *keys) -> np.random.Generator:
    """Stream for things that change every frame (grain). Frame-indexed, never wall-clock."""
    return make_rng(seed, "frame", int(frame), *keys)
