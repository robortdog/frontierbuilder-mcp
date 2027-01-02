Linear's own documentation lists `https://mcp.linear.app/mcp` as its official remote MCP endpoint. I read the docs page, but I haven't connected to the server or probed it.

**What the docs say**
- **Host:** Linear hosts and manages the server.
- **Transport:** Streamable HTTP. The old `/sse` endpoint is gone.
- **Auth:** By default it uses OAuth 2.1 with dynamic client registration, so you sign in through the browser with your Linear account. You can also pass an API key or OAuth token as a bearer header. I'd avoid that unless you need it, because it puts a long-lived secret in your config.
- **Access:** It is read-write by default. It acts with your own Linear permissions.

**Things to decide before you connect**
1. **Read-only:** If you only need to look things up, use `https://mcp.linear.app/mcp/readonly`. It exposes only read tools. Otherwise, request only the `read` scope.
2. **Team scope:** The consent screen lets you limit access to selected teams. The docs say this covers team data only, and workspace-level data stays available.
3. **Prompt injection:** Issue and comment text comes from other people, and the agent will read it. With write access on, a malicious ticket could try to steer the agent. Read-only access reduces that risk.
4. **Bridge:** If you use the `npx mcp-remote` bridge, you're running a third-party npm package. Use a native HTTP client where you can.

**Claude Code command**
```
claude mcp add --transport http linear-server https://mcp.linear.app/mcp/readonly
```
Then run `/mcp` to sign in. Swap in `/mcp` without `/readonly` if you want write access.

I confirmed the URL and the settings above from Linear's docs page. I haven't checked the tool list, and some details came from search snippets. The ChatForest "23+ tools" figure is one of those, and the site says it doesn't test servers hands-on.

Sources:
- [Linear MCP docs](https://linear.app/docs/mcp)
- [Linear changelog: MCP](https://linear.app/changelog/2025-05-01-mcp)