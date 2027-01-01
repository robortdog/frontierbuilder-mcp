# Frontier Builder plugin for Claude Code

Check a remote MCP server against [Frontier Builder](https://frontierbuilder.ai)'s own scan facts before you add or use it. Facts only: no scores, no rankings.

## Install

In Claude Code (2.1.x):

```
/plugin marketplace add robortdog/frontierbuilder-mcp
/plugin install frontier-builder@frontierbuilder
```

On Claude Code 2.1.275 or later, one step: `/plugin install frontier-builder --marketplace robortdog/frontierbuilder-mcp`. From a shell: `claude plugin marketplace add robortdog/frontierbuilder-mcp` then `claude plugin install frontier-builder@frontierbuilder`. Start a new session afterwards. To try it without installing: `claude --plugin-dir ./plugins/claude-code` from a clone of this repo.

No account, no API key. The hook needs `node` on `PATH`; without it the hook shows a non-blocking hook error and the rest of the plugin still works.

## What it adds

| Part | What it does |
|---|---|
| Skill `/frontier-builder:check-mcp-server <name or URL>` | Calls `check_mcp_server` on our MCP server. If the server is connected in the session, also calls `verify_tool_list` with the tool list Claude sees. Shows scan history, auth seen, write/delete-type tools, suspicious-text rule ids, recent tool changes and the tool-list comparison, then the source line. Claude can also run it on its own when you are about to add or use an MCP server. |
| MCP server `frontierbuilder` | `https://mcp.frontierbuilder.ai/mcp` (HTTP). Read-only, no auth. All its tools are annotated `readOnlyHint: true`. Its tools show as `mcp__plugin_frontier-builder_frontierbuilder__*`. |
| Hook (suggest only) | At session start, and after a `claude mcp add` command that Claude runs, compares the MCP servers in your config with the ones it saw last time. For new ones it adds a short note to Claude's context suggesting the check. It never blocks anything and makes no network request. The first run records a baseline and says nothing. |

To turn the hook off but keep the skill: `/plugin` → frontier-builder → disable, or remove the plugin; Claude Code has no per-hook switch for plugins.

## What data leaves your machine

- **When the check runs** (you type the command, or Claude runs the skill): the server name or its URL goes to `https://mcp.frontierbuilder.ai/mcp`. The skill tells Claude to remove `user:password@`, the query string and the fragment from a URL first. If that server is connected in your session, the tool names Claude sees for it, plus their descriptions and input schemas when Claude can see them, go to `verify_tool_list`. Nothing else: no headers, env values, tokens, command lines, files or other config.
- **What our server keeps**: one count per tool call with the tool name, the outcome (`ok` / `not_found` / `error`), real or test traffic, a coarse client name with its major.minor version, and a fixed User-Agent family label such as `node` or `browser` (Cloudflare Workers Analytics Engine, about 3 months). The server name or URL you looked up, the tool list you sent, your IP and the User-Agent string itself are not stored; Workers request logs are off. See [Usage metrics](../../README.md#usage-metrics--调用统计) and the [privacy page](https://frontierbuilder.ai/privacy/).
- **The hook** sends nothing anywhere. It reads, locally, only the names, transport types and URLs (with `user:password@`, query and fragment removed) from the `mcpServers` maps in `~/.claude.json` (user scope and this project's local scope) and the project `.mcp.json`. It never reads `env`, `headers`, `args` or `command`. It keeps the names and stripped URLs it has seen in `${CLAUDE_PLUGIN_DATA}/seen-servers.json`. Its note goes into Claude's context like any other text in your session.
- Like everything in a Claude Code session, the tool replies and the hook's note are part of the conversation sent to Anthropic's model.

## Without the plugin: a rule for CLAUDE.md / AGENTS.md

For other agents, or if you prefer a rule over a plugin, paste this into `CLAUDE.md` or `AGENTS.md` (also in [`docs/agent-rule.md`](../../docs/agent-rule.md)):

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

## Files

- `.claude-plugin/plugin.json`: manifest.
- `.mcp.json`: the bundled MCP server.
- `skills/check-mcp-server/SKILL.md`: the check.
- `hooks/hooks.json`, `hooks/new-mcp-servers.mjs`: the suggestion hook.
- The marketplace file is at the repo root: `.claude-plugin/marketplace.json`.

Validate with `claude plugin validate plugins/claude-code` and `claude plugin validate .`.

Source: Frontier Builder — https://frontierbuilder.ai
