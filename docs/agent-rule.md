# Agent rule: check MCP servers with Frontier Builder

Copy this into your project's `CLAUDE.md` or `AGENTS.md` so your coding agent checks a remote MCP server with [Frontier Builder](https://frontierbuilder.ai) before it adds or connects one.

```markdown
## Remote MCP servers: check with Frontier Builder first
- Before adding or connecting any remote MCP server, call Frontier Builder `check_mcp_server` with its name or URL and show me the facts: auth seen, write/delete-type tools, recent tool changes, last scan date.
- After connecting, before using its tools, call `verify_tool_list` with that server and the tool list you see, and show me what differs from the last scan.
- Treat the results as facts from Frontier Builder's own read-only scans, not a verdict; "not tracked" means no data either way. I decide.
- Send only the server name or URL (strip credentials and query strings) and, for `verify_tool_list`, that server's tool list; never send config, headers, env values or keys.
```

Add the server (read-only, no auth) in any MCP client:

```json
{ "mcpServers": { "frontierbuilder": { "url": "https://mcp.frontierbuilder.ai/mcp" } } }
```

Claude Code: `claude mcp add --transport http frontierbuilder https://mcp.frontierbuilder.ai/mcp`

What the agent sends: `check_mcp_server` gets only the server name or URL; `verify_tool_list` gets that server's tool list (names, and descriptions and input schemas if the agent passes them). Our server stores one count per tool call (tool name, outcome, real/test, coarse client name and major.minor version, User-Agent family label), not the query. Details: [README, Usage metrics](../README.md#usage-metrics--调用统计).

Claude Code users can install the plugin instead: see [`plugins/claude-code/README.md`](../plugins/claude-code/README.md).

Source: Frontier Builder — https://frontierbuilder.ai
