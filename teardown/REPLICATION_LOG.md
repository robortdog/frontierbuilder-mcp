# Replication log: Blort AI's core loop as a local MCP server

**Question:** how hard is it for one person with Claude Code to replicate the core loop of
[Blort AI](https://trustmrr.com/startup/blort-ai)? Blort is a canvas that pulls in Reels/TikTok/YouTube
videos, transcribes them, analyses them visually, and has an LLM write new scripts from what works.
TrustMRR lists it at ~$310k all-time revenue and $6.9k MRR.

**Answer, short:** the *analysis* loop (transcript + frames + structure → Claude writes the
script) took **~45 minutes of wall-clock agent time and $0**. That figure leaves out a
20-minute ASR benchmark run for this article. Everything that makes Blort a *business*
(content sourcing, library, tracking, hosted UX) is not in it, and that is most of the product.

- Date: 2026-12-20, 21:30 → 22:16 (local time, UTC+8; pushed at 22:16)
- Builder: Claude Code (Opus 5.5) as a single dispatched worker, no human edits
- Machine: Windows 11 laptop, RTX 4060 Laptop 8 GB (unused: everything ran on CPU), Python 3.13.1, ffmpeg 8.1.1 already installed
- Test video: `video-003.mp4`, Frontier Builder's own 84.4 s 1080×1920 video, Mandarin narration, motion-graphics slides, burned-in subtitles

## Time per step

| # | Step | Wall clock | Notes |
|---|---|---|---|
| 1 | Inspect repo, check ffmpeg/GPU, probe video | ~1 min | ffmpeg already on PATH |
| 2 | venv + `pip install faster-whisper mcp` | 2 min 24 s | 371 MB venv; resolved to `mcp` **2.4.0** |
| 3 | Discover the `mcp` 2.x API change (FastMCP → MCPServer), read the installed source | ~2 min | see "What broke" #1 |
| 4 | `pip install rapidocr-onnxruntime` (local OCR) | 18 s | +onnxruntime 1.32, opencv |
| 5 | Write `media.py`, `transcribe.py`, `analyze.py`, `server.py` | ~6 min | ~450 lines total |
| 6 | First Whisper model download (`small`) + load | 25 s | 464 MB from Hugging Face |
| 7 | First end-to-end run → PyAV crash → fix → run again | ~3 min | "What broke" #2 |
| 8 | Tuning: scene threshold, OCR de-dup, vocabulary hint, re-segmentation | ~15 min | "What broke" #3–#6; 4 more full runs at ~2.3 min each |
| 9 | Real MCP stdio round-trip (`scripts/smoke_client.py`) + 4 unit tests | ~3 min | all 3 tools OK, images delivered |
| 10 | ASR benchmark: small / medium / large-v3-turbo × 3 modes | 17 min (background) | optional, for this article |
| 11 | Client-side analysis (`CLAUDE_ANALYSIS.md`), README, this log, commit | ~10 min | |

Core build without the benchmark: **about 45 minutes**.

## What was installed

| Package | Version | Why |
|---|---|---|
| faster-whisper | 1.2.1 | local Whisper (CTranslate2 4.9.4 backend) |
| mcp | 2.4.0 | Python MCP SDK, stdio server |
| rapidocr-onnxruntime | 1.2.3 | local Chinese/English OCR for on-screen text (onnxruntime 1.32.0) |
| pytest | latest | 4 unit tests for pure functions |
| ffmpeg / ffprobe | 8.1.1 (pre-installed) | probe, scene detection, frame grabs, audio decode |

No torch and no CUDA toolkit. CPU int8 throughout.

## Models and download time

| Model | Disk | Download + first load | Transcribe 84 s video (CPU int8) |
|---|---|---|---|
| faster-whisper `small` (default) | 464 MB | 25 s | ~48–56 s |
| faster-whisper `medium` | 1.5 GB | 80 s | ~111 s |
| faster-whisper `large-v3-turbo` | 1.6 GB | 84 s | ~113 s |
| RapidOCR det/rec ONNX | bundled in wheel | — | ~4–10 s **per frame** |

A full `teardown` call on video-003 takes **~2.3 min** on this laptop. The breakdown is
~55 s transcription, ~4 s scene detection, and ~75 s OCR on 13 frames, so OCR is the
bottleneck; `ocr=false` brings the call down to ~1 min. A repeat call on the same file
returns from the in-process cache.

### ASR accuracy against the real script

The narration script (`lines.txt`) is the ground truth. Character error rate (CER) is computed
after stripping punctuation, and it is inflated by number formatting (一千 vs 1000). Raw data:
[`examples/asr_benchmark.json`](examples/asr_benchmark.json).

| Model | plain | `hotwords` vocab | vocab in `initial_prompt` |
|---|---|---|---|
| small | **4.9 %** | 7.1 % | 10.1 % (drops a sentence) |
| medium | 5.5 % | 13.9 % | 5.7 % |
| large-v3-turbo | **3.6 %** | 3.6 % | 4.9 % |

Takeaways:

- `small` is good enough for structure and costs a third of the time.
- The remaining errors are proper nouns ("Claude Code" → "Cloud Code") and homophones (只挂 → 只怪). The client LLM fixes these trivially when it reads the transcript.
- A vocabulary hint *hurt* the small and medium models, so the default is no hint. `vocabulary=` is still exposed because large-v3-turbo tolerates it.
- The `small` timings for the hotwords mode (118 s) were measured while a second transcription was running on the same CPU, so they are inflated.

## Cost

**$0.** No API keys, no paid services, no cloud GPU. The only network traffic was PyPI and
the Hugging Face model downloads. The creative step runs in the user's existing Claude
subscription inside Claude Code; the server itself never calls an LLM.

## What broke and how it was fixed

1. **`mcp` 2.x renamed FastMCP.** `from mcp.server.fastmcp import FastMCP` raises in mcp 2.4.0: it is now `mcp.server.mcpserver.MCPServer`, and `CallToolResult.isError` is now `is_error`. Every tutorial and most model training data still show the 1.x API. Fixed by reading the installed package source and returning `list[TextContent | ImageContent]` with `structured_output=False`.
2. **faster-whisper × PyAV 19 incompatibility.** `faster_whisper.decode_audio` calls `av.open(..., metadata_errors="ignore")`, and PyAV 19.1.0, which pip resolved as the newest version, removed that kwarg: `TypeError` on the first run. Fixed by decoding audio with the ffmpeg CLI (`-ac 1 -ar 16000 -f s16le`) into a numpy array, which drops the PyAV code path entirely.
3. **Zero scene cuts at the "standard" threshold.** ffmpeg `select='gt(scene,0.3)'` found 0 cuts. The video changes slides with soft transitions, and their scene scores sit around 0.1–0.15. At 0.1 the detector found 7 cuts, each on a narration sentence boundary. The default is now 0.1, and the docs say to use 0.3 for live footage.
4. **The vocabulary prompt silently dropped a sentence.** Putting "Claude Code, MCP, token" in Whisper's `initial_prompt` fixed "Cloud Code" but returned one 26-second segment and skipped 只读，不调用任何工具，要登录的直接跳过 completely. Moving the terms to `hotwords` kept the sentence but added other errors, and the benchmark later showed plain mode is best on `small`. Silent content loss is the worst failure for a teardown tool, because the outline looks complete.
5. **30-second segments ruin hook timing.** With some settings Whisper returns 0–26 s as one segment, so "first 3 seconds" covered three sentences. Fixed by turning on `word_timestamps=True` and re-segmenting at sentence punctuation (and at commas after 3.5 s). The hook now reads exactly 一个 MCP 还没干活，就先吃掉 244 万 token。
6. **numpy types broke JSON.** Word timestamps come back as numpy floats, and a comparison produced `numpy.bool_`, which `json.dumps` rejects. Fixed by casting to `float`.
7. **OCR noise.** The same caption appeared 3–4 times per beat with punctuation variants (一个MCP·还没干活 / 一个MCP，还没干活，). Fixed with normalised de-duplication that also drops fragments of longer lines.
8. **Windows-specific annoyances, not fixed:**
   - Hugging Face warns that symlinks are unsupported, so the cache falls back to copies.
   - The console needs `PYTHONIOENCODING=utf-8` to print Chinese.
   - Each server start sends an HF "revision" HTTP check; set `HF_HUB_OFFLINE=1` after the first download to avoid it.

What the tool caught that a human might miss: OCR read the last frame's
"我拿脚本帮你测 □" as "测口". A missing emoji glyph renders as a box in the shipped video.

## Comparison with Blort's advertised features

| Blort feature | This MVP | Notes |
|---|---|---|
| Transcribe a video | ✅ replicated | faster-whisper, local, zh + en (+ Whisper's other languages), timestamped |
| Visual analysis of the video | ✅ replicated (differently) | frames returned as MCP images and read by Claude; local OCR for on-screen text |
| Hook / structure / pacing breakdown | ✅ replicated | hook (3 s), beats aligned to cuts, CTA candidates, cuts/10 s, chars or words/min, shot lengths |
| LLM writes scripts from what works | ✅ via the client | no server-side LLM: Claude in Claude Code does it (see `examples/video-003/CLAUDE_ANALYSIS.md`) |
| Import from TikTok / Reels / YouTube URL | ❌ deliberately not built | local files only (platform ToS); arguably Blort's biggest convenience |
| Viral video library | ❌ not replicated | needs a curated, continuously refreshed corpus: data + licensing, not code |
| Profile / creator tracking | ❌ not replicated | needs scheduled scraping or platform APIs |
| Social search | ❌ not replicated | same: needs platform data access |
| Ads research | ❌ not replicated | needs ad-library data sources |
| Team seats / workspaces / billing | ❌ not replicated | ordinary SaaS plumbing, not hard but not the experiment |
| Chrome extension (save while scrolling) | ❌ not replicated | |
| Hosted visual canvas | ❌ not replicated | our "canvas" is a Claude Code chat; no persistent board, no drag-and-drop |
| Batch analysis across many videos | ⚠️ partial | the tools are per-file; Claude can loop over a folder, but there is no aggregate "what works across 50 videos" view |
| Music / audio-trend / face-emotion analysis | ❌ not replicated | not attempted |

## Honest read for the article

- **The analysis core is commodity.** Open-source ASR + ffmpeg + a frontier model that can look at images gets you most of the "why does this video work" insight in under an hour, for $0. The structured output is real: beats aligned to the actual slide cuts, hook text, CTA, pacing. The creative write-up in `CLAUDE_ANALYSIS.md` is the kind of thing Blort sells.
- **The moat is sourcing and workflow, not analysis.** Blort's value is pasting a TikTok URL, browsing a library of proven viral videos, tracking competitors, and doing it on a canvas a non-technical creator can use. Each of those needs platform data access or product work. None of it is a one-evening job, and the URL ingest is a ToS problem we chose not to touch.
- **Friction was mostly ecosystem churn, not the problem itself.**
  - The two hardest breaks were version drift (mcp 2.x API, PyAV 19); neither was a logic bug.
  - The quality issues (scene threshold, Whisper segmentation, prompt-induced dropouts) needed a real test video and a ground-truth script to even notice.
- **Who this is for:** a technical creator who already lives in Claude Code. It does not replace Blort for its paying audience: creators and marketers who want a hosted tool with a library.
