"""Command line entry point.

    python -m shards.cli                      # full render -> renders/03-shards.mp4 + poster
    python -m shards.cli --poster             # poster only
    python -m shards.cli --still 4.0 --scale 0.5   # one preview still at t = 4 s
    python -m shards.cli --layers             # depth-plane PNG sequences + manifest.json

Frames are rendered in a multiprocessing pool (each worker builds the same seeded scene once)
and streamed *in order* as raw RGB bytes into ffmpeg's stdin -- no temp frame folder.
"""
from __future__ import annotations

import argparse
import json
import multiprocessing as mp
import os
import subprocess
import sys
import time
from pathlib import Path

from PIL import Image

from . import render as R
from .layers import LAYERS, manifest

PROJECT_DIR = Path(__file__).resolve().parents[2]
DEFAULT_CFG = PROJECT_DIR / "data" / "city.json"
RENDERS = PROJECT_DIR / "renders"


def _workers(n):
    return n or max(1, (os.cpu_count() or 2) - 2)


def render_still(cfg_path, t, out, scale=1.0):
    cfg = R.load_config(cfg_path)
    scene = R.Scene(cfg)
    frame = int(round(t * cfg["fps"]))
    t0 = time.perf_counter()
    rgb, _ = scene.render(frame, scale=scale)
    Image.fromarray(rgb).save(out)
    print(f"still t={t:.2f}s frame={frame} -> {out}  ({time.perf_counter() - t0:.2f}s)")


def render_video(cfg_path, out, workers, scale=1.0, frames=None):
    cfg = R.load_config(cfg_path)
    W, H = int(round(cfg["width"] * scale)), int(round(cfg["height"] * scale))
    n = frames or int(round(cfg["duration"] * cfg["fps"]))
    cmd = ["ffmpeg", "-y", "-loglevel", "error",
           "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(cfg["fps"]),
           "-i", "-",
           "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-pix_fmt", "yuv420p",
           "-movflags", "+faststart", str(out)]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE)
    t0 = time.perf_counter()
    with mp.Pool(_workers(workers), initializer=R.worker_init,
                 initargs=(str(cfg_path), {"scale": scale})) as pool:
        # imap keeps output order == frame order, so frames can go straight into the pipe
        for i, buf in enumerate(pool.imap(R.worker_frame, range(n), chunksize=2)):
            proc.stdin.write(buf)
            if i % 30 == 0:
                el = time.perf_counter() - t0
                print(f"  frame {i:4d}/{n}  {el:6.1f}s elapsed", flush=True)
    proc.stdin.close()
    if proc.wait() != 0:
        sys.exit("ffmpeg failed")
    print(f"video -> {out}  ({n} frames, {time.perf_counter() - t0:.1f}s)")


def render_layers(cfg_path, workers, scale, frames, grain):
    cfg = R.load_config(cfg_path)
    out = RENDERS / "layers"
    for l in LAYERS:
        (out / l.name).mkdir(parents=True, exist_ok=True)
    n = frames or int(round(cfg["duration"] * cfg["fps"]))
    t0 = time.perf_counter()
    opts = {"out": str(out), "scale": scale, "grain": grain}
    with mp.Pool(_workers(workers), initializer=R.worker_init,
                 initargs=(str(cfg_path), opts)) as pool:
        for i, _ in enumerate(pool.imap(R.worker_layers, range(n), chunksize=2)):
            if i % 30 == 0:
                print(f"  layers frame {i:4d}/{n}  {time.perf_counter() - t0:6.1f}s", flush=True)
    W, H = int(round(cfg["width"] * scale)), int(round(cfg["height"] * scale))
    m = manifest(cfg.get("project", "03-shards"), W, H, cfg["fps"], n, scale, extra={
        "camera": "baked",
        "grain": grain,
        "note": "Camera move and parallax are baked into every plane; frames are straight "
                "(un-premultiplied) RGBA. Pre-multiply / stack L0 -> L4 to rebuild the full render.",
    })
    (out / "manifest.json").write_text(json.dumps(m, indent=2), encoding="utf-8")
    print(f"layers -> {out}  ({n} frames x {len(LAYERS)} planes, {time.perf_counter() - t0:.1f}s)")


def main(argv=None):
    argv = sys.argv[1:] if argv is None else list(argv)
    if argv and argv[0] == "fetch":
        fp = argparse.ArgumentParser(prog="shards fetch",
                                     description="download + process the real HK data")
        fp.add_argument("--refresh", action="store_true", help="re-download cached raw files")
        fp.add_argument("--offline", action="store_true", help="only re-process data/raw/")
        fa = fp.parse_args(argv[1:])
        from . import fetch
        fetch.run(PROJECT_DIR, refresh=fa.refresh, offline=fa.offline)
        return
    ap = argparse.ArgumentParser(prog="shards", description="Exploded-city renderer (03-shards)")
    ap.add_argument("--config", default=str(DEFAULT_CFG))
    ap.add_argument("--workers", type=int, default=0, help="processes (default: cores - 2)")
    ap.add_argument("--scale", type=float, default=None,
                    help="resolution scale (video default 1.0, layers default 0.5)")
    ap.add_argument("--frames", type=int, default=None, help="limit frame count")
    ap.add_argument("--still", type=float, default=None, help="render one still at time T (s)")
    ap.add_argument("--out", default=None)
    ap.add_argument("--poster", action="store_true", help="render the poster only")
    ap.add_argument("--layers", action="store_true", help="export depth-plane PNG sequences")
    ap.add_argument("--grain", action="store_true", help="bake grain into exported layers")
    a = ap.parse_args(argv)
    RENDERS.mkdir(parents=True, exist_ok=True)
    cfg = R.load_config(a.config)

    if a.still is not None:
        render_still(a.config, a.still, a.out or str(RENDERS / f"still_{a.still:05.2f}.png"),
                     a.scale or 1.0)
        return
    if a.layers:
        render_layers(a.config, a.workers, a.scale or 0.5, a.frames, a.grain)
        return
    poster = RENDERS / "03-shards-poster.png"
    render_still(a.config, cfg.get("poster_time", 9.0), str(poster), 1.0)
    if a.poster:
        return
    render_video(a.config, a.out or str(RENDERS / "03-shards.mp4"), a.workers, a.scale or 1.0,
                 a.frames)


if __name__ == "__main__":
    main()
