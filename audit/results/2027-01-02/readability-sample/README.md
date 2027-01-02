# Agent-readability check: first sample run, 2027-01-02

Dry run, run locally (not on GitHub Actions). Nothing was published to drift-data.

- Server list: the official MCP Registry (https://registry.modelcontextprotocol.io), 114,460 entries and 82,000 unique
  remote URLs. An empty data dir was planned with the workflow's settings (`--add 20000 --max-per-site 300`):
  17,992 servers in 12 shards, 15,333 distinct hosts after the 50-hosts-per-site cap (749 deferred). See `plan.json`.
- Sample: the first 300 hosts of shards 0, 5 and 9, so 900 hosts. The three shards ran in parallel, at concurrency 5 each.
- Time: 88, 90 and 93 s per 300 hosts (`shard-*-meta.json`), about 0.3 s per host per shard.

| file | HTTP answer | HTTP 2xx | valid | invalid 2xx |
|---|---:|---:|---:|---:|
| /.well-known/ai-catalog.json | 860 | 182 | 138 | 44 |
| /.well-known/mcp/server-card.json | 856 | 207 | 168 | 39 |
| /llms.txt | 852 | 480 | 435 | 45 |
| server cards listed by a catalog (94 catalogs) | 107 | 107 | 106 | 1 |

- 866 hosts were checked and 34 were not. Those 34 were left because their site answered HTTP 429/503 to one of its
  hosts. 482 hosts have at least one valid file.
- Spec versions seen: ai-catalog `specVersion` 1.0 on 96 hosts and 0.9 on 32. Server cards mostly name a `$schema`
  URL; the most common is `https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json` (50 hosts).
- Facts only, no scores. Full counts: `counts.json`. First trend row: `trend.json`.
