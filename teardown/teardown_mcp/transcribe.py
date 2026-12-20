"""Local speech-to-text with faster-whisper (no API key, runs on CPU by default)."""

from __future__ import annotations

import os
import re
import subprocess
import threading
import time
from functools import lru_cache
from pathlib import Path

MODEL_SIZE = os.environ.get("TEARDOWN_WHISPER_MODEL", "small")
DEVICE = os.environ.get("TEARDOWN_DEVICE", "cpu")  # "cpu" | "cuda" | "auto"
COMPUTE_TYPE = os.environ.get("TEARDOWN_COMPUTE_TYPE", "int8")

# Whisper often emits Traditional characters for Mandarin; a Simplified prompt biases it back.
_ZH_PROMPT = "以下是普通话的句子，使用简体中文。"
_CJK = re.compile(r"[㐀-鿿豈-﫿]")
_LATIN_WORD = re.compile(r"[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*")

_model = None
_lock = threading.Lock()


def get_model():
    global _model
    with _lock:
        if _model is None:
            from faster_whisper import WhisperModel

            _model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE)
        return _model


def speech_units(text: str) -> tuple[int, int]:
    """(cjk_chars, latin_words). Chinese has no spaces, so pacing counts characters."""
    return len(_CJK.findall(text)), len(_LATIN_WORD.findall(text))


def decode_audio(path: str, sr: int = 16000):
    """Mono float32 PCM via the ffmpeg CLI.

    faster_whisper.decode_audio goes through PyAV, and PyAV 19 removed the
    `metadata_errors` kwarg it passes, so we shell out to ffmpeg (already required).
    """
    import numpy as np

    from .media import _bin

    pcm = subprocess.run(
        [_bin("ffmpeg"), "-hide_banner", "-loglevel", "error", "-i", path,
         "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0


_SENT_END = re.compile(r"[。！？!?；;…﹒﹗﹖]$|\.$")
_CLAUSE_END = re.compile(r"[，,、：:﹐﹑﹕]$")


def _resegment(seg, joiner: str, soft_max: float = 3.5) -> list[dict]:
    """Split a Whisper segment into sentence-sized pieces using word timestamps.

    Whisper sometimes returns one 30 s segment (notably when an initial_prompt is set),
    which would make hook/beat timing useless. Split at sentence punctuation, and at
    clause punctuation once a piece runs longer than `soft_max` seconds.
    """
    words = list(seg.words or [])
    if not words:
        text = seg.text.strip()
        return [{"start": round(float(seg.start), 2), "end": round(float(seg.end), 2), "text": text}] if text else []
    out, cur = [], []
    for w in words:
        cur.append(w)
        tok = w.word.strip()
        if _SENT_END.search(tok) or (_CLAUSE_END.search(tok) and w.end - cur[0].start >= soft_max):
            out.append(cur)
            cur = []
    if cur:
        out.append(cur)
    pieces = []
    for group in out:
        text = "".join(w.word for w in group).strip()  # Whisper word tokens carry their own spaces
        if text:
            pieces.append({"start": round(float(group[0].start), 2), "end": round(float(group[-1].end), 2), "text": text})
    return pieces


def transcribe(p: Path, language: str | None = None, vocabulary: str | None = None) -> dict:
    st = p.stat()
    return _transcribe((str(p), st.st_mtime, st.st_size), language or None, vocabulary or None)


@lru_cache(maxsize=16)
def _transcribe(key: tuple[str, float, int], language: str | None,
                vocabulary: str | None = None) -> dict:
    model = get_model()
    t0 = time.perf_counter()
    audio = decode_audio(key[0])
    lang_prob = None
    if language is None:
        language, lang_prob, _ = model.detect_language(audio, vad_filter=True)
    segments, info = model.transcribe(
        audio,
        language=language,
        beam_size=5,
        vad_filter=True,
        initial_prompt=_ZH_PROMPT if language == "zh" else None,
        # Vocabulary goes in `hotwords`, not the prompt: putting it in initial_prompt made
        # Whisper skip a whole sentence of video-003 (see REPLICATION_LOG.md).
        hotwords=vocabulary,
        condition_on_previous_text=False,
        word_timestamps=True,
    )
    joiner = "" if language in ("zh", "ja", "ko") else " "
    segs = []
    for s in segments:
        segs += _resegment(s, joiner)
    return {
        "language": language,
        "language_probability": round(lang_prob, 3) if lang_prob is not None else None,
        "audio_duration": round(info.duration, 2),
        "vocabulary": vocabulary,
        "model": MODEL_SIZE,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "elapsed_seconds": round(time.perf_counter() - t0, 1),
        "segments": segs,
        "text": joiner.join(s["text"] for s in segs),
    }
