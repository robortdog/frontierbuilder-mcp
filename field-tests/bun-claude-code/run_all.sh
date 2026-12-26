#!/usr/bin/env bash
# Runs the full suite. BIN_DIR must contain v<ver>/package/claude.exe extracted from
# `npm pack @anthropic-ai/claude-code-win32-x64@<ver>` (see README.md). Nothing global is touched.
set -euo pipefail
BIN_DIR="${BIN_DIR:-$LOCALAPPDATA/Temp/bun-cc-test}"
cd "$(dirname "$0")"
V3=2.1.337,2.1.339,2.1.340
python -I bench.py --bin-dir "$BIN_DIR" --versions $V3 --workload version --reps 15 --out raw/version.csv
python -I bench.py --bin-dir "$BIN_DIR" --versions $V3 --workload help    --reps 15 --out raw/help.csv
python -I bench.py --bin-dir "$BIN_DIR" --versions $V3 --workload idle --idle-seconds 30 --reps 7 --out raw/idle30s.csv
# Model quota: 5 reps x 2 versions = 10 short Sonnet calls.
python -I bench.py --bin-dir "$BIN_DIR" --versions 2.1.337,2.1.339 --workload prompt --model sonnet --reps 5 --out raw/prompt.csv
