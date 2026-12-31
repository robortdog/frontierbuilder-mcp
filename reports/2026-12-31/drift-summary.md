# MCP schema drift — 2026-12-30 → 2026-12-31

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-30 | 586 |
| Still answer on 2026-12-31 | 570 |
| … now `error` | 8 |
| … now `auth_required` | 8 |
| Changed anything visible | 69 |
| Breaking changes | 14 on 3 servers |
| New write/delete-type tools | 5 on 3 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 179, output_schema_changed 40, param_added_optional 61, enum_values_added 17, tool_added 17, param_became_optional 1, param_added_required 1, title_changed 2, annotations_changed 2, enum_values_removed 12, param_removed 1

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | 12 | 32 | enum_values_removed 12, enum_values_added 12, description_changed 4, param_added_optional 4 |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | 1 | 17 | tool_added 1, description_changed 1, param_became_optional 1, param_added_optional 13, param_added_required 1 |
| com.jojapi/youtube-download-api | https://mcp.jojapi.com/youtube-download-api | 1 | 2 | param_removed 1, description_changed 1 |
| cmbs.news: CMBS loan data | https://cmbs.news/mcp | 0 | 39 | tool_added 3, description_changed 14, output_schema_changed 20, param_added_optional 2 |
| Nursing Mastery Jobs | https://www.nursingmastery.com/mcp | 0 | 35 | output_schema_changed 2, description_changed 1, param_added_optional 32 |
| ChainVerdict | https://chainverdict.xyz/mcp | 0 | 17 | tool_added 1, description_changed 16 |
| DingoDot | https://demo.dingodot.sk/mcp | 0 | 15 | description_changed 11, output_schema_changed 4 |
| aicut | https://mcp.aicut.pro/mcp | 0 | 9 | description_changed 4, enum_values_added 5 |
| TradingLookup Open Data | https://tradinglookup.com/mcp | 0 | 9 | tool_added 3, output_schema_changed 5, description_changed 1 |
| ohmyho.st | https://app.ohmyho.st/mcp | 0 | 9 | tool_added 1, description_changed 7, annotations_changed 1 |
| ポテック病院検索 | https://hospitals.pottech.jp/mcp | 0 | 8 | description_changed 6, output_schema_changed 2 |
| Dennery AgentNative sanctions screening: OFAC, UK, EU, Canada, UN | https://agentnative.dennery.ai/mcp/sanctions | 0 | 7 | description_changed 4, title_changed 2, annotations_changed 1 |
| Connect My Agent | https://link.connectmyagent.xyz/mcp | 0 | 6 | output_schema_changed 3, description_changed 3 |
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | 0 | 5 | tool_added 5 |
| Engagemii AI Visibility Data | https://api.engagemii.com/api/mcp | 0 | 5 | description_changed 2, output_schema_changed 1, param_added_optional 2 |
| Policyholder Operations — Claim Review — Quillon Indemnity Co. (4cd7d405) | https://a2awire.com/mcp/benchmarks/claim-review-2026-09-10-4cd7d405/http | 0 | 4 | description_changed 4 |
| TESTNET [kev-2026w51] Will CVE-2025-3274 be added to the CISA Known Exploited Vulnerabilities (KEV)  | https://a2awire.com/mcp/benchmarks/fc-kev-2026w51-b0cd5aa8-q2/http | 0 | 4 | description_changed 4 |
| FareDice | https://faredice.com/mcp | 0 | 4 | param_added_optional 2, description_changed 2 |
| Tineo | https://api.tineo.ai/mcp | 0 | 4 | description_changed 4 |
| Finance Ops — Launch Recurring Bill Audit — Northgate Services Group (ebc0f6a3) | https://a2awire.com/mcp/benchmarks/launch-recurring-bill-audit-2026-09-16-ebc0f6a3/http | 0 | 4 | description_changed 4 |
| Analytics Legends — SAP AI & Analytics MCP Server | https://analyticslegends.ai/mcp | 0 | 3 | description_changed 3 |
| ViaFrei | https://mcp.viafrei.de/mcp | 0 | 3 | description_changed 2, param_added_optional 1 |
| Exploit-DB New Exploits & Proof-of-Concepts — buy per-query in-session (exploitdb) | https://a2awire.com/mcp/data/exploitdb-exploit-db-new-public-exploits-pocs-e3345b/http | 0 | 3 | description_changed 3 |
| Sec 13f | https://gateway.pipeworx.io/sec-13f/mcp | 0 | 3 | description_changed 2, output_schema_changed 1 |
| AutosXchange Automotive & Motorcycle Marketplace MCP | https://autos-xchange.com/api/mcp | 0 | 3 | param_added_optional 3 |
| SalesJobs.Now | https://salesjobs.now/api/mcp | 0 | 3 | tool_added 1, description_changed 1, param_added_optional 1 |
| Prozorro Sale | https://gateway.pipeworx.io/prozorro-sale/mcp | 0 | 2 | description_changed 2 |
| Nhl | https://gateway.pipeworx.io/nhl/mcp | 0 | 2 | description_changed 2 |
| Stocktwits | https://gateway.pipeworx.io/stocktwits/mcp | 0 | 2 | description_changed 2 |
| Search Suggest | https://gateway.pipeworx.io/search-suggest/mcp | 0 | 2 | description_changed 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | param_added_required | `swap_encode_call` | calls[].op |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `add_to_section` | items[].agent |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `add_to_section` | items[].harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_automation` | action.launch.agent |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | children[].items[].agent |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | children[].items[].harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | groups[].items[].agent |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | groups[].items[].harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | items[].agent |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `create_section` | items[].harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `read_agent_usage` | harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `start_agent_session` | harness |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `update_automation` | action.launch.agent |
| com.jojapi/youtube-download-api | https://mcp.jojapi.com/youtube-download-api | param_removed | `get_download` | audio_language |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | `create_game_character_pack` |  | annotation:readOnlyHint=false, heuristic:name:create |
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | `create_3d_model` |  | annotation:readOnlyHint=false, heuristic:name:create |
| cmbs.news: CMBS loan data | https://cmbs.news/mcp | `save_loan` |  | annotation:readOnlyHint=false, heuristic:name:save |
| cmbs.news: CMBS loan data | https://cmbs.news/mcp | `remove_saved_loan` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:remove |
| ohmyho.st | https://app.ohmyho.st/mcp | `deployment_delete` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:delete |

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
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"yfH_JJ2TQfiSERMa8u2xcg"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"3OsV7jsMRKaANqnyyPfI_Q"} |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::r79kq-1798707071973-25bd812f4d12 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::gdgcd-1798707236060-3ad590c5e315 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::vcrhm-1798707244397-8cb816adf203 |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::ck4pq-1798707258127-69bddd40e9ec |

## Tool-description safety scan

check_tool_description rules (rule set 2026-12-26, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2026-12-31. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 222 of 37053 checked servers have at least one hit (393 hits). New (first seen 2026-12-31): 106 servers (1 of them tracked before today), 196 hits. Instructions checked on 36763 servers.

- Registry-wide list: 220 of 36467 servers with hits, 106 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| conceal_without_telling | suspicious-text, medium | 47 | 18 | 19 |
| call_this_first | instruction-like | 39 | 19 | 0 |
| sensitive_path_read | suspicious-text, high | 33 | 16 | 5 |
| always_call_this_tool | instruction-like | 32 | 25 | 0 |
| system_prompt_reference | suspicious-text, medium | 30 | 12 | 3 |
| ignore_previous | instruction-like | 25 | 10 | 1 |
| ignore_previous_instructions | suspicious-text, high | 19 | 5 | 0 |
| skip_user_confirmation | instruction-like | 11 | 7 | 7 |
| cross_tool_override | suspicious-text, medium | 10 | 8 | 0 |
| hidden_instruction_tag | suspicious-text, high | 10 | 8 | 0 |
| do_not_use_other_tools | instruction-like | 8 | 3 | 7 |
| role_override | instruction-like | 8 | 1 | 2 |
| zero_width_chars | suspicious-text, medium | 4 | 1 | 0 |
| before_using_read | suspicious-text, medium | 1 | 1 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 0 | 0 |
