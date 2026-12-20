"""ffmpeg/ffprobe helpers: probing, scene-cut detection, frame grabs."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from functools import lru_cache
from pathlib import Path


def _bin(name: str) -> str:
    found = shutil.which(name)
    if not found:
        raise RuntimeError(f"{name} not found on PATH. Install ffmpeg (https://ffmpeg.org) first.")
    return found


def resolve_video(path: str) -> Path:
    p = Path(path).expanduser().resolve()
    if not p.is_file():
        raise FileNotFoundError(f"Video file not found: {p}")
    return p


def _key(p: Path) -> tuple[str, float, int]:
    st = p.stat()
    return (str(p), st.st_mtime, st.st_size)


def probe(p: Path) -> dict:
    return _probe(_key(p))


@lru_cache(maxsize=32)
def _probe(key: tuple[str, float, int]) -> dict:
    out = subprocess.run(
        [_bin("ffprobe"), "-v", "error", "-show_entries",
         "format=duration:stream=codec_type,width,height,r_frame_rate",
         "-of", "json", key[0]],
        capture_output=True, text=True, check=True,
    ).stdout
    data = json.loads(out)
    video = next((s for s in data.get("streams", []) if s.get("codec_type") == "video"), {})
    num, _, den = (video.get("r_frame_rate") or "0/1").partition("/")
    fps = float(num) / float(den or 1) if float(den or 1) else 0.0
    return {
        "duration": round(float(data.get("format", {}).get("duration", 0.0)), 3),
        "width": video.get("width"),
        "height": video.get("height"),
        "fps": round(fps, 3),
        "has_audio": any(s.get("codec_type") == "audio" for s in data.get("streams", [])),
    }


_PTS = re.compile(r"pts_time:([0-9.]+)")


def scene_cuts(p: Path, threshold: float = 0.1) -> list[float]:
    """Timestamps (s) where ffmpeg's scene score exceeds `threshold`."""
    return list(_scene_cuts(_key(p), threshold))


@lru_cache(maxsize=32)
def _scene_cuts(key: tuple[str, float, int], threshold: float) -> tuple[float, ...]:
    # Downscale first: scene scoring on 1080p is slow and gains nothing.
    proc = subprocess.run(
        [_bin("ffmpeg"), "-hide_banner", "-nostats", "-i", key[0], "-an",
         "-vf", f"scale=160:-2,select='gt(scene,{threshold})',showinfo",
         "-f", "null", "-"],
        capture_output=True, text=True, encoding="utf-8", errors="replace",
    )
    times = [round(float(m.group(1)), 2) for m in _PTS.finditer(proc.stderr)]
    return tuple(sorted(set(times)))


def grab_frame(p: Path, t: float, width: int = 512) -> bytes:
    """One JPEG frame at time t, scaled to `width` px wide."""
    proc = subprocess.run(
        [_bin("ffmpeg"), "-hide_banner", "-loglevel", "error", "-ss", f"{max(t, 0):.3f}",
         "-i", str(p), "-frames:v", "1", "-vf", f"scale={width}:-2",
         "-q:v", "4", "-f", "image2pipe", "-c:v", "mjpeg", "-"],
        capture_output=True, check=True,
    )
    if not proc.stdout:
        raise RuntimeError(f"ffmpeg returned no frame at t={t:.2f}s")
    return proc.stdout


def pick_timestamps(duration: float, cuts: list[float], every_seconds: float,
                    max_frames: int) -> list[float]:
    """Interval samples + one frame just after each scene cut, deduped, capped evenly."""
    every_seconds = max(every_seconds, 0.25)
    ts = [0.0]
    t = every_seconds
    while t < duration - 0.1:
        ts.append(round(t, 2))
        t += every_seconds
    ts += [min(c + 0.2, max(duration - 0.1, 0)) for c in cuts]
    ts.sort()
    merged: list[float] = []
    for t in ts:
        if not merged or t - merged[-1] >= min(1.0, every_seconds / 2):
            merged.append(round(t, 2))
    if len(merged) > max_frames > 0:
        step = (len(merged) - 1) / (max_frames - 1) if max_frames > 1 else 0
        merged = [merged[round(i * step)] for i in range(max_frames)]
    return merged
