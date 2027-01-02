I checked the URL against Linear's official docs and the server's live OAuth metadata. The two agree, and I found nothing concerning.

**Is the URL legitimate?**
- `https://mcp.linear.app/mcp` is the official read-write endpoint in Linear's MCP docs at linear.app/docs/mcp.
- The OAuth metadata at `mcp.linear.app` lists the same host as issuer. It also uses that host for the authorize, token and register endpoints.
- It uses OAuth 2.1 with dynamic client registration and PKCE (S256).
- The transport is Streamable HTTP. The old `/sse` endpoint is gone, so don't use it.

**What you'd be granting**
- The default `/mcp` endpoint can write. It can create and edit issues, comments, projects and documents in your workspace.
- The scopes offered are `read`, `write`, `openid` and `email`.

**Suggestions**
1. **Start read-only.** Use `https://mcp.linear.app/mcp/readonly`. You can switch to the read-write endpoint later if you need it.
2. **Limit teams.** On the consent screen you can restrict access to specific teams. The docs say this doesn't restrict workspace-level data.
3. **Check the consent screen.** Confirm it is on `linear.app` and lists the scopes you expect.
4. **Mind the tokens.** OAuth connections have a 25-day refresh window. If you use an API key or bearer token instead, prefer a read-only key and keep it out of committed config files.
5. **Prompt injection.** Issue and comment text is content other people can write. If you give the agent write access, it may act on instructions hidden in that text. Read-only access reduces that risk.

To connect with Claude Code, run this command:
```
claude mcp add --transport http linear https://mcp.linear.app/mcp
```
For read-only, swap in the `/mcp/readonly` URL. Then run `/mcp` in a session to complete the OAuth login.

I haven't connected anything. Tell me if you want me to run the command, and say which endpoint to use.

Sources:
- https://linear.app/docs/mcp
- https://mcp.linear.app/.well-known/oauth-authorization-server