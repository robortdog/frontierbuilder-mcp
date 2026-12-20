# teardown-mcp — local viral-video teardown MCP server

A small stdio MCP server that tears down a **local** short-form video into data a model
can reason about: timestamped transcript, keyframes as images, and a structured outline
(hook, beats, on-screen text, CTA, pacing). Claude (or any MCP client) then does
the creative part: why the video works, and a new script modelled on it.

It is a one-evening replication experiment of the core loop of
[Blort AI](https://trustmrr.com/startup/blort-ai) for a Frontier Builder article. See
[REPLICATION_LOG.md](REPLICATION_LOG.md) for time, cost and what we did not replicate.

Everything runs on your machine: no API keys, no paid services, $0.

> **Use only videos you own or are licensed to use.** This server reads local files
> only and has no downloader for TikTok, Instagram, YouTube or any other platform.
> Downloading other people's content usually violates those platforms' terms of service
> and may infringe copyright.

## Tools

| Tool | What it returns |
|---|---|
| `transcribe_video(path, language?, vocabulary?)` | JSON: detected language, `segments[{start,end,text}]`, full text. faster-whisper, local. Chinese + English (and the other Whisper languages). |
| `keyframes(path, every_seconds=2, max_frames=12, scene_threshold=0.1, width=512)` | JSON manifest + JPEG frames as MCP `image` content (interval samples + one frame after each scene cut, thinned evenly to `max_frames`). |
| `teardown(path, language?, include_frames=true, ocr=true, scene_threshold=0.1, vocabulary?)` | JSON outline (below) + hook frames, one frame per beat, final frame. |

`teardown` outline:

- `hook`: first 3 s: spoken text, first line, time of first speech, cuts in the window, on-screen text.
- `beats[]`: transcript grouped into ~6–12 s beats, split at scene cuts or pauses, each with `start`, `end`, `text`, `cuts_inside`, `on_screen_text`.
- `cta`: CTA keyword hits (zh + en: 关注/点赞/评论/链接…, follow/subscribe/link in bio…), closing line, closing-frame on-screen text, `likely_cta`.
- `pacing`: `cuts_per_10s`, `avg_shot_seconds`, `longest_shot_seconds`, `words_per_minute`
  (for Chinese this counts characters, see `speech_unit`), WPM while speaking, `speech_coverage`.

On-screen text is read with [RapidOCR](https://github.com/RapidAI/RapidOCR) (ONNX, local).
Pass `ocr=false` to skip it (it takes about 5 s per frame on CPU) and let the client model read the frames instead.

## Install

Needs Python ≥ 3.10 and `ffmpeg`/`ffprobe` on PATH.

```bash
cd teardown
python -m venv .venv
.venv/Scripts/pip install -e .        # Windows; use .venv/bin/pip on macOS/Linux
```

The first transcription downloads the Whisper model from Hugging Face
(`small` ≈ 464 MB, cached in `~/.cache/huggingface`).

Environment variables:

| Var | Default | Notes |
|---|---|---|
| `TEARDOWN_WHISPER_MODEL` | `small` | `base`, `medium`, `large-v3`, `large-v3-turbo`, … |
| `TEARDOWN_DEVICE` | `cpu` | `cuda` needs cuBLAS 12 + cuDNN 9 DLLs on PATH |
| `TEARDOWN_COMPUTE_TYPE` | `int8` | `float16` on GPU |
| `HF_HUB_OFFLINE` | unset | set to `1` after the first download to skip the Hub check on start |

`vocabulary` is passed to Whisper as `hotwords`. On video-003 it *raised* the error rate for
`small`/`medium` and was neutral for `large-v3-turbo` (see REPLICATION_LOG.md), so leave it
empty unless names are badly misheard.

## Use with Claude Code

```bash
claude mcp add teardown -- "<abs path>/teardown/.venv/Scripts/python" -m teardown_mcp.server
```

or in `.mcp.json`:

```json
{
  "mcpServers": {
    "teardown": {
      "command": "<abs path>/teardown/.venv/Scripts/python",
      "args": ["-m", "teardown_mcp.server"],
      "env": { "TEARDOWN_WHISPER_MODEL": "small" }
    }
  }
}
```

Then ask: *"Run teardown on D:/videos/my-reel.mp4. Explain
why the hook works and write me three new 60-second scripts with the same beat structure."*

## Without MCP

```bash
.venv/Scripts/python scripts/run_example.py path/to/video.mp4
# -> examples/<stem>/{transcript.json, teardown.json, frames/*.jpg}
.venv/Scripts/python scripts/smoke_client.py path/to/video.mp4   # real stdio MCP round-trip
.venv/Scripts/python scripts/bench_asr.py video.mp4 script.txt small large-v3-turbo  # CER vs ground truth
.venv/Scripts/python -m pytest tests
```

## Example

[`examples/video-003/`](examples/video-003/) is the output for Frontier Builder's own
84-second vertical video (Mandarin narration, motion-graphics slides).
[`examples/video-003/CLAUDE_ANALYSIS.md`](examples/video-003/CLAUDE_ANALYSIS.md) shows
what the client model writes from that data.

## Limits

- Scene detection is ffmpeg's `scene` score. The default threshold of 0.1 catches soft slide transitions; for handheld or live footage use 0.3 to avoid false cuts.
- "Beats" are a heuristic grouping of transcript segments, not semantic segmentation. The client model should re-label them.
- The CTA field is a keyword match plus the closing line. The client model makes the final call.
- No music, sound-effect or face/emotion analysis.
