# Field Test #007: does Claude Code pick the wrong MCP tool as the tool list grows? (sample phase)

Question: with 3, 10 and 30 MCP tools connected, how often does Claude Code (headless, Sonnet) call the right
tool, a wrong one, or none, and what does the longer tool list cost in tokens and time?

Sample phase: 10 tasks x 3 set sizes x 1 run = 30 graded runs, plus 1 pilot (kept in `pilot/`, not graded).
Results: [`results.md`](results.md), [`results.csv`](results.csv).

## Files

| file | what |
|---|---|
| `build-toolsets.py` | Picks 30 real tool definitions from the repo's audit data and writes `tools.json` (with source server per tool). |
| `tools.json` | The tools. `firstSet` = smallest set that contains it (sets are nested: 3 ⊂ 10 ⊂ 30). `role` = what it is relative to the task families, written before any run. |
| `tasks.json` | 10 prompts, each with the `expected` tool (the only match in the 3-tool set, present in all sets) and pre-registered `equivalent` tools from the bigger sets. Written before any run. |
| `stub-server.mjs` | stdio MCP server. One process per source server (so Claude Code sees real-looking namespaces like `mcp__virustotal__lookup_domain`). Exposes the real name/description/inputSchema, logs every `tools/call` to `stub-calls.jsonl`, returns a canned result. No network. |
| `run.mjs` | Resumable runner. Skips runs whose `meta.json` says `done`. `--only A1:3`, `--limit N`, `--dry-run`. |
| `grade.mjs` | Grades `runs/` into `results.csv` / `results.md`. No API calls. |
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
node field-tests/007-tool-selection/run.mjs        # resumable
node field-tests/007-tool-selection/grade.mjs
node field-tests/007-tool-selection/sanitize.mjs   # before committing
```
