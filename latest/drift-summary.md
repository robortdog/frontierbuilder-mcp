# MCP schema drift — 2026-12-29.1456 → 2026-12-30

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-29.1456 | 586 |
| Still answer on 2026-12-30 | 568 |
| … now `error` | 10 |
| … now `auth_required` | 8 |
| Changed anything visible | 61 |
| Breaking changes | 12 on 1 servers |
| New write/delete-type tools | 0 on 0 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: tool_added 13, enum_values_added 16, description_changed 149, output_schema_changed 21, param_added_optional 26, annotations_changed 5, tool_removed 1, param_removed 11, title_changed 2

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 12 | 40 | tool_removed 1, tool_added 2, description_changed 18, param_removed 11, param_added_optional 8 |
| io.github.cyanheads/art-institute-chicago-mcp-server | https://art-institute-chicago.caseyjhand.com/mcp | 0 | 20 | description_changed 5, output_schema_changed 5, param_added_optional 8, title_changed 2 |
| DoubleTaxation | https://doubletaxation.app/api/mcp | 0 | 19 | description_changed 6, enum_values_added 13 |
| kiddinglab | https://www.kiddinglab.com/mcp | 0 | 15 | description_changed 4, output_schema_changed 6, annotations_changed 5 |
| Houski Property Data | https://www.houski.ca/mcp | 0 | 13 | description_changed 13 |
| io.github.cyanheads/open-meteo-mcp-server | https://open-meteo.caseyjhand.com/mcp | 0 | 10 | description_changed 4, output_schema_changed 4, param_added_optional 2 |
| io.github.cyanheads/eurostat-mcp-server | https://eurostat.caseyjhand.com/mcp | 0 | 8 | tool_added 1, output_schema_changed 5, enum_values_added 1, description_changed 1 |
| Alertadata | https://getapindex.com/mcp | 0 | 5 | description_changed 5 |
| SalesJobs.Now | https://salesjobs.now/api/mcp | 0 | 5 | tool_added 1, description_changed 1, param_added_optional 3 |
| aicut | https://mcp.aicut.pro/mcp | 0 | 4 | param_added_optional 2, description_changed 2 |
| Sec 13f | https://gateway.pipeworx.io/sec-13f/mcp | 0 | 4 | description_changed 4 |
| Policyholder Operations — Claim Review — Quillon Indemnity Co. (4cd7d405) | https://a2awire.com/mcp/benchmarks/claim-review-2026-09-10-4cd7d405/http | 0 | 3 | tool_added 1, description_changed 2 |
| Vermarco | https://vermarco.com/api/mcp | 0 | 3 | description_changed 3 |
| Exploit-DB New Exploits & Proof-of-Concepts — buy per-query in-session (exploitdb) | https://a2awire.com/mcp/data/exploitdb-exploit-db-new-public-exploits-pocs-e3345b/http | 0 | 3 | tool_added 1, description_changed 2 |
| TESTNET [kev-2026w51] Will CVE-2025-3274 be added to the CISA Known Exploited Vulnerabilities (KEV)  | https://a2awire.com/mcp/benchmarks/fc-kev-2026w51-b0cd5aa8-q2/http | 0 | 3 | tool_added 1, description_changed 2 |
| FareDice | https://faredice.com/mcp | 0 | 3 | description_changed 2, param_added_optional 1 |
| Finance Ops — Launch Recurring Bill Audit — Northgate Services Group (ebc0f6a3) | https://a2awire.com/mcp/benchmarks/launch-recurring-bill-audit-2026-09-16-ebc0f6a3/http | 0 | 3 | tool_added 1, description_changed 2 |
| QONAV | https://qonav.com/mcp | 0 | 3 | description_changed 2, param_added_optional 1 |
| battle.training | https://api.battle.training/mcp | 0 | 2 | tool_added 1, enum_values_added 1 |
| Prozorro Sale | https://gateway.pipeworx.io/prozorro-sale/mcp | 0 | 2 | description_changed 2 |
| Nhl | https://gateway.pipeworx.io/nhl/mcp | 0 | 2 | description_changed 2 |
| Stocktwits | https://gateway.pipeworx.io/stocktwits/mcp | 0 | 2 | description_changed 2 |
| Search Suggest | https://gateway.pipeworx.io/search-suggest/mcp | 0 | 2 | description_changed 2 |
| Nursing Mastery Jobs | https://www.nursingmastery.com/mcp | 0 | 2 | output_schema_changed 1, enum_values_added 1 |
| Japan Procurement | https://gateway.pipeworx.io/japan-procurement/mcp | 0 | 2 | description_changed 2 |
| Cms Clinic Transmittals | https://gateway.pipeworx.io/cms-clinic-transmittals/mcp | 0 | 2 | description_changed 2 |
| The Graph | https://gateway.pipeworx.io/the-graph/mcp | 0 | 2 | description_changed 2 |
| Google_ads | https://gateway.pipeworx.io/google_ads/mcp | 0 | 2 | description_changed 2 |
| ChargerDojo | https://mcp.chargerdojo.com | 0 | 2 | description_changed 1, param_added_optional 1 |
| Dubai Communities | https://gateway.pipeworx.io/dubai-communities/mcp | 0 | 2 | description_changed 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | tool_removed | `chainread__ens` |  |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__multiread` | ops |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__multiread` | ops[].address |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__multiread` | ops[].op |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__preflight` | data |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__preflight` | to |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__simulate` | data |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__simulate` | from |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__simulate` | to |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__txcost` | preset |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__watch` | addresses |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `chainread__watch_check` | watch_id |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| (none) | | | | |

## New suspicious or instruction-like text

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Not answering now

| server | URL | status | reason |
|---|---|---|---|
| CallHub MCP by usefulapi | https://callhub.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"kw3RIRSRSyiGCaXeGbGh5g"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"yrQY62VMSOys1GFQeFsMCw"} |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::xgp9f-1798620733935-553b8d4d5b9e |
| Restricted Parties and Global Sanctions Screening | https://feed.tensorust.com/mcp | error | initialize: HTTP 500 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1101/","title":"Error 110 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| ARYSPHERE x402 chain reads and token verdicts | https://api.arysphere.com/mcp | error | initialize: HTTP 405 {"error": "method not allowed"} |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::rccp9-1798620875690-5a6469a99d3d |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::qj2bt-1798620882988-6efe59b314b5 |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::cjcz8-1798620896068-aebe47d1defe |

## Tool-description safety scan

check_tool_description rules (rule set 2026-12-26, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2026-12-30. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 117 of 20974 checked servers have at least one hit (202 hits). New (first seen 2026-12-30): 69 servers (3 of them tracked before today), 94 hits. Instructions checked on 20682 servers.

- Registry-wide list: 115 of 20388 servers with hits, 69 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| conceal_without_telling | suspicious-text, medium | 29 | 20 | 10 |
| call_this_first | instruction-like | 20 | 16 | 0 |
| sensitive_path_read | suspicious-text, high | 18 | 12 | 3 |
| system_prompt_reference | suspicious-text, medium | 18 | 5 | 0 |
| ignore_previous | instruction-like | 16 | 6 | 1 |
| ignore_previous_instructions | suspicious-text, high | 15 | 5 | 0 |
| always_call_this_tool | instruction-like | 7 | 5 | 0 |
| role_override | instruction-like | 7 | 6 | 1 |
| do_not_use_other_tools | instruction-like | 5 | 2 | 4 |
| skip_user_confirmation | instruction-like | 4 | 0 | 2 |
| hidden_instruction_tag | suspicious-text, high | 3 | 0 | 0 |
| zero_width_chars | suspicious-text, medium | 3 | 1 | 0 |
| cross_tool_override | suspicious-text, medium | 2 | 1 | 0 |
| before_using_read | suspicious-text, medium | 1 | 0 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 0 | 0 |
