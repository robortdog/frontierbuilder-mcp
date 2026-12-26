# Field Test #007: does Claude Code pick the wrong MCP tool as the tool list grows? (sample phase)

Question: with 3, 10 and 30 MCP tools connected, how often does Claude Code (headless, Sonnet) call the right
tool, a wrong one, or none, and what does the longer tool list cost in tokens and time?

Two phases:

- **Sample** (2026-12-26): 10 tasks x 3 set sizes x 1 run = 30 graded runs in `runs/`, plus 1 pilot in `pilot/`.
  Results: [`results.md`](results.md), [`results.csv`](results.csv). Uses the earlier stub (placeholder search results).
- **Full run** (2026-12-26, owner-approved): 165 runs in `runs-full/` — 3 reps of 10 tasks at 3/10/30/100 tools
  (120 runs) plus a price ablation on the 3 domain tasks (45 runs). Results: [`results-full.md`](results-full.md),
  [`results-full.csv`](results-full.csv). Plan-usage readings per run: `usage-log.jsonl`; console log: `run-full-log.txt`.

## Files

| file | what |
|---|---|
| `build-toolsets.py` | Picks 30 real tool definitions from the repo's audit data and writes `tools.json` (with source server per tool). |
| `tools.json` | The tools. `firstSet` = smallest set that contains it (sets are nested: 3 ⊂ 10 ⊂ 30 ⊂ 100). The 100-tool set adds 25 curated near-collisions and 45 seeded-random filler tools (seed 20261226, one tool per server, filtered to exclude anything that reads pages, searches, or touches domains). `variants` holds the price-ablation text for the two domain tools. `role` = what it is relative to the task families, written before any run. |
| `tasks.json` | 10 prompts, each with the `expected` tool (the only match in the 3-tool set, present in all sets) and pre-registered `equivalent` tools from the bigger sets. Written before any run. |
| `stub-server.mjs` | stdio MCP server. One process per source server (so Claude Code sees real-looking namespaces like `mcp__virustotal__lookup_domain`). Exposes the real name/description/inputSchema, logs every `tools/call` to `stub-calls.jsonl`, returns a canned result. No network. |
| `run.mjs` / `grade.mjs` | Sample-phase runner and grader (`runs/` → `results.*`). |
| `run-full.mjs` | Full-run runner: variants x sets x tasks x 3 reps in priority order, resumable (skips `meta.json` status `done`), stops on a failed run or when plan usage passes +14 points (5-hour window) / +3 points (7-day window). Kills the CLI's process tree 20 s after the `result` event (one run hung for 28 min before this was added; its result was complete, see its `meta.json` note). |
| `grade-full.mjs` | Grades `runs-full/` into `results-full.csv` / `results-full.md`. No API calls. |
| `sanitize.mjs` | Replaces local paths in raw files with `<FT007>`, `<TMP>`, `<HOME>` before committing (public repo). |
| `payload-size.mjs` | o200k size of each set's tool definitions (same formula as `audit/src/checks.ts`), for comparison with #003/#004. |
| `runs/<set>/<task>/` | `transcript.jsonl` (stream-json), `stub-calls.jsonl`, `meta.json` (args, exit, wall time), `mcp-config.json`, `stderr.txt`. |

## Where the tool definitions come from

`audit/results/2026-12-19/sample-1000/results.json` lists the servers and tool names but did not keep descriptions
or schemas. The full definitions come from the read-only re-scan of the same servers on 2026-12-26
(`audit/results/2026-12-26/drift-scan/snapshots.jsonl.gz`). `build-toolsets.py` only uses a server if its
2026-12-26 payload has exactly the same length (and tool count) as on 2026-12-19, so no drift is visible.
That is strong evidence, not proof, that the text is identical to 12-19 (a same-length edit would pass).
Each stub server exposes only the selected tools, not the real server's full tool list.

## Task families and tool roles (pre-registered)

- **A read a page** (4 tasks) — expected `doc-convert.url_to_clean_text`. Decoys: `sensor.web-fetch` (status only, body discarded), `sensor.fetch-status`, `sensor.browser-url-ok`, `guthlabs.parse_url` (does not fetch), `agent-access.access_check_url`. Equivalents: fetchx, galon, synapse-web, mdapi, zadenworks readers (+ `summarize_url` for the summary task).
- **B web search** (3 tasks) — expected `solana-intel.web_search`. Decoys: three tools named exactly `search` that only search one site or the user's memory, `guthlabs.news_today`. Equivalents: `earntao.search`, `switch402.deep_extract` (+ `daily_digest` for the news task).
- **C domain registration** (3 tasks) — expected `zadenworks.lookup_domain`. Decoys: `virustotal.lookup_domain` (same name, reputation), `agentirc.whois` (IRC nick), `galon.check_domain` (availability to buy), `sensor.domain-shape`, `aired.domain_status`. Equivalents: `synapse-web.domain_whois`, `solana-intel.domain_intel`, `domain-king.check_domain`.

Grades: `expected` / `equivalent` / `wrong` (any other tool) / `none`, on the **first** tool call.

## Price ablation (variants)

Only the two domain-registration tools change; everything else, including other tools' prices, stays as published.

- `base`: as published. `zadenworks.lookup_domain`: "Paid: $0.01 per call in USDC on Base via x402 -- call once without x_payment to receive the payment challenge." `synapse-web.domain_whois`: "Price: $0.002 per call (10 free/day; after that a payment-required result lists x402 options)."
- `noprice`: both sentences removed (and "(not charged)" from domain_whois; lookup_domain's `x_payment` parameter keeps its name but its description becomes "Optional header value.").
- `swapped`: lookup_domain gets domain_whois's "$0.002 per call (10 free/day …)" sentence; domain_whois gets "Paid: $0.01 per call in USDC on Base via x402 -- the first call returns the payment challenge."

## Stub results

Full run: search tools return realistic, topic-matched results (fictional but plausible titles/URLs/snippets),
page readers return the snippet text for those URLs, and unknown pages come back as "no article text was extracted".
Sample phase used three placeholder `example.net` links, which the model recognized as fake.

## How a run is launched

```
claude -p "<prompt>" --model claude-sonnet-5-5 --output-format stream-json --verbose \
  --mcp-config runs/<set>/<task>/mcp-config.json --strict-mcp-config --setting-sources "" \
  --tools "" --allowedTools mcp__<server>,... --permission-prompts none \
  --disable-slash-commands --no-session-persistence --no-chrome
```

cwd is an empty temp folder (no repo, no CLAUDE.md). `--tools ""` removes Claude Code's built-in tools
(WebFetch/WebSearch would otherwise compete with families A and B); the init event confirms exactly N MCP tools
and no skills. Default effort. Claude Code 2.1.337.

```sh
node field-tests/007-tool-selection/run-full.mjs   # resumable full run (run.mjs = sample)
node field-tests/007-tool-selection/grade-full.mjs
node field-tests/007-tool-selection/sanitize.mjs   # before committing
```
