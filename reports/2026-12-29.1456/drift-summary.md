# MCP schema drift — 2026-12-29 → 2026-12-29.1456

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-29 | 586 |
| Still answer on 2026-12-29.1456 | 567 |
| … now `error` | 10 |
| … now `auth_required` | 8 |
| … now `unreachable` | 1 |
| Changed anything visible | 4 |
| Breaking changes | 13 on 1 servers |
| New write/delete-type tools | 0 on 0 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: output_schema_changed 4, tool_added 7, description_changed 27, param_became_required 10, param_type_changed 3, param_added_optional 15

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 13 | 48 | tool_added 1, description_changed 19, param_became_required 10, param_type_changed 3, param_added_optional 15 |
| QONAV | https://qonav.com/mcp | 0 | 8 | description_changed 8 |
| mechoulam.de Cannabis Evidence Register | https://mechoulam.de/mcp | 0 | 6 | tool_added 6 |
| Nursing Mastery Jobs | https://www.nursingmastery.com/mcp | 0 | 4 | output_schema_changed 4 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__addrcheck` | address |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__audit` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__batch` | urls |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__bundle` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__claimcheck` | seller |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_type_changed | `pageaudit__deadline` | days |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__paycheck` | seller |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_type_changed | `pageaudit__sellersearch` | limit |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__sitemap` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_type_changed | `pageaudit__topnews` | limit |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__txpreflight` | tx |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__vet` | seller |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_became_required | `pageaudit__watch` | url |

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
| 制造业管理工具箱 · Manufacturing Management Toolkit | https://polyester-appease-bulldog.ngrok-free.dev/mcp | error | initialize: HTTP 404 The endpoint polyester-appease-bulldog.ngrok-free.dev is offline. ERR_NGROK_3200 |
| CallHub MCP by usefulapi | https://callhub.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"OWyZonFIQsGmm7UQRGplAQ"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Solana Wallet Tracker & Alerts | https://loki.freedomlab.space/mcp | error | initialize: HTTP 502 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-5xx-errors/error-502/","title":"Error 502:  |
| JUCESP: Download de Documento | https://api.mcp.ai/p_jucesp_documento | unreachable | timeout |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::jzzgx-1798556450622-0a34d79121ee |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| US Earthquake Risk & Alerts MCP | https://us-earthquake-alerts-mcp.donniertf.workers.dev/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1027: This web |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::tfwkx-1798556628823-47d663b645a8 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::z5qqg-1798556636998-d06f07f5ef5f |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::4ldgh-1798556652869-83919d28210f |

## Tool-description safety scan

check_tool_description rules (rule set 2026-12-26, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2026-12-29. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 50 of 9963 checked servers have at least one hit (109 hits). New (first seen 2026-12-29): 43 servers (1 of them tracked before today), 89 hits. Instructions checked on 9648 servers.

- Registry-wide list: 48 of 9377 servers with hits, 43 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| system_prompt_reference | suspicious-text, medium | 13 | 10 | 0 |
| ignore_previous | instruction-like | 10 | 8 | 0 |
| ignore_previous_instructions | suspicious-text, high | 10 | 8 | 0 |
| conceal_without_telling | suspicious-text, medium | 9 | 8 | 5 |
| sensitive_path_read | suspicious-text, high | 6 | 4 | 1 |
| call_this_first | instruction-like | 5 | 4 | 0 |
| skip_user_confirmation | instruction-like | 4 | 4 | 2 |
| do_not_use_other_tools | instruction-like | 3 | 3 | 2 |
| hidden_instruction_tag | suspicious-text, high | 3 | 2 | 0 |
| always_call_this_tool | instruction-like | 2 | 2 | 0 |
| zero_width_chars | suspicious-text, medium | 2 | 2 | 0 |
| before_using_read | suspicious-text, medium | 1 | 1 | 0 |
| cross_tool_override | suspicious-text, medium | 1 | 1 | 0 |
| role_override | instruction-like | 1 | 0 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 1 | 0 |
