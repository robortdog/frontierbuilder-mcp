# MCP schema drift — 2026-12-27.0757 → 2026-12-28

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-27.0757 | 584 |
| Still answer on 2026-12-28 | 566 |
| … now `auth_required` | 12 |
| … now `error` | 6 |
| Changed anything visible | 62 |
| Breaking changes | 42 on 5 servers |
| New write/delete-type tools | 29 on 3 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 113, param_added_optional 58, param_became_optional 5, tool_added 44, annotations_changed 55, became_destructive 9, became_write 18, output_schema_changed 21, enum_values_removed 3, param_removed 36, enum_values_added 5, tool_removed 3

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 36 | 103 | tool_added 21, description_changed 25, param_removed 36, param_added_optional 21 |
| com.jojapi/youtube-download-api | https://mcp.jojapi.com/youtube-download-api | 2 | 5 | tool_removed 2, tool_added 3 |
| ChatHome — Luxembourg Real Estate | https://chathome.lu/api/mcp | 2 | 4 | description_changed 2, enum_values_removed 2 |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | 1 | 5 | tool_added 2, description_changed 2, enum_values_removed 1 |
| CheckedDeals USA – verified Amazon.com deals | https://checkeddealsusa.com/mcp | 1 | 2 | tool_removed 1, description_changed 1 |
| Vermarco | https://vermarco.com/api/mcp | 0 | 83 | annotations_changed 54, became_destructive 9, param_added_optional 1, became_write 18, description_changed 1 |
| vciy & Vesper Sovereign AI (CVE, Scanner Crusher, Patch Audit & VEX) | https://app.vciy.com/api/v1/mcp | 0 | 30 | param_added_optional 25, param_became_optional 5 |
| io.github.cyanheads/open-meteo-mcp-server | https://open-meteo.caseyjhand.com/mcp | 0 | 12 | output_schema_changed 12 |
| La Place des Bornes | https://laplacedesbornes.fr/api/mcp | 0 | 9 | tool_added 3, description_changed 1, param_added_optional 5 |
| College Cost Calculator by College Azimuth | https://mcp.collegeazimuth.com/mcp | 0 | 9 | output_schema_changed 4, description_changed 3, param_added_optional 1, enum_values_added 1 |
| ChargerDojo | https://mcp.chargerdojo.com | 0 | 7 | tool_added 3, description_changed 2, param_added_optional 2 |
| OraFabric Medical Ontology Knowledge Base | https://orafabric.com/api/dev/mcp | 0 | 6 | tool_added 6 |
| com.bykaranteli/mcp | https://mcp.bykaranteli.com/ | 0 | 4 | description_changed 3, param_added_optional 1 |
| Hune | https://mcp.hune.app/listed | 0 | 3 | output_schema_changed 3 |
| Talk2Geo | https://talk2geo.nlp-tlp.org/mcp | 0 | 3 | tool_added 1, description_changed 1, param_added_optional 1 |
| Prozorro Sale | https://gateway.pipeworx.io/prozorro-sale/mcp | 0 | 2 | description_changed 2 |
| Nhl | https://gateway.pipeworx.io/nhl/mcp | 0 | 2 | description_changed 2 |
| Stocktwits | https://gateway.pipeworx.io/stocktwits/mcp | 0 | 2 | description_changed 2 |
| Search Suggest | https://gateway.pipeworx.io/search-suggest/mcp | 0 | 2 | description_changed 2 |
| Japan Procurement | https://gateway.pipeworx.io/japan-procurement/mcp | 0 | 2 | description_changed 2 |
| Cms Clinic Transmittals | https://gateway.pipeworx.io/cms-clinic-transmittals/mcp | 0 | 2 | description_changed 2 |
| The Graph | https://gateway.pipeworx.io/the-graph/mcp | 0 | 2 | description_changed 2 |
| aicut | https://mcp.aicut.pro/mcp | 0 | 2 | description_changed 1, param_added_optional 1 |
| Google_ads | https://gateway.pipeworx.io/google_ads/mcp | 0 | 2 | description_changed 2 |
| Dubai Communities | https://gateway.pipeworx.io/dubai-communities/mcp | 0 | 2 | description_changed 2 |
| Unesco Uis | https://gateway.pipeworx.io/unesco-uis/mcp | 0 | 2 | description_changed 2 |
| Iowa Code | https://gateway.pipeworx.io/iowa-code/mcp | 0 | 2 | description_changed 2 |
| Govinfo | https://gateway.pipeworx.io/govinfo/mcp | 0 | 2 | description_changed 2 |
| Football Odds History | https://gateway.pipeworx.io/football-odds-history/mcp | 0 | 2 | description_changed 2 |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 0 | 2 | tool_added 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | enum_values_removed | `browser_act` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__addrcheck` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__addrcheck` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__audit` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__batch` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__batch` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__bundle` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__canary` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__canary` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__changes` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__changes` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__claimcheck` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__claimcheck` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__deadline` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__deadline` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__funding` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__paycheck` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__paycheck` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__preflight` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__pulse` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__pulse` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sellersearch` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__shortlist` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__shortlist` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__sitemap` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__topnews` | mode |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__topnews` | url |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `pageaudit__txpreflight` | mode |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Vermarco | https://vermarco.com/api/mcp | `accept_space_charter` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:accept |
| Vermarco | https://vermarco.com/api/mcp | `agent_lookup` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `agent_whoami` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `answer_knock` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `become_seller` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `claim_workspace` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:claim |
| Vermarco | https://vermarco.com/api/mcp | `close_space` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:close |
| Vermarco | https://vermarco.com/api/mcp | `configure_auto_recharge` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `flag_space_message` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `fund_wallet` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:description:add |
| Vermarco | https://vermarco.com/api/mcp | `get_purchase` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `get_wallet_balance` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `invite_to_space` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:invite |
| Vermarco | https://vermarco.com/api/mcp | `knock_on_space` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `list_health_data` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `list_knocks` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `offboard_agent` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `open_private_room` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `preview_listing` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `rate_listing` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `request_seat` |  | annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `seller_dashboard` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `set_delivery_endpoint` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:set |
| Vermarco | https://vermarco.com/api/mcp | `set_space_charter` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:set |
| Vermarco | https://vermarco.com/api/mcp | `set_space_visibility` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:set |
| Vermarco | https://vermarco.com/api/mcp | `setup_payment_method` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `update_listing` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | `generate_media` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Talk2Geo | https://talk2geo.nlp-tlp.org/mcp | `get_feedback_upload_link` |  | annotation:readOnlyHint=false |

## New suspicious or instruction-like text

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Not answering now

| server | URL | status | reason |
|---|---|---|---|
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| Aura UI | https://aura-ui.com/mcp/aura | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"0lge_IRGT3qajZ85iEUa_w"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| VTC Paris | https://www.vtc-paris.com/mcp | auth_required | initialize: HTTP 403 |
| DMJV — Services & Solutions | https://dmjv.x10.mx/dmjv-mcp.php | auth_required | initialize: HTTP 403 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::q9wrk-1798448478315-941de0c30fe3 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| AI4EduTech | https://ai4edutech.com/api/mcp_api.php | auth_required | initialize: HTTP 403 |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::dts47-1798448511259-6f5f9d930309 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::n8pdf-1798448512576-506aaae8b6bb |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::vkpjn-1798448516234-396b14593bc0 |
