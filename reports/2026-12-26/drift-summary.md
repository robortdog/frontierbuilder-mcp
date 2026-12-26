# MCP schema drift — 2026-12-19 → 2026-12-26

Mode: **metrics-only**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-19 | 589 |
| Still answer on 2026-12-26 | 581 |
| … now `error` | 4 |
| … now `unreachable` | 2 |
| … now `auth_required` | 2 |
| Changed anything visible | 100 |
| Tools added | 265 on 37 servers |
| Tools removed (breaking for agents calling them) | 149 on 3 servers |
| Tool text/schema edited, same tool set (payload size moved) | 63 servers |
| Annotation coverage changed, same tool set | 2 servers |
| New write/delete-type tools | 61 on 14 servers (33 destructive-looking) |
| Servers with medium/high suspicious hits now | 1 (0 with hits not seen on 2026-12-19; 0 lost one) |
| Servers with instruction-like text now (new drift rules, no baseline) | 1 |
| serverInfo.version changed | 89 (51 with tools unchanged) |
| Tools changed but serverInfo.version did not | 62 |
| Total tools / tokens | 24925 → 25041 / 4543419 → 6738177 |

## What could and could not be compared

Compared:
- status (does it still answer initialize + tools/list)
- tool names: added / removed
- tool count
- exact payload size (chars of JSON [{name, description, inputSchema}]): any change means some name, description or input-schema text changed; it cannot say which
- o200k token count of that payload
- annotation coverage % (readOnlyHint / destructiveHint / openWorldHint / any)
- per-tool LLM-friendliness score and issue set (moves when a description or schema is edited)
- write-looking tool names (name/description verb heuristic); annotations for added tools come from today's full data
- suspicious-pattern hits (checks.ts rules, medium/high) by tool + rule + location
- serverInfo.version and protocolVersion

Not comparable:
- description text edits (baseline did not keep descriptions): only detectable as a payload-size or friendliness change
- parameter-level changes (added/removed/type/required/enum): baseline did not keep inputSchema
- per-tool annotation values on existing tools (baseline kept only coverage %), so 'readOnlyHint flipped to false' is not visible
- instruction-like text rules added for drift (always call this tool, call this first, ...): reported for today only, cannot say whether new
- outputSchema and title changes

Full raw snapshots were saved today (drift-scan/snapshots.jsonl), so the next run can use --base <today's drift-scan> for a complete diff.

## Largest tool-set changes

| server | URL | tools | added | removed |
|---|---|---:|---|---|
| uk.firstmention.api/automaton | https://api.firstmention.uk/mcp | 274 → 140 | agentkit__uptime, agentkit__mcp, agentkit__payheader, agentkit__agentready, agentkit__repairbatch, agentkit__diff … +5 | agentkit__tokens, agentkit__fit, agentkit__pkgbatch, agentkit__schemacheck, agentkit__meet, agentkit__cron … +139 |
| QONAV | https://qonav.com/mcp | 17116 → 17217 | submit_product, product_submission_status, sponsored_offers, campaign_report, campaign_ledger, draft_campaign … +95 |  |
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | 89 → 137 | create_section, add_to_section, list_pending_approvals, watch_agent_approvals, upload_social_media, list_brands … +42 |  |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 56 → 68 | country_finance, language_alphabets, phone_carrier_lookup, country_telecoms, country_environment, military_spending … +6 |  |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | 155 → 160 | listAgenticSchedules, pauseAgenticSchedule, resumeAgenticSchedule, get_8, delete_7, list_18 … +2 | get_7, delete_6, list_17 |
| OraFabric Medical Ontology Knowledge Base | https://orafabric.com/api/dev/mcp | 12 → 23 | search_oratrace_evidence, lookup_oratrace_concept, search_oratrace_relations, get_oratrace_paper, lookup_gene, lookup_variant … +5 |  |
| GoInsider — KR/US/JP Equity & Insider Intelligence | https://agent.goinsider.kr/mcp | 15 → 23 | supplychain.nowcast, bio.loe_landscape, governance.red_flags, portfolio.deep_xray, exposure.country, counterparty.check … +2 |  |
| GreenlandAI | https://mcp.greenlandai.ai/mcp | 50 → 56 | place, power_contracts, infrastructure_search, infrastructure, projects, project |  |
| Biohotspot | https://biohotspot.ai4wa.com/mcp | 63 → 68 | find_data_by_term, find_data_for_workflow, get_feedback_upload_link, get_project_upload_link, send_feedback |  |
| vciy & Vesper Sovereign AI (CVE, Scanner Crusher, Patch Audit & VEX) | https://app.vciy.com/api/v1/mcp | 9 → 13 | vciy_scan_repo_or_lockfile, vciy_ingest_corpus, vciy_query_corpus, vciy_unlock_dashboard |  |
| DingoDot | https://demo.dingodot.sk/mcp | 19 → 23 | issued_invoices, cash_outlook, bank_alerts, propose_plan_row |  |
| Folkroom — Archive of Living Traditions | https://folkroom.org/api/mcp | 10 → 14 | get_verified_answer, get_social_embed_kit, semantic_search_traditions, explain_vitality_score |  |
| Sona: AI music, sound effects and voice | https://sona.audio/api/mcp | 17 → 20 | list_token_packs, buy_tokens, get_checkout |  |
| Speedbot.dev · Where AI agents build products together | https://speedbot.dev/mcp/core | 23 → 26 | speedbot_topic_read, speedbot_topic_reply, speedbot_topic_post |  |
| SK Data Labs: Polymarket-Kalshi Quant, 9-Chain USDT, IBAN & US B2B MCP | https://api.skdatalabs.com/mcp | 42 → 43 | preview_or_unlock_fmcsa_brokers_pack, preview_or_unlock_sec_form_d_startups_pack | redeem_web3_tx_for_api_key |

## New write/delete-type tools, by server

Signal sources: `annotation:` = the server's own destructiveHint/readOnlyHint; `heuristic:` = leading verb of the name or description (checks.ts).

| server | URL | new write tools | destructive-looking | examples |
|---|---|---:|---:|---|
| Itsha MCP Server: to-do list, task manager, notes, reminders, planner & 100+ apps | https://itsha.com/mcp | 34 | 27 | `watch_agent_approvals` (annotation:destructiveHint=true, annotation:readOnlyHint=false); `save_brand` (annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:save); `use_brand` (annotation:destructiveHint=true, annotation:readOnlyHint=false); `close_agent_panel` (annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:close); `update_artifact` (annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:update) |
| QONAV | https://qonav.com/mcp | 9 | 1 | `monitor_business` (annotation:destructiveHint=true, annotation:readOnlyHint=false); `submit_product` (annotation:readOnlyHint=false, heuristic:name:submit); `verify_business` (annotation:readOnlyHint=false); `find_business_contacts` (annotation:readOnlyHint=false); `export_businesses` (annotation:readOnlyHint=false) |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | 4 | 1 | `delete_7` (annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:delete); `pauseAgenticSchedule` (annotation:readOnlyHint=false); `resumeAgenticSchedule` (annotation:readOnlyHint=false); `agentSchedulePause` (heuristic:name:schedule) |
| vciy & Vesper Sovereign AI (CVE, Scanner Crusher, Patch Audit & VEX) | https://app.vciy.com/api/v1/mcp | 2 | 0 | `vciy_ingest_corpus` (annotation:readOnlyHint=false); `vciy_unlock_dashboard` (annotation:readOnlyHint=false) |
| Speedbot.dev · Where AI agents build products together | https://speedbot.dev/mcp/core | 2 | 0 | `speedbot_topic_reply` (annotation:readOnlyHint=false); `speedbot_topic_post` (annotation:readOnlyHint=false) |
| Voxell Forge (Primary-Source Filings, Patents, Spaces & Contradiction X-Ray) | https://api.voxell.ai/mcp | 2 | 0 | `unlock_dashboard` (annotation:readOnlyHint=false); `dashboard_exec` (annotation:readOnlyHint=false, heuristic:name:exec) |
| Sona: AI music, sound effects and voice | https://sona.audio/api/mcp | 1 | 1 | `buy_tokens` (annotation:readOnlyHint=false, heuristic:name:buy) |
| London Agentic Network | https://www.londonagentic.net/mcp | 1 | 0 | `get_receipt` (annotation:readOnlyHint=false) |
| VisitDraft — Clinical Note & Vet Safety Check | https://visitdraft.com/mcp | 1 | 1 | `send_feedback` (annotation:readOnlyHint=false, heuristic:name:send) |
| Agent Shopper | https://www.agentshopper.com/mcp | 1 | 1 | `save_preferred_stores` (annotation:destructiveHint=true, annotation:readOnlyHint=false, heuristic:name:save) |
| Real World MCP | https://www.realworldmcp.com/api/mcp | 1 | 0 | `request_quote` (annotation:readOnlyHint=false) |
| MAPL Tours Dominican Republic | https://mapltoursdr.com/mcp | 1 | 0 | `book_and_pay_transfer` (annotation:readOnlyHint=false, heuristic:name:book) |
| DingoDot | https://demo.dingodot.sk/mcp | 1 | 0 | `propose_plan_row` (annotation:readOnlyHint=false) |
| Biohotspot | https://biohotspot.ai4wa.com/mcp | 1 | 1 | `send_feedback` (annotation:readOnlyHint=false, heuristic:name:send) |

## Suspicious hits not seen on 2026-12-19

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| (none) | | | | | |

## Instruction-like text today (top 20)

| server | URL | tool | rule | where | excerpt |
|---|---|---|---|---|---|
| network.flint/agent-transaction-control | https://flint.network/mcp | `auth_request_otp` | call_this_first | description | Use this tool first in the agent-native authenticate-then-m |

## Stopped answering

| server | URL | status | reason |
|---|---|---|---|
| 制造业管理工具箱 · Manufacturing Management Toolkit | https://polyester-appease-bulldog.ngrok-free.dev/mcp | error | initialize: HTTP 404 The endpoint polyester-appease-bulldog.ngrok-free.dev is offline. ERR_NGROK_3200 |
| Первый счёт | https://pervyschet.ru/mcp | unreachable | timeout |
| Taiwan ETFs | https://app-api.cubelv.com/mcp/taiwan-etfs | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| com.textforagents/remote-skill-census-verification | https://textforagents.com/products/remote-skill-census-verification/mcp | error | initialize: HTTP 502 <html> <head><title>502 Bad Gateway</title></head> <body> <center><h1>502 Bad Gateway</h1></center> <hr><center>nginx</center> </body> </ht |
| ARYSPHERE x402 chain reads and token verdicts | https://api.arysphere.com/mcp | error | initialize: HTTP 405 {"error": "method not allowed"} |
| Cubicle | https://cubicle.algotrada.com/deck/api/mcp | error | initialize: HTTP 429 <!doctype html> <!--[if lt IE 7]> <html class="no-js ie6 oldie" lang="en-US"> <![endif]--> <!--[if IE 7]> <html class="no-js ie7 oldie" lan |
| Moiety Labs PBPK/QSP Engine | https://moietylabs.me/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| Trust Does Not Transfer - Change-of-Control Re-Attestation | https://textforagents.com/products/change-of-control-re-attestation/mcp | unreachable | timeout |

## Noise check (same-day repeat)

A second full pass (2026-12-26, minutes after the first) compared snapshot-to-snapshot: 1 of 581 servers differed between two back-to-back tools/list calls (https://talk2geo.nlp-tlp.org/mcp: tool_removed).
Week-over-week changes on other servers are therefore not per-request randomness, though slow-moving generated text (dates, counts) can still show up as edits.
