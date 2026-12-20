"""Stdio MCP server: local video teardown (transcript, keyframes, structured outline).

The server only extracts data. The creative analysis and script writing are left to
the client model (e.g. Claude), which receives text + frame images.
"""

from __future__ import annotations

import base64
import json

from mcp.server.mcpserver import MCPServer
from mcp.types import ImageContent, TextContent

from . import media
from .analyze import build_teardown
from .transcribe import transcribe

server = MCPServer(
    name="teardown",
    instructions=(
        "Analyse LOCAL short-form videos the user owns or is licensed to use. "
        "transcribe_video -> timestamped transcript; keyframes -> sampled frames as images; "
        "teardown -> hook / beats / on-screen text / CTA / pacing outline plus frames. "
        "This server does not download from any platform. You (the model) do the creative "
        "analysis and script writing from the returned data."
    ),
)


def _img(jpeg: bytes) -> ImageContent:
    return ImageContent(type="image", data=base64.b64encode(jpeg).decode(), mime_type="image/jpeg")


def _txt(obj) -> TextContent:
    body = obj if isinstance(obj, str) else json.dumps(obj, ensure_ascii=False, indent=2)
    return TextContent(type="text", text=body)


@server.tool(structured_output=False)
def transcribe_video(path: str, language: str | None = None,
                     vocabulary: str | None = None) -> list[TextContent]:
    """Transcribe a local video file with faster-whisper (runs locally, no API key).

    Args:
        path: Absolute path to a local video/audio file.
        language: Optional ISO code ("zh", "en", ...). Auto-detected if omitted.
        vocabulary: Optional comma-separated names/jargon spoken in the video
            (e.g. "Claude Code, MCP, token") to bias recognition.

    Returns JSON: language, segments [{start, end, text}] in seconds, full text.
    """
    return [_txt(transcribe(media.resolve_video(path), language, vocabulary))]


@server.tool(structured_output=False)
def keyframes(path: str, every_seconds: float = 2.0, max_frames: int = 12,
              scene_threshold: float = 0.1, width: int = 512) -> list[TextContent | ImageContent]:
    """Sample frames from a local video: every N seconds plus right after each scene cut.

    Args:
        path: Absolute path to a local video file.
        every_seconds: Interval sampling step.
        max_frames: Cap on returned frames (evenly thinned if exceeded, max 40).
        scene_threshold: ffmpeg scene-change score (0-1) that counts as a cut (0.1 default;
            0.3 for live footage with heavy camera motion).
        width: Output frame width in px (height keeps aspect ratio, max 1024).

    Returns a JSON manifest followed by JPEG images in timestamp order.
    """
    p = media.resolve_video(path)
    max_frames = max(1, min(int(max_frames), 40))
    width = max(128, min(int(width), 1024))
    info = media.probe(p)
    cuts = media.scene_cuts(p, scene_threshold)
    times = media.pick_timestamps(info["duration"], cuts, every_seconds, max_frames)
    content: list[TextContent | ImageContent] = [_txt({
        "file": p.name, "video": info, "scene_cuts": cuts,
        "frames": [{"index": i + 1, "t": t} for i, t in enumerate(times)],
    })]
    for i, t in enumerate(times):
        content.append(_txt(f"frame {i + 1} @ {t:.2f}s"))
        content.append(_img(media.grab_frame(p, t, width)))
    return content


@server.tool(structured_output=False)
def teardown(path: str, language: str | None = None, include_frames: bool = True,
             ocr: bool = True, scene_threshold: float = 0.1,
             vocabulary: str | None = None) -> list[TextContent | ImageContent]:
    """Structured teardown of a local short-form video.

    Returns JSON with: hook (first 3s: spoken line, cuts, on-screen text), beats with
    timestamps + transcript + on-screen text, CTA candidates, and pacing stats
    (cuts per 10s, avg shot length, words/chars per minute, speech coverage).
    If include_frames, appends the hook frames, one frame per beat and the final frame.

    Args:
        path: Absolute path to a local video file.
        language: Optional ISO code; auto-detected if omitted.
        include_frames: Attach JPEG frames for visual analysis by the client model.
        ocr: Read on-screen text from frames with local RapidOCR (if installed).
        scene_threshold: ffmpeg scene-change score (0-1) that counts as a cut. 0.1 catches
            soft slide transitions in motion-graphics videos; raise to 0.3 for live footage
            with lots of camera motion.
        vocabulary: Optional names/jargon to bias transcription.
    """
    outline, frames = build_teardown(media.resolve_video(path), language, ocr,
                                     scene_threshold, vocabulary)
    content: list[TextContent | ImageContent] = [_txt(outline)]
    if include_frames:
        for t, jpg in frames.items():
            content.append(_txt(f"frame @ {t:.2f}s"))
            content.append(_img(jpg))
    return content


def main() -> None:
    server.run("stdio")


if __name__ == "__main__":
    main()
