"""Turn transcript + cuts + OCR into a structured teardown outline (data only, no LLM)."""

from __future__ import annotations

import re
from pathlib import Path

from . import media
from .transcribe import speech_units, transcribe

HOOK_SECONDS = 3.0

CTA_PATTERNS = [
    # zh
    r"关注", r"点赞", r"收藏", r"评论", r"转发", r"私信", r"留言", r"订阅", r"链接", r"主页",
    r"下期", r"下一期", r"三连", r"扫码", r"加入", r"试试", r"免费", r"领取", r"点击",
    # en
    r"\bfollow\b", r"\bsubscribe\b", r"\blike\b", r"\bcomment\b", r"\bshare\b", r"link in bio",
    r"\bsign up\b", r"\bdownload\b", r"\btry (it|this)\b", r"\bclick\b", r"\bjoin\b", r"\bfree\b",
    r"\bnext (video|episode|part)\b", r"\bdm\b",
]
_CTA = re.compile("|".join(CTA_PATTERNS), re.IGNORECASE)


# ---------- OCR (optional) ----------

_ocr = None


def _get_ocr():
    global _ocr
    if _ocr is None:
        try:
            from rapidocr_onnxruntime import RapidOCR
        except ImportError:
            _ocr = False
        else:
            _ocr = RapidOCR()
    return _ocr or None


def ocr_frame(jpeg: bytes, min_score: float = 0.6) -> list[str] | None:
    """Text lines visible in a frame, top-to-bottom. None if OCR is not installed."""
    engine = _get_ocr()
    if engine is None:
        return None
    import cv2
    import numpy as np

    img = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
    result, _ = engine(img)
    if not result:
        return []
    rows = sorted(result, key=lambda r: (r[0][0][1], r[0][0][0]))
    return [text for _box, text, score in rows if float(score) >= min_score and text.strip()]


_NORM = re.compile(r"[^0-9a-z㐀-鿿]+")


def dedupe_lines(lines: list[str]) -> list[str]:
    """Drop OCR lines that repeat (after normalising punctuation/spacing) or are
    fragments of a longer line seen in another frame. Keeps first-seen order."""
    norm = [(_NORM.sub("", x.lower()), x) for x in lines]
    kept: list[tuple[str, str]] = []
    for n, x in norm:
        if len(n) < 2:
            continue
        if any(n in k for k, _ in kept):
            continue
        kept = [(k, y) for k, y in kept if k not in n]  # longer line supersedes fragment
        kept.append((n, x))
    return [x for _, x in kept]


# ---------- outline ----------

def _units_label(cjk: int, latin: int) -> str:
    return "chars" if cjk >= latin else "words"


def _beats(segments: list[dict], cuts: list[float], duration: float,
           target: float = 8.0, max_len: float = 15.0, min_len: float = 3.0) -> list[dict]:
    """Group transcript segments into beats.

    A beat closes before a segment when a scene cut falls between it and the previous
    segment (and the beat is >= `min_len` s), when the beat has run >= `target` s and
    there is a pause >= 0.6 s, or unconditionally at `max_len` s.
    """
    beats: list[list[dict]] = []
    cur: list[dict] = []
    for seg in segments:
        if cur:
            span = seg["start"] - cur[0]["start"]
            gap = seg["start"] - cur[-1]["end"]
            cut_between = any(cur[-1]["end"] - 0.3 <= c <= seg["start"] + 0.3 for c in cuts)
            if (span >= max_len or (cut_between and span >= min_len)
                    or (span >= target and gap >= 0.6)):
                beats.append(cur)
                cur = []
        cur.append(seg)
    if cur:
        beats.append(cur)

    out = []
    for i, group in enumerate(beats):
        start = 0.0 if i == 0 else group[0]["start"]
        end = beats[i + 1][0]["start"] if i + 1 < len(beats) else duration
        text = _join([s["text"] for s in group])
        out.append({
            "index": i + 1,
            "start": round(start, 2),
            "end": round(end, 2),
            "cuts_inside": sum(1 for c in cuts if start < c < end),
            "text": text,
        })
    return out


_PUNCT_END = re.compile(r"[。！？!?；;，,、：:﹐﹑﹒﹗﹖….]$")


def _join(texts: list[str]) -> str:
    """Join transcript pieces; add a space where Whisper left no punctuation."""
    out = ""
    for t in texts:
        if out and not _PUNCT_END.search(out):
            out += " "
        out += t
    return out.strip()


def build_teardown(p: Path, language: str | None = None, ocr: bool = True,
                   scene_threshold: float = 0.1,
                   vocabulary: str | None = None) -> tuple[dict, dict[float, bytes]]:
    """Returns (outline, frames_by_time). Frames are the ones OCR'd / worth showing."""
    info = media.probe(p)
    duration = info["duration"]
    cuts = media.scene_cuts(p, scene_threshold)
    tr = transcribe(p, language, vocabulary)
    segs = tr["segments"]

    beats = _beats(segs, cuts, duration)

    # Frames: hook (0, 1.5, 3s) + midpoint of each beat + last second (CTA screen).
    frame_times = sorted({0.0, 1.5, min(HOOK_SECONDS, duration - 0.1),
                          *[round((b["start"] + b["end"]) / 2, 2) for b in beats],
                          round(max(duration - 1.0, 0), 2)})
    frames = {t: media.grab_frame(p, t) for t in frame_times}
    ocr_by_time = {t: ocr_frame(jpg) for t, jpg in frames.items()} if ocr else {}
    ocr_available = ocr and any(v is not None for v in ocr_by_time.values())

    def screen_text(t0: float, t1: float) -> list[str] | None:
        if not ocr_available:
            return None
        lines: list[str] = []
        for t, txt in ocr_by_time.items():
            if t0 <= t <= t1 and txt:
                lines += txt
        return dedupe_lines(lines)

    for b in beats:
        b["on_screen_text"] = screen_text(b["start"], b["end"])
        b["frame_at"] = round((b["start"] + b["end"]) / 2, 2)

    # Hook
    hook_segs = [s for s in segs if s["start"] < HOOK_SECONDS]
    hook_cuts = [c for c in cuts if c < HOOK_SECONDS]
    first_speech = segs[0]["start"] if segs else None
    hook = {
        "window": [0.0, HOOK_SECONDS],
        "spoken": _join([s["text"] for s in hook_segs]),
        "first_spoken_line": segs[0]["text"] if segs else None,
        "first_speech_at": first_speech,
        "cuts_in_window": len(hook_cuts),
        "on_screen_text": screen_text(0.0, HOOK_SECONDS),
        "frames_at": [t for t in frame_times if t <= HOOK_SECONDS],
    }

    # CTA: keyword hits, weighted to the final 25% of the video
    tail_start = duration * 0.75
    cta_hits = [
        {"start": s["start"], "end": s["end"], "text": s["text"],
         "in_final_quarter": s["start"] >= tail_start}
        for s in segs if _CTA.search(s["text"])
    ]
    last_frame_t = frame_times[-1]
    cta = {
        "keyword_matches": cta_hits,
        "closing_line": segs[-1]["text"] if segs else None,
        "closing_on_screen_text": dedupe_lines(ocr_by_time.get(last_frame_t) or [])
        if ocr_available else None,
        "likely_cta": next((h for h in reversed(cta_hits) if h["in_final_quarter"]), None),
    }

    # Pacing
    cjk, latin = speech_units(tr["text"])
    label = _units_label(cjk, latin)
    units = cjk + latin
    speech_time = sum(s["end"] - s["start"] for s in segs)
    minutes = duration / 60 if duration else 0
    shot_bounds = [0.0, *cuts, duration]
    shots = [b - a for a, b in zip(shot_bounds, shot_bounds[1:]) if b > a]
    pacing = {
        "duration_seconds": duration,
        "scene_cuts": len(cuts),
        "cut_timestamps": cuts,
        "cuts_per_10s": round(len(cuts) / duration * 10, 2) if duration else 0,
        "avg_shot_seconds": round(sum(shots) / len(shots), 2) if shots else duration,
        "longest_shot_seconds": round(max(shots), 2) if shots else duration,
        "speech_unit": label,
        "speech_units_total": units,
        "words_per_minute": round(units / minutes, 1) if minutes else 0,
        "words_per_minute_while_speaking": round(units / (speech_time / 60), 1) if speech_time else 0,
        "speech_coverage": round(speech_time / duration, 3) if duration else 0,
        "note": ("Chinese has no word boundaries; 'words_per_minute' counts CJK characters "
                 "(+ Latin words). Typical Mandarin narration is ~200-300 chars/min.")
        if label == "chars" else "Latin-script words per minute.",
    }

    outline = {
        "file": p.name,
        "video": info,
        "language": tr["language"],
        "hook": hook,
        "beats": beats,
        "cta": cta,
        "pacing": pacing,
        "transcript_meta": {k: tr[k] for k in ("model", "device", "compute_type", "elapsed_seconds")},
        "ocr": "rapidocr-onnxruntime" if ocr_available else ("disabled" if not ocr else "not installed"),
        "scene_threshold": scene_threshold,
    }
    return outline, frames
