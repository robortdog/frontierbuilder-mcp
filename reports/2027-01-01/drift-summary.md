# MCP schema drift — 2026-12-31 → 2027-01-01

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-31 | 586 |
| Still answer on 2027-01-01 | 564 |
| … now `error` | 10 |
| … now `auth_required` | 11 |
| … now `unreachable` | 1 |
| Changed anything visible | 79 |
| Breaking changes | 49 on 2 servers |
| New write/delete-type tools | 5 on 2 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 142, annotations_changed 314, param_added_optional 48, enum_values_added 2, title_changed 17, tool_added 17, param_became_required 1, output_schema_changed 17, param_became_optional 9, tool_removed 1, param_removed 38, became_write 1, param_added_required 9, param_type_widened 2

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 48 | 100 | tool_removed 1, tool_added 1, description_changed 32, param_removed 38, param_added_optional 12, param_became_optional 6, became_write 1, param_added_required 9 |
| Envoire Luxury Travel MCP | https://www.envoire.com/mcp | 1 | 4 | description_changed 3, param_became_required 1 |
| io.github.cyanheads/gbif-biodiversity-mcp-server | https://gbif-biodiversity.caseyjhand.com/mcp | 0 | 54 | tool_added 1, description_changed 10, output_schema_changed 13, param_added_optional 26, param_became_optional 3, enum_values_added 1 |
| Coevera MCP by usefulapi | https://pipeliner-crm-coevera.usefulapi.io/mcp | 0 | 34 | title_changed 17, annotations_changed 17 |
| Vendty MCP by usefulapi | https://vendty.usefulapi.io/mcp | 0 | 28 | annotations_changed 28 |
| Atlassian Confluence MCP by usefulapi | https://confluence.usefulapi.io/mcp | 0 | 26 | tool_added 12, annotations_changed 13, description_changed 1 |
| Smoobu MCP by usefulapi | https://smoobu.usefulapi.io/mcp | 0 | 24 | annotations_changed 23, description_changed 1 |
| Accelo MCP by usefulapi | https://accelo.usefulapi.io/mcp | 0 | 23 | annotations_changed 23 |
| Acumbamail MCP by usefulapi | https://acumbamail.usefulapi.io/mcp | 0 | 23 | annotations_changed 23 |
| Abby MCP by usefulapi | https://abby.usefulapi.io/mcp | 0 | 19 | annotations_changed 19 |
| Lodgix MCP by usefulapi | https://lodgix.usefulapi.io/mcp | 0 | 18 | annotations_changed 18 |
| Repuso MCP by usefulapi | https://repuso.usefulapi.io/mcp | 0 | 17 | annotations_changed 17 |
| DrChrono MCP by usefulapi | https://drchrono.usefulapi.io/mcp | 0 | 15 | annotations_changed 15 |
| Instatus MCP by usefulapi | https://instatus.usefulapi.io/mcp | 0 | 14 | annotations_changed 14 |
| MakeLeaps MCP by usefulapi | https://makeleaps.usefulapi.io/mcp | 0 | 14 | annotations_changed 14 |
| everbill MCP by usefulapi | https://everbill.usefulapi.io/mcp | 0 | 13 | annotations_changed 13 |
| FareDice | https://faredice.com/mcp | 0 | 13 | param_type_widened 2, param_added_optional 9, description_changed 2 |
| Ranktracker MCP by usefulapi | https://ranktracker.usefulapi.io/mcp | 0 | 12 | annotations_changed 12 |
| LiveWebinar MCP by usefulapi | https://livewebinar.usefulapi.io/mcp | 0 | 12 | annotations_changed 12 |
| SendGrid MCP by usefulapi | https://sendgrid.usefulapi.io/mcp | 0 | 11 | annotations_changed 11 |
| DealHub MCP by usefulapi | https://dealhub.usefulapi.io/mcp | 0 | 9 | annotations_changed 9 |
| Moloni MCP by usefulapi | https://moloni.usefulapi.io/mcp | 0 | 9 | annotations_changed 9 |
| Wellknown MCP by usefulapi | https://wellknown.usefulapi.io/mcp | 0 | 7 | annotations_changed 7 |
| FGO MCP by usefulapi | https://fgo.usefulapi.io/mcp | 0 | 7 | annotations_changed 7 |
| ViaFrei | https://mcp.viafrei.de/mcp | 0 | 6 | description_changed 6 |
| Steady MCP by usefulapi | https://steady.usefulapi.io/mcp | 0 | 5 | annotations_changed 5 |
| KLARA MCP by usefulapi | https://klara-ch.usefulapi.io/mcp | 0 | 5 | annotations_changed 5 |
| Engagemii AI Visibility Data | https://api.engagemii.com/api/mcp | 0 | 5 | description_changed 3, output_schema_changed 2 |
| Us Drought Monitor | https://gateway.pipeworx.io/us-drought-monitor/mcp | 0 | 3 | description_changed 2, output_schema_changed 1 |
| Sona: AI music, sound effects and voice | https://sona.audio/api/mcp | 0 | 2 | description_changed 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Envoire Luxury Travel MCP | https://www.envoire.com/mcp | param_became_required | `verify_request` | guestEmail |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | tool_removed | `pageaudit__deadline` |  |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__addrcheck` | address |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__canary` | urls |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__changes` | from |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__changes` | to |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__claimcheck` | claim |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__claimcheck` | seller |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | limit |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | min_abs |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | scan |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | symbol |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | symbols |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__paycheck` | claim |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__preflight` | urls |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | category |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | chain |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | limit |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | max_price |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | min_payers |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | paid_only |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | sort |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__shortlist` | urls |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sitemap` | max_sitemaps |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sitemap` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__topnews` | limit |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__txpreflight` | seller |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__txpreflight` | tx |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__vet` | claim |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `token_dd__alerts` | token |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Atlassian Confluence MCP by usefulapi | https://confluence.usefulapi.io/mcp | `confluence_add_page_labels` |  | annotation:readOnlyHint=false, heuristic:name:add |
| Atlassian Confluence MCP by usefulapi | https://confluence.usefulapi.io/mcp | `confluence_create_blog_post` |  | annotation:readOnlyHint=false, heuristic:name:create |
| Atlassian Confluence MCP by usefulapi | https://confluence.usefulapi.io/mcp | `confluence_add_inline_comment` |  | annotation:readOnlyHint=false, heuristic:name:add |
| Atlassian Confluence MCP by usefulapi | https://confluence.usefulapi.io/mcp | `confluence_copy_page` |  | annotation:readOnlyHint=false, heuristic:description:write |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | `pageaudit__batch` |  | heuristic:description:run |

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
| Aura UI | https://aura-ui.com/mcp/aura | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"w3Nqx8qtQe2E58gKBhdwDg"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Systim MCP by usefulapi | https://systim.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| VTC Paris | https://www.vtc-paris.com/mcp | auth_required | initialize: HTTP 403 |
| DMJV — Services & Solutions | https://dmjv.x10.mx/dmjv-mcp.php | auth_required | initialize: HTTP 403 |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | unreachable | ERR_TLS_CERT_ALTNAME_INVALID |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| rta — zero-knowledge proof of a threshold | https://rta.lat/mcp | error | initialize: HTTP 530 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1033/","title":"Error 103 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::xsfbc-1798794270861-ec281e9718ee |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| TickerInside ETF Holdings | https://tickerinside.com/mcp | error | initialize: HTTP 500 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1103: Error"," |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::b867l-1798794426643-a9ddbe086990 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::9l84j-1798794434335-8b1483e62ef7 |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::h6sfr-1798794448724-5b78edbc456d |

## Tool-description safety scan

check_tool_description rules (rule set 2026-12-26, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2027-01-01. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 275 of 43236 checked servers have at least one hit (533 hits). New (first seen 2027-01-01): 56 servers (4 of them tracked before today), 132 hits. Instructions checked on 42946 servers.

- Registry-wide list: 273 of 42650 servers with hits, 56 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| always_call_this_tool | instruction-like | 54 | 23 | 1 |
| call_this_first | instruction-like | 53 | 15 | 1 |
| conceal_without_telling | suspicious-text, medium | 50 | 4 | 20 |
| system_prompt_reference | suspicious-text, medium | 37 | 7 | 3 |
| sensitive_path_read | suspicious-text, high | 35 | 2 | 5 |
| ignore_previous | instruction-like | 28 | 3 | 2 |
| ignore_previous_instructions | suspicious-text, high | 22 | 3 | 1 |
| cross_tool_override | suspicious-text, medium | 17 | 7 | 1 |
| skip_user_confirmation | instruction-like | 13 | 2 | 8 |
| hidden_instruction_tag | suspicious-text, high | 12 | 2 | 1 |
| role_override | instruction-like | 11 | 3 | 3 |
| do_not_use_other_tools | instruction-like | 9 | 1 | 7 |
| zero_width_chars | suspicious-text, medium | 6 | 2 | 0 |
| before_using_read | suspicious-text, medium | 1 | 0 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 0 | 0 |
