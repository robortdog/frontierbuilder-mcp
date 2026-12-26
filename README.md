# drift-data

Data branch for the daily MCP Schema Drift Radar (`.github/workflows/mcp-drift.yml` on `main`). Written by the workflow; do not edit by hand.

- `latest/drift.json`: newest report (stable URL: https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/latest/drift.json)
- `latest/timeline.json`: every run's headline numbers and per-server change events
- `latest/meta.json`, `latest/drift-summary.md`
- `reports/<run>/`: drift.json, drift-summary.md, alerts.json per run
- `index/<run>.json`: hash index (url -> status, sha256 of the canonical tool list, last answering state)
- `objects/<sha256>.json.gz`: one per distinct tool list (only new ones are added each day)

The first run (`2026-12-26`) is the week-1 report: metrics-only diff against the 2026-12-19 scan. Later runs are full snapshot-to-snapshot diffs against the previous run. Every finding is a signal, not an accusation.
