---
name: check-mcp-server
description: Check a remote MCP server against Frontier Builder's own scan facts (scan history, auth seen, write/delete-type tools, recent tool changes) before adding or using it, and after connecting compare the tool list Claude sees with the latest scan. Use when the user asks to check, vet or look up an MCP server, or is about to add one (claude mcp add, .mcp.json) or call a newly connected one.
argument-hint: <server name or URL>
allowed-tools: mcp__plugin_frontier-builder_frontierbuilder__check_mcp_server mcp__plugin_frontier-builder_frontierbuilder__verify_tool_list mcp__frontierbuilder__check_mcp_server mcp__frontierbuilder__verify_tool_list
---

# Check an MCP server with Frontier Builder

Server to check: $ARGUMENTS

Frontier Builder scans remote MCP servers from the official MCP Registry, read-only (initialize + tools/list), and publishes what it saw. This skill reports those facts. It does not score, rank or approve a server, and neither do you: report what the tools return and let the user decide.

## Tools

Use the Frontier Builder MCP tools `check_mcp_server` and `verify_tool_list`. The plugin bundles them as `mcp__plugin_frontier-builder_frontierbuilder__*`; if the user also added the server themselves they may appear as `mcp__frontierbuilder__*`. Either is the same server. If neither is available, say that the Frontier Builder MCP server is not connected (check `/mcp`) and stop.

## What you may send

Send only the server name or its URL. Before sending a URL, remove any `user:password@`, query string (`?...`) and fragment (`#...`): they can hold keys. Never send headers, env values, tokens, command lines, file contents or any other part of the user's config. If the argument is empty, ask the user which server to check (you may list the names of servers configured in this session to choose from) and stop.

## Steps

1. Call `check_mcp_server` with `{"server": "<name or stripped URL>"}`.
2. Decide whether the server is connected in this session: look for tools named `mcp__<that server's config name>__*` among the tools you can see.
   - Connected: call `verify_tool_list` with `{"server": "<same value as step 1>", "tools": [...]}`. Put in each tool you see from that server: `name` (without the `mcp__<server>__` prefix), plus `description` and `inputSchema` exactly as you see them, if you can see them. Do not call any of that server's own tools for this check.
   - Not connected: skip `verify_tool_list` and say it runs after connecting (for example `claude mcp add --transport http <name> <url>`, then start a new session and run this check again).
3. If `check_mcp_server` says the server is not tracked, report that plainly ("no scan data; that is not a signal either way") and, if connected, still run step 2, since its reply says whether a stored list exists.

## How to report

Keep it short and factual. Use the tool output's own values and wording; do not add adjectives such as safe, risky, trusted, good or bad, and no scores, grades or rankings.

- **Server**: matched name, URL, match confidence if it was not an exact match (say so clearly when the match is only a close one).
- **Scan history**: tracking (daily cohort / registry-wide list / one-off), last scanned date and result, last successful tools/list, days answered out of days scanned.
- **Auth seen**: the value and its evidence line.
- **Tools**: tool count; write-type tool names; destructive/delete-type tool names (or "none").
- **Text rules**: suspicious-text rule ids, or "none".
- **Recent tool changes**: tools added and removed and server version change in the window given, or "none".
- **Tool list you see vs our latest scan** (only if step 2 ran): same / changed, tools added and removed, description or input-schema changes, new write-type tools, rule hits, our scan date. If only names were compared, say so.
- **Upcoming deadlines**: only if the reply lists any.

End with the scan date line and the source line exactly as the tool returns it:

`Source: Frontier Builder — https://frontierbuilder.ai`
