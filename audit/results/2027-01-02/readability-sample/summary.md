### Agent-readability check 2027-01-02

Hosts of remote MCP servers listed in the official MCP Registry (https://registry.modelcontextprotocol.io): 866 checked, 34 not checked (time budget or HTTP 429/503). Hosts with at least one valid file: 482. Facts only.

| file | HTTP answer | HTTP 2xx | valid (share of hosts checked) | invalid 2xx | spec versions |
|---|---:|---:|---:|---:|---|
| /.well-known/ai-catalog.json | 860 | 182 | 138 (15.9%) | 44 | 1.0: 96, 0.9: 32 |
| /.well-known/mcp/server-card.json | 856 | 207 | 168 (19.4%) | 39 | https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json: 50, https://static.modelcontextprotocol.io/schemas/mcp-server-card/v1.json: 9, https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json: 4, https://modelcontextprotocol.io/schemas/server-card.json: 2, https://modelcontextprotocol.io/schemas/server-card/v1.0: 1 |
| /llms.txt | 852 | 480 | 435 (50.2%) | 45 |  |
| server cards listed by a catalog (94 catalogs) | 107 | 107 | 106 (12.2%) | 1 | https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json: 100, https://modelcontextprotocol.io/schemas/server-card.json: 1, https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json: 1 |

