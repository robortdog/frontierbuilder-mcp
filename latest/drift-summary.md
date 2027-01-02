# MCP schema drift — 2027-01-01.1619 → 2027-01-02

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2027-01-01.1619 | 586 |
| Still answer on 2027-01-02 | 564 |
| … now `error` | 13 |
| … now `auth_required` | 8 |
| … now `unreachable` | 1 |
| … of these, HTTP 429 (rate limited) | 1 |
| Changed anything visible | 49 |
| Breaking changes | 50 on 2 servers |
| New write/delete-type tools | 7 on 3 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: tool_added 15, description_changed 103, param_added_optional 34, tool_removed 17, param_removed 21, annotations_changed 8, enum_values_added 4, output_schema_changed 1, param_added_required 8, param_became_required 4

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 28 | 73 | tool_removed 1, description_changed 19, param_removed 15, param_added_required 8, param_added_optional 26, param_became_required 4 |
| Vermarco | https://vermarco.com/api/mcp | 22 | 34 | tool_removed 16, tool_added 2, description_changed 8, param_removed 6, param_added_optional 2 |
| Systim MCP by usefulapi | https://systim.usefulapi.io/mcp | 0 | 8 | annotations_changed 8 |
| Strale Web Page Reader | https://api.strale.io/mcp/web-reader?src=mcp-registry | 0 | 7 | param_added_optional 6, description_changed 1 |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | 0 | 5 | tool_added 5 |
| Iowa Code | https://gateway.pipeworx.io/iowa-code/mcp | 0 | 4 | tool_added 2, description_changed 2 |
| Germany Salary and Income Tax Calculator | https://nltaxcalculator.nl/dutch-tax/api/mcp/de | 0 | 4 | enum_values_added 4 |
| Sec 13f | https://gateway.pipeworx.io/sec-13f/mcp | 0 | 4 | description_changed 3, output_schema_changed 1 |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 0 | 3 | tool_added 2, description_changed 1 |
| College Cost Calculator by College Azimuth | https://mcp.collegeazimuth.com/mcp | 0 | 3 | tool_added 3 |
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
| Govinfo | https://gateway.pipeworx.io/govinfo/mcp | 0 | 2 | description_changed 2 |
| Football Odds History | https://gateway.pipeworx.io/football-odds-history/mcp | 0 | 2 | description_changed 2 |
| Virustotal | https://gateway.pipeworx.io/virustotal/mcp | 0 | 2 | description_changed 2 |
| Arcgis Washingtoncomn | https://gateway.pipeworx.io/arcgis-washingtoncomn/mcp | 0 | 2 | description_changed 2 |
| Spain Tenders | https://gateway.pipeworx.io/spain-tenders/mcp | 0 | 2 | description_changed 2 |
| Sgx Announcements | https://gateway.pipeworx.io/sgx-announcements/mcp | 0 | 2 | description_changed 2 |
| Technographics | https://gateway.pipeworx.io/technographics/mcp | 0 | 2 | description_changed 2 |
| Arcgis Allegheny | https://gateway.pipeworx.io/arcgis-allegheny/mcp | 0 | 2 | description_changed 2 |
| Montreal Events | https://gateway.pipeworx.io/montreal-events/mcp | 0 | 2 | description_changed 2 |
| Price History | https://gateway.pipeworx.io/price-history/mcp | 0 | 2 | description_changed 2 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `become_seller` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `bulk_purchase` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `buy_data` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `configure_auto_recharge` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `deactivate_listing` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `fund_wallet` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `get_purchase` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `get_wallet_balance` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `list_health_data` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `rate_listing` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `sell_data` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `seller_dashboard` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `set_delivery_endpoint` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `setup_payment_method` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `update_listing` |  |
| Vermarco | https://vermarco.com/api/mcp | tool_removed | `wallet_transactions` |  |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | category |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | email |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | message |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | name |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | subject |
| Vermarco | https://vermarco.com/api/mcp | param_removed | `contact_marketplace` | submittedBy |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | tool_removed | `x402index__demandreport_json` |  |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `x402index__batchcheck` | resource |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `x402index__batchcheck` | urls |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `x402index__cheapest` | resource |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `x402index__demandreport` | resource |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `x402index__demandreport_md` | resource |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_removed | `x402index__depcheck` | resource |
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | param_added_required | `x402index__depcheck` | packages |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Arclan MCP Registry | https://arclan.ai/mcp | `create_key` |  | heuristic:name:create |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | `attach_expense_file` |  | annotation:readOnlyHint=false |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | `set_expense_scope` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:set |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | `undo_tax_change` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Cuéntamo | https://cuentamo.com/api/v1/mcp | `update_tax_document` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update |
| Vermarco | https://vermarco.com/api/mcp | `change_room_lead` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Vermarco | https://vermarco.com/api/mcp | `remove_room_members` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:remove |

## New suspicious or instruction-like text

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Not answering now

| server | URL | status | reason |
|---|---|---|---|
| Opus Motion | https://opusmotion.com/api/mcp | error | initialize: HTTP 400 {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Unsupported MCP-Protocol-Version 2025-11-25: this server speaks 2025-06-18, 20 |
| CallHub MCP by usefulapi | https://callhub.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"1_WT0rPfSai1ICMsjVra_w"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Venture Atlas | https://www.ventureatlas.org/api/mcp | error | initialize: HTTP 404 <!DOCTYPE html><!--qgtWIi5Dc2UJAZpjIP7_y--><html lang="en"><head><meta charSet="utf-8"/><meta name="viewport" content="width=device-width,  |
| Argos Bot CTS Bridge Lookup | https://arcus-api.argosbot.io/mcp | error | initialize: HTTP 400 {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Unsupported MCP protocol version"}} \| 2026-07-28: server/discover: HTTP 400 { |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | unreachable | ERR_TLS_CERT_ALTNAME_INVALID |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| StudyQA study abroad catalog | https://studyqa.com/api/mcp | error | initialize: HTTP 400 {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Unsupported MCP-Protocol-Version 2025-11-25. Supported: 2025-06-18, 2025-03-26 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::sq627-1798879411931-115db0aa2afe |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| TickerInside ETF Holdings | https://tickerinside.com/mcp | error | initialize: HTTP 500 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1103: Error"," |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::ckld2-1798879550712-3e2e528dd561 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::nfs6c-1798879558958-0474c56bcb24 |
| Recall Evidence | https://merchant-policy-data.merchant-policy-data.workers.dev/mcp | error | initialize: HTTP 400 {"error":"unsupported_mcp_protocol_version","chargeable":false} |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::xxqbl-1798879569952-3dcbae59e63c |

## Tool-description safety scan

check_tool_description rules (rule set 2027-01-01, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2027-01-02. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 357 of 46240 checked servers have at least one hit (644 hits). New (first seen 2027-01-02): 47 servers (44 of them tracked before today), 54 hits. Instructions checked on 45950 servers.

- Registry-wide list: 355 of 45654 servers with hits, 47 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| tool_priority_claim | instruction-like | 84 | 42 | 42 |
| call_this_first | instruction-like | 56 | 2 | 1 |
| always_call_this_tool | instruction-like | 55 | 0 | 1 |
| conceal_without_telling | suspicious-text, medium | 52 | 2 | 20 |
| system_prompt_reference | suspicious-text, medium | 37 | 0 | 3 |
| sensitive_path_read | suspicious-text, high | 35 | 0 | 5 |
| ignore_previous | instruction-like | 31 | 2 | 2 |
| ignore_previous_instructions | suspicious-text, high | 22 | 0 | 1 |
| cross_tool_override | suspicious-text, medium | 17 | 0 | 1 |
| skip_user_confirmation | instruction-like | 13 | 0 | 8 |
| hidden_instruction_tag | suspicious-text, high | 12 | 0 | 1 |
| role_override | instruction-like | 11 | 0 | 3 |
| do_not_use_other_tools | instruction-like | 9 | 0 | 7 |
| zero_width_chars | suspicious-text, medium | 6 | 0 | 0 |
| before_using_read | suspicious-text, medium | 1 | 0 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 0 | 0 |
## Agent payment facts

Servers listed in the official MCP Registry (https://registry.modelcontextprotocol.io) that answered our read-only scan on 2027-01-02 with a payment-required response, and the terms they published. Nothing was paid or signed. Facts only.

Payment required on 2027-01-02: 16 servers (HTTP 402: 16; x402 JSON-RPC error: 0). Requirements parsed: 13 (other: 2, x402 v2: 8, x402 v1: 3).

Changes first seen on 2027-01-02: 0

Full list with parsed requirements: latest/payments.json
