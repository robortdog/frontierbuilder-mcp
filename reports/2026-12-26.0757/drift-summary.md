# MCP schema drift — 2026-12-26.0137 → 2026-12-26.0757

Mode: **full**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.

## Headline numbers

| | count |
|---|---:|
| Servers that answered tools/list on 2026-12-26.0137 | 581 |
| Still answer on 2026-12-26.0757 | 571 |
| … now `auth_required` | 8 |
| … now `error` | 1 |
| … now `unreachable` | 1 |
| Changed anything visible | 8 |
| Breaking changes | 0 on 0 servers |
| New write/delete-type tools | 0 on 0 servers |
| New suspicious hits | 0 on 0 servers |
| New instruction-like text | 0 servers |

Change kinds: output_schema_changed 5, tool_added 3, description_changed 5, param_added_optional 1

## What could and could not be compared

Compared:
- full tool lists on both sides

## Changed servers

| server | URL | breaking | changes | kinds |
|---|---|---:|---:|---|
| GoInsider — KR/US/JP Equity & Insider Intelligence | https://agent.goinsider.kr/mcp | 0 | 5 | description_changed 2, output_schema_changed 3 |
| Nursing Mastery Jobs | https://www.nursingmastery.com/mcp | 0 | 2 | output_schema_changed 2 |
| AgentStall: Africa and global data for agents | https://agentstall.padawanconsulting.com/mcp | 0 | 2 | tool_added 2 |
| APICK 개인통관고유부호 조회 | https://apick.app/mcp/get-pccc | 0 | 1 | description_changed 1 |
| kiddinglab | https://www.kiddinglab.com/mcp | 0 | 1 | description_changed 1 |
| FareDice | https://faredice.com/mcp | 0 | 1 | param_added_optional 1 |
| APICK 운전면허 벌점 조회 결과 | https://apick.app/mcp/get-license-fine-penalty-points | 0 | 1 | description_changed 1 |
| SalesJobs.Now | https://salesjobs.now/api/mcp | 0 | 1 | tool_added 1 |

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
| bard0 design | https://bard0.com/mcp | auth_required | initialize: HTTP 403 |
| Grey Tabby Golf | https://tabbygolf.com/mcp | auth_required | initialize: HTTP 403 |
| ReaperOracle Agent Data | https://agentrails-production.up.railway.app/mcp | error | initialize: HTTP 404 {"status":"error","code":404,"message":"Application not found","request_id":"bLP0_MAWT8qkSIqzo3UVLg"} |
| dEdge Solana Wallet Research | https://app.dedge.pro/mcp | auth_required | initialize: HTTP 403 |
| TokenBel Financial Data | https://mcp.tokenbel.dev/mcp | auth_required | initialize: HTTP 403 |
| Syrup Table | https://syrup.run/mcp | auth_required | initialize: HTTP 403 |
| VoxelDraft – AI Voxel Modeling | https://voxeldraft.com/api/mcp | auth_required | initialize: HTTP 403 |
| sampleimg | https://sampleimg.com/mcp | auth_required | initialize: HTTP 403 |
| PropertyLabs | https://propertylabs.org/mcp | auth_required | initialize: HTTP 403 |
| Folkroom — Archive of Living Traditions | https://folkroom.org/api/mcp | unreachable | timeout |
