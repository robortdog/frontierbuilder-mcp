For checking a remote MCP server before you connect, I'd start with **MCP Trust Checker**. I haven't run it or verified how accurate it is.

- **Command:** `npx mcptrustchecker scan https://host/mcp`. Add `--login` if the server uses OAuth.
- **What it checks:** the endpoint's auth, TLS, CORS and tool list. It also scans each tool for poisoning, prompt injection, hidden Unicode, embedded secrets and dangerous capabilities.
- **Output:** a verdict of `safe_to_connect`, `connect_with_caution` or `do_not_connect`.
- **Cost:** the full scan is paid.

**Alternatives**
- **MCPGuard** is another hosted "scan before you connect" service.
- **Snyk Agent Scan** and **Cisco's MCP Scanner** scan tool descriptions. One guide suggests listing the server's tools with MCP Inspector first, then scanning the descriptions with one of these.
- **mcp-scan** is an open-source CLI that works offline from a config file. It doesn't execute or fetch anything from the scanned input, and it redacts secrets.
- **Manual checklist:** the DEV Community "12 Checks Before You Connect" guide covers pinning an exact version and reviewing what credentials and files the server could reach.

**Caveats**
- These results come mostly from vendor pages and blogs, and I didn't test any of the tools.
- One article says NSA guidance from May 2026 names MCP Scanner, Ramparts, CyberMCP and Proximity. I found that in only one secondary source and haven't confirmed it.
- A scan can't prove a server is safe. Connect with least-privilege credentials either way.

I can run one of these against a specific server URL if you give me one. I'd check with you first, since a hosted scanner would receive that URL.

Sources:
- [MCP Security Scanner — Free Offline Trust Score for MCP Servers](https://mcptrustchecker.com/)
- [How to Scan an MCP Server: Free Step-by-Step Guide](https://mcptrustchecker.com/blog/how-to-scan-mcp-server)
- [MCPGuard — Scan MCP Servers Before You Connect](https://mcpguardapp.com/)
- [mcp-scan — CLI Security Scanner for MCP Servers](https://vikasudasi.github.io/blog/2026/mcp-scan/)
- [MCP Server Security Checklist: 12 Checks Before You Connect](https://dev.to/kielltampubolon/mcp-server-security-checklist-12-checks-before-you-connect-5667)
- [Scan an MCP server before you connect it](https://dev.to/vikram1318/scan-an-mcp-server-before-you-connect-it-5a2k)
- [MCP server assessment](https://dev.to/shubhampalriwala/mcp-server-assessment-how-to-assess-an-mcp-server-before-you-connect-it-and-once-it-runs-in-2e34)
- [Best MCP Server Security Tools Before Installation (2026)](https://www.cloudspress.com/checks-to-run-on-an-mcp-server-before-you-connect/)