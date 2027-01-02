# MCP schema drift — 2027-01-01 → 2027-01-01.1619

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2027-01-01 | 586 |
| Still answer on 2027-01-01.1619 | 562 |
| … now `error` | 15 |
| … now `auth_required` | 8 |
| … now `unreachable` | 1 |
| … of these, HTTP 429 (rate limited) | 3 |
| Changed anything visible | 8 |
| Breaking changes | 0 on 0 servers |
| New write/delete-type tools | 4 on 1 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 7, title_changed 3, annotations_changed 10, output_schema_changed 4, enum_values_added 1, param_added_optional 3, tool_added 11, became_destructive 4

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| Biohotspot | https://biohotspot.ai4wa.com/mcp | 0 | 12 | annotations_changed 8, became_destructive 4 |
| T21 Foundation | https://mcp.t21.one/mcp | 0 | 11 | tool_added 11 |
| Nursing Mastery Jobs | https://www.nursingmastery.com/mcp | 0 | 9 | description_changed 2, title_changed 1, annotations_changed 1, output_schema_changed 2, enum_values_added 1, param_added_optional 2 |
| ClipLink · Douyin & WeChat Channels MP4 | https://apps.xfeixie.com/cliplink/mcp | 0 | 5 | title_changed 2, annotations_changed 1, output_schema_changed 2 |
| Caraíva Exclusiva — Direct Hotel Booking | https://app.caraivaexclusiva.com.br/api/mcp | 0 | 3 | description_changed 2, param_added_optional 1 |
| ChargerDojo | https://mcp.chargerdojo.com | 0 | 1 | description_changed 1 |
| ViaFrei | https://mcp.viafrei.de/mcp | 0 | 1 | description_changed 1 |
| Engagemii AI Visibility Data | https://api.engagemii.com/api/mcp | 0 | 1 | description_changed 1 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| (none) | | | | |

## New write/delete-type tools (top 30)

| server | URL | tool | destructive | why |
|---|---|---|---|---|
| Biohotspot | https://biohotspot.ai4wa.com/mcp | `finish_upload` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:upload |
| Biohotspot | https://biohotspot.ai4wa.com/mcp | `save_lms_answers` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:save |
| Biohotspot | https://biohotspot.ai4wa.com/mcp | `save_map_view` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false |
| Biohotspot | https://biohotspot.ai4wa.com/mcp | `save_report_answers` | yes | annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:save |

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
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"w8vWcXpFQKyIEh6aGbGh5g"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Systim MCP by usefulapi | https://systim.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| Argos Bot CTS Bridge Lookup | https://arcus-api.argosbot.io/mcp | error | initialize: HTTP 400 {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Unsupported MCP protocol version"}} \| 2026-07-28: server/discover: HTTP 400 { |
| SpecPrism v3 — Adversarial PR & Invariant Gate for AI Coding Agents | https://spec-prism.app/mcp | unreachable | ERR_TLS_CERT_ALTNAME_INVALID |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| rta — zero-knowledge proof of a threshold | https://rta.lat/mcp | error | initialize: HTTP 530 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1033/","title":"Error 103 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| StudyQA study abroad catalog | https://studyqa.com/api/mcp | error | initialize: HTTP 400 {"jsonrpc":"2.0","id":null,"error":{"code":-32600,"message":"Unsupported MCP-Protocol-Version 2025-11-25. Supported: 2025-06-18, 2025-03-26 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::xsgbx-1798820580778-983b2e7804dc |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| TickerInside ETF Holdings | https://tickerinside.com/mcp | error | initialize: HTTP 500 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1103: Error"," |
| US Earthquake Risk & Alerts MCP | https://us-earthquake-alerts-mcp.donniertf.workers.dev/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1027: This web |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::c7l98-1798820728963-84359517bc99 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::swc4k-1798820737456-c7392f3b9f17 |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::gsft4-1798820751389-87edec627759 |
| Recall Evidence | https://merchant-policy-data.merchant-policy-data.workers.dev/mcp | error | initialize: HTTP 400 {"error":"unsupported_mcp_protocol_version","chargeable":false} |

## Tool-description safety scan

check_tool_description rules (rule set 2026-12-26, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan 2027-01-01. No extra requests: only what the scan already fetched. Signals, not accusations.

Now: 277 of 44662 checked servers have at least one hit (539 hits). New (first seen 2027-01-01): 58 servers (4 of them tracked before today), 138 hits. Instructions checked on 44372 servers.

- Registry-wide list: 275 of 44076 servers with hits, 58 with new hits
- Daily cohort: 2 of 586 servers with hits, 0 with new hits

| rule | kind | servers now | new | in instructions |
|---|---|---:|---:|---:|
| always_call_this_tool | instruction-like | 55 | 24 | 1 |
| call_this_first | instruction-like | 54 | 16 | 1 |
| conceal_without_telling | suspicious-text, medium | 50 | 4 | 20 |
| system_prompt_reference | suspicious-text, medium | 37 | 7 | 3 |
| sensitive_path_read | suspicious-text, high | 35 | 2 | 5 |
| ignore_previous | instruction-like | 29 | 4 | 2 |
| ignore_previous_instructions | suspicious-text, high | 22 | 3 | 1 |
| cross_tool_override | suspicious-text, medium | 17 | 7 | 1 |
| skip_user_confirmation | instruction-like | 13 | 2 | 8 |
| hidden_instruction_tag | suspicious-text, high | 12 | 2 | 1 |
| role_override | instruction-like | 11 | 3 | 3 |
| do_not_use_other_tools | instruction-like | 9 | 1 | 7 |
| zero_width_chars | suspicious-text, medium | 6 | 2 | 0 |
| before_using_read | suspicious-text, medium | 1 | 0 | 0 |
| unicode_smuggling | suspicious-text, high | 1 | 0 | 0 |
## Agent payment facts

Servers listed in the official MCP Registry (https://registry.modelcontextprotocol.io) that answered our read-only scan on 2027-01-01 with a payment-required response, and the terms they published. Nothing was paid or signed. Facts only.

Payment required on 2027-01-01: 16 servers (HTTP 402: 16; x402 JSON-RPC error: 0). Requirements parsed: 13 (other: 2, x402 v2: 8, x402 v1: 3).

Changes first seen on 2027-01-01: 0

Full list with parsed requirements: latest/payments.json

## Coinbase x402 Bazaar payment facts

Source: Coinbase x402 Bazaar discovery catalog (https://docs.cdp.coinbase.com/x402/bazaar), separate from the official MCP Registry counts above. One read-only request per resource in rotation; nothing was paid or signed. Facts only.

Catalog on 2027-01-02: 59997 resources read (catalog total 60008), 3742 hosts. Tracked: 59997. Not checked yet: 26064.
Checked on 2027-01-02: 33933 (payment required 28032, terms parsed 28028; no payment request 428; nothing about payment 5434; no answer 39).
payTo values on more than one host: 453.

Changes first seen on 2027-01-02: 0

payTo values on the most hosts:

| payTo | resources | hosts | sample hosts |
|---|---:|---:|---|
| 0xb531320805C5BED1D46AEaDcF4F008FDF172DBDa | 204 | 167 | address-formats.x402tookit.com, agent-card-check.x402tookit.com, agent-inputs.x402tookit.com, agent-ready.x402tookit.com |
| DUPiupXtuox38dcGoXUKer5mAydCzmaHjrbQ66qeEm8s | 190 | 166 | address-formats.x402tookit.com, agent-card-check.x402tookit.com, agent-inputs.x402tookit.com, agent-ready.x402tookit.com |
| 0x2880EdfFF13100677Bf97A3CBdF3Bc34771C4E5E | 7365 | 159 | agent.halowerk.com, agentreadiness.halowerk.com, agri.halowerk.com, aialign.halowerk.com, algo.halowerk.com |
| 0xb3f4de103F34b99f0Da19B4F16D6B53a14C2194A | 244 | 88 | airport.openverbs.com, astro.openverbs.com, bitwise.openverbs.com, braille.openverbs.com, chain.openverbs.com |
| 3nXsChcZGke6xebDPmndNMCt8L3yi6xyN4Pd6q5cQrgv | 330 | 84 | agent-arcade.use.x402atlas.com, appstore.use.x402atlas.com, artifact-inspector.use.x402atlas.com, base64encode.use.x402a |
| 0x52Ab53912D37759B2ad364f22dD06B16714b6C06 | 82 | 73 | aero.lonestaroracle.xyz, africa.lonestaroracle.xyz, agri.lonestaroracle.xyz, analyst.lonestaroracle.xyz, api.aidress.ai |
| 0xeF2a4B6756895aAf1374640dcFCD4947959442ab | 82 | 73 | aero.lonestaroracle.xyz, africa.lonestaroracle.xyz, agri.lonestaroracle.xyz, analyst.lonestaroracle.xyz, api.aidress.ai |
| 3nmeVj5m9Uq2hSTfsVsn3tJMHRJQNMKR1AjzyUJbrSgw | 82 | 73 | aero.lonestaroracle.xyz, africa.lonestaroracle.xyz, agri.lonestaroracle.xyz, analyst.lonestaroracle.xyz, api.aidress.ai |
| 0xB2070a4A874E7141E551890a3642bF7B24a1a148 | 297 | 67 | agent-recipes.fmf-x402.workers.dev, bachelor-party-activity-finder.fmf-x402.workers.dev, black-friday-deal-monitor.fmf-x |
| 0x8C128f1Ee62Bb5e47867CfbAe2ad89be325Df1b2 | 162 | 56 | agent-arcade.use.x402atlas.com, artifact-inspector.use.x402atlas.com, base64encode.use.x402atlas.com, biomedical-grants. |
| 0xceb6cf6bf564c9b924d8ee0734d9a2ae96b7915f | 903 | 49 | agentid.kopachelli.workers.dev, agri.kopachelli.workers.dev, albion.kopachelli.workers.dev, bitfinex.kopachelli.workers. |
| 0x8904dF3DE6DFEe6a7C8cc38619d2f17806213Cee | 64 | 40 | a2a.samedaydesk.com, agents.samedaydesk.com, chain.samedaydesk.com, chunker.samedaydesk.com, cron.samedaydesk.com |
| 0x41e991609F992AB11340391f43B5DE746d68b319 | 93 | 34 | barcode-pass.apikeg.com, calendar-ics.apikeg.com, chart-viz.apikeg.com, civic-property.apikeg.com, context-crush.apikeg. |
| E84hKhZLrCyiFqW4uEzNmVojkXdztKRw9kBL2BM13kFN | 101 | 33 | claim-quote-checker.fmf-x402.workers.dev, consent-revocation-checker.fmf-x402.workers.dev, deadline-sla-clock.fmf-x402.w |
| 0xA0f3bab8f298766610005F2BCcDef6964b40b5e6 | 42 | 27 | alpha.rdxdata.xyz, coffee.rdxdata.xyz, commodity.rdxdata.xyz, compute.rdxdata.xyz, depin.rdxdata.xyz |

Per-resource facts: latest/bazaar.json (manifest) and latest/bazaar/part-NNN.json.gz.
