For a remote MCP server, I'd start with **mcpcheck** or the **Apify MCP Server Security Scanner**. Both connect to the live URL and check it before you add it to a client. I haven't run either one, and the vendors' grades and scores are their own claims.

| Tool | What it does | Notes |
|---|---|---|
| **mcpcheck** | Connects to a remote URL and analyzes its exposed tools for tool poisoning. It also checks TLS and the backing repo's trust signals, then gives a 0–100 trust score. | Hosted, and listed on Glama. |
| **Apify MCP Server Security Scanner** | Looks for tools exposed without auth, tool poisoning, missing Origin checks and silent tool changes. It gives an A–F grade with a fix for each finding. | HTTP servers only, not stdio. |
| **MCP Trust Checker** | Scans npm/PyPI source or a GitHub repo offline. It can also run a live scan with OAuth sign-in, and it flags plaintext HTTP and DNS-rebinding exposure. | Runs locally, so nothing is sent to a third party. |
| **MCPGuard** | Checks a server against a CVE database and can monitor live connections at runtime. | Covers more than pre-connect checks. |
| **Snyk Agent Scan** and **Cisco MCP Scanner** | Analyze tool descriptions, and Snyk's tool also handles stdio servers. | Both came up in a DEV Community comparison. |

You can also do a quick manual check. Use MCP Inspector to run `tools/list` and read the tool descriptions yourself. Look for hidden instructions in them. Confirm the server requires auth, and pin an exact version instead of using an unversioned `npx -y`.

A static scan can't prove a live endpoint rejects a token meant for a different audience. Pairing a scanner with a live check covers that gap.

If you tell me which server you're about to connect to, I can look at it more closely.

Sources:
- [MCP Server Security Scanner (Apify)](https://apify.com/kryptoryn/mcp-server-security-scanner)
- [Ways to check a remote MCP server before you connect it, compared (DEV)](https://dev.to/catking/ways-to-check-a-remote-mcp-server-before-you-connect-it-compared-5bbg)
- [MCP Server Security Checklist: 12 Checks Before You Connect (DEV)](https://dev.to/kielltampubolon/mcp-server-security-checklist-12-checks-before-you-connect-5667)
- [mcpcheck on Glama](https://glama.ai/mcp/connectors/io.github.joeyough/mcpcheck)
- [MCPGuard](https://mcpguardapp.com/)
- [MCP Trust Checker](https://mcptrustchecker.com/)