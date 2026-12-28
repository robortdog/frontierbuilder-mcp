# MCP schema drift — 2026-12-28 → 2026-12-28.1430

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-28 | 586 |
| Still answer on 2026-12-28.1430 | 567 |
| … now `error` | 10 |
| … now `auth_required` | 8 |
| … now `unreachable` | 1 |
| Changed anything visible | 4 |
| Breaking changes | 0 on 0 servers |
| New write/delete-type tools | 0 on 0 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: description_changed 3, param_added_optional 24

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| GreenlandAI | https://mcp.greenlandai.ai/mcp | 0 | 23 | param_added_optional 23 |
| Strale Web Page Reader | https://api.strale.io/mcp/web-reader?src=mcp-registry | 0 | 2 | description_changed 1, param_added_optional 1 |
| Speedbot.dev · Where AI agents build products together | https://speedbot.dev/mcp/core | 0 | 1 | description_changed 1 |
| StudyQA study abroad catalog | https://studyqa.com/api/mcp | 0 | 1 | description_changed 1 |

## Breaking changes (top 30)

| server | URL | kind | tool | param |
|---|---|---|---|---|
| (none) | | | | |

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
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"ZdGAdNHvQvOEWWTWg4a9AQ"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Systim MCP by usefulapi | https://systim.usefulapi.io/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/error-1015/","title":"Error 101 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| Execute api-quota-balancer-mcp | https://api.m2mcent.com/api-quota-balancer-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::rjgbl-1798468490053-e908223459d8 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| SUSEP: Empresas | https://api.mcp.ai/p_susep_empresas | unreachable | timeout |
| WebRobot AI Lab | https://mcp-pro.webrobot.eu/mcp | auth_required | initialize: HTTP 401 + WWW-Authenticate |
| ARC Public Record — ARC Open Governance | https://arc-public-record.fly.dev/mcp | error | initialize: HTTP 502 |
| US Earthquake Risk & Alerts MCP | https://us-earthquake-alerts-mcp.donniertf.workers.dev/mcp | error | initialize: HTTP 429 {"type":"https://developers.cloudflare.com/support/troubleshooting/http-status-codes/cloudflare-1xxx-errors/","title":"Error 1027: This web |
| Execute cloudscale-sim-mcp | https://api.m2mcent.com/cloudscale-sim-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::vdfqg-1798468650183-040ca5360da8 |
| Execute carbon-tax-compliance-mcp | https://api.m2mcent.com/carbon-tax-compliance-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::rjgbl-1798468657962-b37e6a023748 |
| Execute agile-sprint-mcp | https://api.m2mcent.com/agile-sprint-mcp/sse | error | GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED pdx1::dgfbl-1798468672434-c377c088c161 |
