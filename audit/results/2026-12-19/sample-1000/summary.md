# MCP Registry remote-server audit — 2026-12-19

> Scope: fixed-seed random sample (seed 20261219) of 1000 unique remote URLs. 1000 of 69294 unique remote URLs.

Read-only scan: each server received only `initialize`, `notifications/initialized` and `tools/list`. User-Agent `frontierbuilder-mcp-audit/0.1`, 10 s timeout, concurrency 5, at most 1 retry. Runtime: 8.1 min.

Token method: `o200k_base (gpt-tokenizer)` over the JSON of `[{name, description, inputSchema}]` (what a client injects); `chars/4` is also stored in results.json.

## Totals

| | count |
|---|---:|
| Servers in registry (latest versions) | 98659 |
| With a remote endpoint (streamable-http/sse) | 70691 |
| Unique remote URLs probed (after dedupe) | 1000 |
| Reachable without auth (tools/list OK) | 589 |
| auth_required (401/403/OAuth) | 320 |
| unreachable (DNS/timeout/connection) | 42 |
| error (HTTP/protocol) | 49 |
| skipped (templated URL / private host) | 0 |
| Transport of probed URLs | streamable-http 994, sse 6 |

## Reference: our own server

| server | tools | tokens | friendliness | annotations (ro/destr/openWorld) | write-looking | suspicious (h/m/l) | grade |
|---|---:|---:|---:|---|---:|---|---|
| https://mcp.frontierbuilder.ai/mcp | 3 | 542 | 100 | 100% / 100% / 100% | 0 | 0/0/0 | A (100) |

## Distributions (reachable servers)

- Grades: A: 346 · B: 135 · C: 56 · D: 51 · F: 1 · ungraded (0 tools): 0
- Tool count: 0: 0 · 1-5: 217 · 6-10: 178 · 11-20: 95 · 21-50: 77 · 51+: 22 (median 7, total tools 25056)
- Tokens per server: p50 1517 · p90 7427 · max 2442404 · total 4583402
- LLM-friendliness score: p10 63 · p50 83.7 · p90 95 · mean 81.3
- Grade points: p50 87.8 · mean 82.2

## Top 10 heaviest by tool-list tokens

| # | server | tools | tokens | chars/4 | heaviest tool | grade |
|---:|---|---:|---:|---:|---|---|
| 1 | QONAV (`com.qonav/catalog`) | 17116 | 2442404 | 2215144 | resolve_task (808) | C |
| 2 | aicut (`pro.aicut/aicut`) | 118 | 49626 | 51178 | generate_story_video (2011) | B |
| 3 | Kellian (`app.kellian/kellian`) | 126 | 44748 | 44282 | kellian_publish_market_surface (2397) | B |
| 4 | ohmyho.st (`io.github.amerged-org/ohmyhost-mcp`) | 219 | 43765 | 44222 | database_schedule_set (1079) | B |
| 5 | Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps (`com.itsha/mcp`) | 89 | 43432 | 46615 | create_tool (5051) | B |
| 6 | uk.firstmention.api/automaton (`uk.firstmention.api/automaton`) | 274 | 38570 | 36686 | txpreflight__allowance (247) | F |
| 7 | Tineo (`ai.tineo/tineo`) | 114 | 34388 | 39462 | cruise_update (2422) | A |
| 8 | TaScan (`io.github.snowbikemike/tascan-mcp`) | 142 | 32361 | 35278 | tascan_create_cycle (2230) | B |
| 9 | Talk2Geo (`io.github.PascalSun/talk2geo`) | 134 | 29486 | 30383 | qgis_add_layer (976) | B |
| 10 | Policyholder Operations — Claim Review — Quillon Indemnity Co. (4cd7d405) (`com.a2awire/benchmark-claim-review-2026-09-10-4cd7d405`) | 58 | 26717 | 28188 | register (2642) | B |

## Annotation coverage

| hint | servers with ≥1 tool annotated | tools annotated (of 25056) | tools annotated, excl. largest server (of 7940) |
|---|---:|---:|---:|
| readOnlyHint | 449 (76.2%) | 22661 (90.4%) | 5562 (70.1%) |
| destructiveHint | 380 (64.5%) | 15893 (63.4%) | 4494 (56.6%) |
| openWorldHint | 406 (68.9%) | 22134 (88.3%) | 5035 (63.4%) |
| anyAnnotation | 449 (76.2%) | 22696 (90.6%) | 5597 (70.5%) |

Largest server `com.qonav/catalog` has 17116 of 25056 tools (68.3%); figures marked "excl. largest" leave it out.

- Write-looking tools: 6705 of 25056 (26.8%), of which destructive-looking 200, exec-style (run/execute/eval) 5766. Excl. largest: 1022 of 7940 (12.9%).
- Write-looking tools without `destructiveHint` (and not marked read-only): 227 on 89 servers; excl. largest 224 (21.9% of write-looking).
- Write-looking names marked `readOnlyHint: true`: 71. Reported for review only: a 30-tool spot check found the server's hint right in nearly all cases (link builders, drafts, unsigned transactions).
- Servers exposing ≥1 write-looking tool: 227 of 589.

## Most common issues

Server-level flags (servers affected):

- `no_annotations`: 140
- `write_tools_without_destructiveHint`: 89
- `write_tools_marked_readOnly`: 50
- `heavy_tools_payload`: 37
- `many_tools`: 31
- `low_llm_friendliness`: 2
- `suspicious:system_prompt_reference`: 1

Tool-level friendliness issues (all 25056 tools · excl. largest server · median share per server):

- `no_when_to_use`: 21669 (86.5%) · 4557 (57.4%) · median 57.1%
- `required_not_declared`: 13860 (55.3%) · 2456 (30.9%) · median 12.5%
- `param_missing_description`: 13357 (53.3%) · 1926 (24.3%) · median 0%
- `params_lack_examples_or_constraints`: 2957 (11.8%) · 2948 (37.1%) · median 14.3%
- `overlong_description`: 233 (0.9%) · 233 (2.9%) · median 0%
- `short_description`: 10 (0%) · 10 (0.1%) · median 0%

## Suspicious patterns (signals for human review, not verdicts)

| pattern | severity | servers | hits |
|---|---|---:|---:|
| url_in_description | low | 123 | 631 |
| very_long_description | low | 58 | 119 |
| sensitive_path_mention | low | 1 | 1 |
| system_prompt_reference | medium | 1 | 8 |

High/medium hits (first 40):

- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `search_diamonds` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `search_engagement_rings` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `search_jewelry` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `search_knowledge_base` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `read_article` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `get_company_info` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `create_checkout_link` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”
- **system_prompt_reference** (medium) — `com.adadiamonds/ada-diamonds` / `request_consultation` [param:llm_model]: “e assistant) are running as, taken from your system prompt or environment (e.g. "claude-opus-4-8",”

## Failure reasons (top 15)

- 290 × auth_required: initialize: HTTP 401 + WWW-Authenticate
- 34 × unreachable: dns: ENOTFOUND
- 19 × auth_required: initialize: HTTP 401
- 7 × auth_required: initialize: HTTP 403
- 6 × error: initialize: HTTP 404 {"type":"<url> N: Cloudflare Error","status":404,
- 5 × error: initialize: HTTP 402 {"error": {"code": "402", "message": "Payment req
- 4 × error: initialize: HTTP 404 {"status":"error","code":404,"message":"Applicati
- 4 × unreachable: timeout
- 3 × auth_required: tools/list: HTTP 401 + WWW-Authenticate
- 2 × error: initialize: HTTP 404
- 2 × error: initialize: HTTP 400 {"jsonrpc":"2.0","id":1,"error":{"code":-N,"messa
- 2 × error: initialize: HTTP 502 <html> <head><title>502 Bad Gateway</title></head
- 2 × error: initialize: HTTP 404 404 page not found
- 1 × error: initialize: HTTP 429  <!doctype html> <!--[if lt IE 7]> <html class="n
- 1 × error: initialize: HTTP 404 {"error": {"code": "404", "message": "The deploym

## Rubrics

LLM-friendliness (per tool, 0-100; server = mean): descPresent 25, descLength 10, whenToUse 15, requiredDeclared 15, paramDescriptions 20, paramConstraints 15. See `audit/src/checks.ts` for exact definitions.

Overall grade (100 pts): friendliness 40, annotations 20, writeSafety 15, tokens 10, suspicious 15. Token bands: ≤2500→10, ≤5000→8, ≤10000→6, ≤20000→3, ≤40000→1, else 0. Suspicious: none(med/high)→15, medium only→7, any high→0 and grade capped at D. Tool list over 100000 tokens caps the grade at C. Letters: A≥85, B≥70, C≥55, D≥40, else F.

Write-looking detection is a name/description verb heuristic (leading verb after an optional namespace token; read verbs like get/list/search win). It over-counts nouns that are also verbs (e.g. `book_summary`) and misses tools with generic names.
