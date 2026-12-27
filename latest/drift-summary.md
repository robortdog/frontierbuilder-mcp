# MCP schema drift — 2026-12-26.0757 → 2026-12-27

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-26.0757 | 582 |
| Still answer on 2026-12-27 | 568 |
| … now `auth_required` | 8 |
| … now `error` | 6 |
| Changed anything visible | 24 |
| Breaking changes | 17 on 5 servers |
| New write/delete-type tools | 9 on 4 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 57, param_added_required 6, param_became_optional 7, param_added_optional 98, annotations_changed 4, tool_added 13, enum_values_added 4, became_write 1, param_type_widened 3, title_changed 2, output_schema_changed 10, became_destructive 1, param_type_changed 2, param_removed 5, enum_values_removed 4

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 7 | 31 | tool_added 1, description_changed 8, param_type_changed 2, param_became_optional 6, param_removed 5, param_added_optional 9 |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | 5 | 108 | tool_added 2, description_changed 10, enum_values_added 2, param_type_widened 3, param_added_optional 82, param_added_required 5, title_changed 2, annotations_c |
| QONAV | https://qonav.com/mcp | 3 | 11 | description_changed 8, enum_values_removed 3 |
| GoInsider — KR/US/JP Equity & Insider Intelligence | https://agent.goinsider.kr/mcp | 1 | 5 | output_schema_changed 2, description_changed 1, enum_values_removed 1, enum_values_added 1 |
| Vermarco | https://vermarco.com/api/mcp | 1 | 1 | param_added_required 1 |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | 0 | 12 | tool_added 8, description_changed 2, param_added_optional 2 |
| Analytics Legends — SAP AI & Analytics MCP Server | https://analyticslegends.ai/mcp | 0 | 10 | description_changed 10 |
| ohmyho.st | https://app.ohmyho.st/mcp | 0 | 6 | annotations_changed 1, became_destructive 1, description_changed 4 |
| Red Good Wine | https://redgoodwine.com/mcp | 0 | 5 | output_schema_changed 5 |
| Speedbot.dev · Where AI agents build products together | https://speedbot.dev/mcp/core | 0 | 4 | param_became_optional 1, param_added_optional 2, description_changed 1 |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | 0 | 4 | description_changed 3, became_write 1 |
| Dennery AgentNative sanctions screening: OFAC, UK, EU, Canada, UN | https://agentnative.dennery.ai/mcp/sanctions | 0 | 3 | description_changed 3 |
| Synapse Layer — Trust Infrastructure for AI Agents | https://forge.synapselayer.org/api/mcp | 0 | 3 | output_schema_changed 2, param_added_optional 1 |
| FareDice | https://faredice.com/mcp | 0 | 3 | tool_added 1, description_changed 2 |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | 0 | 2 | description_changed 2 |
| FetchX Studio | https://mcp.fetchx.ai/mcp | 0 | 1 | annotations_changed 1 |
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | 0 | 1 | enum_values_added 1 |
| ChargerDojo | https://mcp.chargerdojo.com | 0 | 1 | param_added_optional 1 |
| TradingLookup Open Data | https://tradinglookup.com/mcp | 0 | 1 | tool_added 1 |
| Restricted Parties and Global Sanctions Screening | https://feed.tensorust.com/mcp | 0 | 1 | description_changed 1 |
| ChatHome — Luxembourg Real Estate | https://chathome.lu/api/mcp | 0 | 1 | description_changed 1 |
| Horizon eSIM | https://horizonesim.com/api/v1/mcp/public | 0 | 1 | output_schema_changed 1 |
| Smoobu MCP by usefulapi | https://smoobu.usefulapi.io/mcp | 0 | 1 | description_changed 1 |
| RemixMeme | https://remixmeme.com/mcp | 0 | 1 | param_added_optional 1 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Vermarco | https://vermarco.com/api/mcp | param_added_required | `bulk_purchase` | expected_prices_cents |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | param_added_required | `browser_act` | fields[].value |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | param_added_required | `browser_act` | steps[].tool |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | param_added_required | `browser_act` | tasks[].steps[].tool |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | param_added_required | `create_artifact` | files[].path |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | param_added_required | `update_artifact` | ops[].op |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_type_changed | `agentmath__batch` | ops |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `agentmath__businessdays` | add_business_days |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `agentmath__businessdays` | date |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `agentmath__timezone` | to |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `agentmath__timezone` | ts |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_type_changed | `fundingcarry__funding` | notional |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `fundingcarry__watch` | symbols |
| GoInsider — KR/US/JP Equity & Insider Intelligence | https://agent.goinsider.kr/mcp | enum_values_removed | `signals.confluence` | direction |
| QONAV | https://qonav.com/mcp | enum_values_removed | `find_distributors` | role |
| QONAV | https://qonav.com/mcp | enum_values_removed | `find_manufacturers` | role |
| QONAV | https://qonav.com/mcp | enum_values_removed | `find_suppliers` | role |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_chains` | yes | heuristic:name:swap |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_encode_call` | yes | heuristic:name:swap |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_token_prices` | yes | heuristic:name:swap |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_token_price` | yes | heuristic:name:swap |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_credit_pass` | yes | heuristic:name:swap |
| SwapRail | https://swaprail.aiutino-sfida.workers.dev/mcp | `swap_credit_balance` | yes | heuristic:name:swap |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | `specprism_lock_invariant` |  | heuristic:description:add |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | `queue_social_delivery` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| ohmyho.st | https://app.ohmyho.st/mcp | `database_migrate` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |

## New suspicious or instruction-like text

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Not answering now

| server | URL | status | reason |
|---|---|---|---|
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"3kSufvNQTIuFc6F1yPfI_Q"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::pth88-1798343680192-a2d6ef6b4221 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| PropertyLabs | https://propertylabs.org/mcp | auth_required | initialize: HTTP 403 |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::j87l5-1798343715126-3f7765d033f4 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::72khb-1798343717144-d154b9afb2ab |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::sd5hx-1798343722109-50ee9d88246c |
