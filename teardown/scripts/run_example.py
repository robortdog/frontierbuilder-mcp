"""Run the teardown pipeline outside MCP and write outputs to examples/<stem>/.

Usage: python scripts/run_example.py <video> [--language zh]
"""
import argparse
import json
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from teardown_mcp import media  # noqa: E402
from teardown_mcp.analyze import build_teardown  # noqa: E402
from teardown_mcp.transcribe import transcribe  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("--language")
ap.add_argument("--out", default=None)
ap.add_argument("--vocabulary")
a = ap.parse_args()

p = media.resolve_video(a.video)
out = Path(a.out or Path(__file__).resolve().parents[1] / "examples" / p.stem)
(out / "frames").mkdir(parents=True, exist_ok=True)
timings = {}

t = time.perf_counter(); tr = transcribe(p, a.language, a.vocabulary); timings["transcribe"] = time.perf_counter() - t
t = time.perf_counter(); cuts = media.scene_cuts(p); timings["scene_cuts"] = time.perf_counter() - t
t = time.perf_counter(); outline, frames = build_teardown(p, a.language, vocabulary=a.vocabulary); timings["teardown_rest"] = time.perf_counter() - t

(out / "transcript.json").write_text(json.dumps(tr, ensure_ascii=False, indent=2), encoding="utf-8")
(out / "teardown.json").write_text(json.dumps(outline, ensure_ascii=False, indent=2), encoding="utf-8")
for ts, jpg in frames.items():
    (out / "frames" / f"t{ts:06.2f}.jpg").write_bytes(jpg)
print(json.dumps({k: round(v, 1) for k, v in timings.items()}))
print(f"wrote {out}")
