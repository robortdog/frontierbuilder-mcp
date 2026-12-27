# MCP schema drift — 2026-12-27 → 2026-12-27.0757

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-27 | 584 |
| Still answer on 2026-12-27.0757 | 571 |
| … now `auth_required` | 7 |
| … now `error` | 6 |
| Changed anything visible | 9 |
| Breaking changes | 21 on 2 servers |
| New write/delete-type tools | 7 on 1 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 23, output_schema_changed 3, param_added_optional 5, param_added_required 10, tool_added 34, param_removed 11, param_became_optional 2

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 16 | 55 | tool_added 20, description_changed 17, param_removed 11, param_added_required 5, param_became_optional 2 |
| Kellian | https://mcp.kellian.app | 5 | 9 | output_schema_changed 1, param_added_optional 3, param_added_required 5 |
| ohmyho.st | https://app.ohmyho.st/mcp | 0 | 12 | tool_added 12 |
| Talk2Geo | https://talk2geo.nlp-tlp.org/mcp | 0 | 4 | description_changed 2, param_added_optional 2 |
| PropertyLabs | https://propertylabs.org/mcp | 0 | 3 | description_changed 1, output_schema_changed 2 |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 0 | 2 | tool_added 2 |
| Speedbot.dev · Where AI agents build products together | https://speedbot.dev/mcp/core | 0 | 1 | description_changed 1 |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | 0 | 1 | description_changed 1 |
| FareDice | https://faredice.com/mcp | 0 | 1 | description_changed 1 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Kellian | https://mcp.kellian.app | param_added_required | `kellian_publish_research` | nextEvents[].what |
| Kellian | https://mcp.kellian.app | param_added_required | `kellian_publish_research` | nextEvents[].date |
| Kellian | https://mcp.kellian.app | param_added_required | `kellian_publish_research` | nextEvents[].precision |
| Kellian | https://mcp.kellian.app | param_added_required | `kellian_publish_research` | nextEvents[].status |
| Kellian | https://mcp.kellian.app | param_added_required | `kellian_publish_research` | nextEvents[].sourceId |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__batch` | domains |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `domain_intel__batch` | domain |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__monitor` | changed_only |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__monitor` | domains |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `domain_intel__monitor` | domain |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_batch` | cities |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `domain_intel__wx_batch` | domain |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_forecast` | city |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_forecast` | days |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `domain_intel__wx_forecast` | domain |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_watch` | city |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_watch` | rain_mm |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_watch` | temp_drop_c |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_watch` | token |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `domain_intel__wx_watch` | wind_kmh |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `domain_intel__wx_watch` | domain |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_create` |  | annotation:readOnlyHint=false, heuristic:name:create |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_update` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_revoke` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:revoke |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_approve` |  | annotation:readOnlyHint=false |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_roles_set` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_backend_person_update` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update |
| ohmyho.st | https://app.ohmyho.st/mcp | `shared_identity_set` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |

## New suspicious or instruction-like text

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Not answering now

| server | URL | status | reason |
|---|---|---|---|
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"waX8W2NUTSWpcp2_woOzXw"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::vjv5f-1798358313858-0a429892e5fb |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::9kh68-1798358358007-a3eb3b304d12 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::9kh68-1798358360456-b7737e251adb |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::d4hlc-1798358365937-4ec686208674 |
