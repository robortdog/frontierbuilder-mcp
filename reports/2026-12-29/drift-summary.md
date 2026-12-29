# MCP schema drift — 2026-12-28.1430 → 2026-12-29

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-28.1430 | 586 |
| Still answer on 2026-12-29 | 568 |
| … now `error` | 8 |
| … now `auth_required` | 8 |
| … now `unreachable` | 2 |
| Changed anything visible | 52 |
| Breaking changes | 1 on 1 servers |
| New write/delete-type tools | 2 on 2 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 111, tool_added 15, param_added_optional 15, param_became_required 1, enum_values_added 7, output_schema_changed 19

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| Vermarco | https://vermarco.com/api/mcp | 1 | 7 | tool_added 2, param_added_optional 3, description_changed 1, param_became_required 1 |
| io.github.cyanheads/cisa-cybersecurity-mcp-server | https://cisa-cybersecurity.caseyjhand.com/mcp | 0 | 18 | description_changed 6, output_schema_changed 7, param_added_optional 4, enum_values_added 1 |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 0 | 14 | description_changed 14 |
| io.github.cyanheads/art-institute-chicago-mcp-server | https://art-institute-chicago.caseyjhand.com/mcp | 0 | 13 | tool_added 3, description_changed 4, output_schema_changed 3, param_added_optional 3 |
| AutosXchange Automotive & Motorcycle Marketplace MCP | https://autos-xchange.com/api/mcp | 0 | 8 | description_changed 3, enum_values_added 5 |
| Red Good Wine | https://redgoodwine.com/mcp | 0 | 6 | output_schema_changed 5, description_changed 1 |
| kiddinglab | https://www.kiddinglab.com/mcp | 0 | 5 | description_changed 5 |
| io.github.cyanheads/eurostat-mcp-server | https://eurostat.caseyjhand.com/mcp | 0 | 5 | tool_added 1, output_schema_changed 4 |
| QONAV | https://qonav.com/mcp | 0 | 5 | tool_added 1, description_changed 2, param_added_optional 2 |
| mechoulam.de Cannabis Evidence Register | https://mechoulam.de/mcp | 0 | 3 | tool_added 3 |
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | 0 | 3 | tool_added 2, enum_values_added 1 |
| GreenlandAI | https://mcp.greenlandai.ai/mcp | 0 | 3 | description_changed 3 |
| Tineo | https://api.tineo.ai/mcp | 0 | 3 | description_changed 1, param_added_optional 2 |
| Prozorro Sale | https://gateway.pipeworx.io/prozorro-sale/mcp | 0 | 2 | description_changed 2 |
| Nhl | https://gateway.pipeworx.io/nhl/mcp | 0 | 2 | description_changed 2 |
| Stocktwits | https://gateway.pipeworx.io/stocktwits/mcp | 0 | 2 | description_changed 2 |
| Search Suggest | https://gateway.pipeworx.io/search-suggest/mcp | 0 | 2 | description_changed 2 |
| Japan Procurement | https://gateway.pipeworx.io/japan-procurement/mcp | 0 | 2 | description_changed 2 |
| Cms Clinic Transmittals | https://gateway.pipeworx.io/cms-clinic-transmittals/mcp | 0 | 2 | description_changed 2 |
| The Graph | https://gateway.pipeworx.io/the-graph/mcp | 0 | 2 | description_changed 2 |
| Google_ads | https://gateway.pipeworx.io/google_ads/mcp | 0 | 2 | description_changed 2 |
| Dubai Communities | https://gateway.pipeworx.io/dubai-communities/mcp | 0 | 2 | description_changed 2 |
| Unesco Uis | https://gateway.pipeworx.io/unesco-uis/mcp | 0 | 2 | description_changed 2 |
| Iowa Code | https://gateway.pipeworx.io/iowa-code/mcp | 0 | 2 | description_changed 2 |
| Govinfo | https://gateway.pipeworx.io/govinfo/mcp | 0 | 2 | description_changed 2 |
| Football Odds History | https://gateway.pipeworx.io/football-odds-history/mcp | 0 | 2 | description_changed 2 |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 0 | 2 | tool_added 2 |
| Sec 13f | https://gateway.pipeworx.io/sec-13f/mcp | 0 | 2 | description_changed 2 |
| Virustotal | https://gateway.pipeworx.io/virustotal/mcp | 0 | 2 | description_changed 2 |
| Arcgis Washingtoncomn | https://gateway.pipeworx.io/arcgis-washingtoncomn/mcp | 0 | 2 | description_changed 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Vermarco | https://vermarco.com/api/mcp | param_became_required | `say_in_space` | clientMessageId |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Vermarco | https://vermarco.com/api/mcp | `update_space_task` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update |
| Almighty 3D Tools & Studio | https://almighty.you/api/mcp | `order_3d_character` |  | annotation:readOnlyHint=false, heuristic:name:order |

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
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"fcwrK8KlT-WVQlM39u2DGQ"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Solana Wallet Tracker & Alerts | https://loki.freedomlab.space/mcp | unreachable | timeout |
| Systim MCP by usefulapi | https://systim.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::x76t4-1798534826827-170ad1c50fa3 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::kcmsm-1798534989460-b2978e6b209b |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::wmcx8-1798534998258-de3711916a19 |
| com.jojapi/youtube-download-api | https://mcp.jojapi.com/youtube-download-api | unreachable | timeout |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED sfo1::9z55b-1798535017849-e28405e0de92 |
