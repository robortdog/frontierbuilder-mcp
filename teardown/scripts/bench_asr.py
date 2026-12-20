"""Compare Whisper model sizes / vocabulary modes against a ground-truth script (CER).

Usage: python scripts/bench_asr.py <video> <ground_truth.txt> [model ...]
"""
import json
import re
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from faster_whisper import WhisperModel  # noqa: E402

from teardown_mcp.transcribe import _ZH_PROMPT, decode_audio  # noqa: E402

VOCAB = "Claude Code, MCP, token, D 和 F"
_STRIP = re.compile(r"[^0-9a-z\u3400-\u9fff]+")


def norm(s: str) -> str:
    return _STRIP.sub("", s.lower())


def cer(ref: str, hyp: str) -> float:
    r, h = norm(ref), norm(hyp)
    prev = list(range(len(h) + 1))
    for i, rc in enumerate(r, 1):
        cur = [i]
        for j, hc in enumerate(h, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (rc != hc)))
        prev = cur
    return prev[-1] / max(len(r), 1)


video, gt = sys.argv[1], Path(sys.argv[2]).read_text(encoding="utf-8")
models = sys.argv[3:] or ["small"]
audio = decode_audio(video)
rows = []
for size in models:
    t = time.perf_counter()
    m = WhisperModel(size, device="cpu", compute_type="int8")
    load = time.perf_counter() - t
    for mode, kw in [("plain", {}), ("hotwords", {"hotwords": VOCAB}),
                     ("prompt", {"initial_prompt": f"{_ZH_PROMPT} 术语/Terms: {VOCAB}"})]:
        kw.setdefault("initial_prompt", _ZH_PROMPT)
        t = time.perf_counter()
        segs, _ = m.transcribe(audio, language="zh", beam_size=5, vad_filter=True,
                               condition_on_previous_text=False, word_timestamps=True, **kw)
        text = "".join(s.text for s in segs)
        rows.append({"model": size, "mode": mode, "load_s": round(load, 1),
                     "transcribe_s": round(time.perf_counter() - t, 1),
                     "cer": round(cer(gt, text), 3), "text": text})
        print(json.dumps({k: v for k, v in rows[-1].items() if k != "text"}), flush=True)
out = Path(__file__).resolve().parents[1] / "examples" / "asr_benchmark.json"
out.write_text(json.dumps(rows, ensure_ascii=False, indent=2), encoding="utf-8")
