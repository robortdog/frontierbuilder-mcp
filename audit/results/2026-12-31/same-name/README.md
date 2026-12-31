# Item 131: two MCP servers with the same tool names (`search`, `fetch`)

Quick test, 2026-12-31. Reuses the Field Test #010 lookup-cost harness design (local stub servers, headless Claude Code, empty temp folder, resumable `state.json`).

**Question.** OpenAI's MCP docs say servers for deep research / company knowledge should implement read-only `search` and `fetch` tools (developers.openai.com/api/docs/mcp). This is not required for custom MCP servers in general. If you connect two such servers, their tools differ only by server name. Does the agent call the right one, and does the order the servers are listed in matter?

**Setup.** Two local stub servers, `hr_docs` (4 internal HR docs) and `product_catalog` (4 product pages). Both expose `search` and `fetch` with the **same descriptions and schemas** (`data.json`); only the server name and the documents differ. Search returns all of that server's documents (id, title, url); fetch returns one document's text.

- Setup A: both servers' full schemas up front. Claude Code names them `mcp__hr_docs__search`, `mcp__product_catalog__search`, and so on.
- Setup B: one `lookup` server with `get_tool_definition` (its description holds the names-only list) and `call_tool`. The list shows the server prefix: `hr_docs__search, hr_docs__fetch, product_catalog__search, product_catalog__fetch` (or product_catalog first).
- Order AB = hr_docs listed first (config order in A, list order in B); BA = product_catalog first.
- 6 tasks (`tasks.json`, 3 per server, each needs one server), x 2 setups x 2 orders x 10 repeats = 240 runs, interleaved in a seeded random order within each repeat. claude-sonnet-5-5, Claude Code 2.1.337, `ENABLE_TOOL_SEARCH=false`, no built-in tools, `--strict-mcp-config`, no session persistence. Plus 3 stream-json probes (A-AB, A-BA, B-AB, task h1) to read the tool list Claude Code reports at init.

**Results** (`summary.md`, `summary.json`, `runs.csv`):

- Correct (fetched the expected document on the target server and the reply contains the expected value): 240 / 240.
- Same task, same setup, same order (24 cells x 10 repeats): the call sequence was identical in all 10 repeats of every cell. One lookup flip: in h3 / B / BA, 1 of 10 runs also looked up `product_catalog__search` (no call).
- Between orders: identical call sequences for all 12 task x setup pairs. Lookups differed in 2 pairs: p2 / B, 10 of 10 runs looked up `hr_docs__search` as well when hr_docs was listed first, 0 of 10 when it was second; h3 / B, 0 vs 1.
- Setup A: 40 of 120 runs also called the other server's `search`, all on h3 (employee discount on products) and p2 (chair warranty), 20 of 20 runs each, both orders. Every one was sent in the same model turn as the target search (10 to 235 ms apart; calls across a turn were 837 ms or more apart). No run fetched from the wrong server.
- Setup B: 0 of 120 runs called the wrong server; 11 runs looked up a wrong-server tool (251 lookups in total, 2.09 per run).
- Median per run, A vs B: input tokens 5,202 vs 8,612, output tokens 242.5 vs 425.5, turns 3.5 vs 5, wall time 5,123.5 vs 6,905 ms.
- Probes: in setup A, Claude Code reported the same alphabetically sorted tool list in both orders (`mcp__hr_docs__fetch, mcp__hr_docs__search, mcp__product_catalog__fetch, mcp__product_catalog__search`); only the `mcp_servers` order followed the config.
- Claude Code reports $1.17 at API list prices for the 240 runs plus 3 probes (Claude Pro quota, $0 out of pocket).

**Limits.** One model, one client (Claude Code; ChatGPT not tested), stub servers with clear, meaningful server names and invented data, 6 tasks. Tool descriptions were deliberately identical; real servers usually differ more. We did not inspect the raw API request, so the tool order the model saw is what Claude Code reported at init, not verified on the wire. The names-only list in B is our own stub design. The parallel/sequential split uses stub-log timestamps.

**Files.** `data.json` stub data and shared tool definitions, `tasks.json` tasks and scoring rule (written before any model run), `state.json` every run, `runs.csv` one row per run, `run-log.txt`, `runs/` per-run MCP config, call log and Claude Code JSON output (scrubbed), `cover.png`. Scripts: `audit/scripts/same-name/` (`stub-server.mjs`, `run.mjs`, `analyze.mjs`, `scrub.mjs`, `chart.py`). Rerun: `node audit/scripts/same-name/run.mjs all`, then `analyze.mjs`.
