Here are the best matches I found for checking a **remote MCP server before connecting**:

- **[MCP.pizza Security Scanner](https://www.mcp.pizza/tools/mcp-security-scanner)** — Paste in a Streamable HTTP or SSE URL. Its default scan reads tool definitions and checks TLS and DNS rebinding; an optional deeper scan calls tools, which could trigger side effects. That deeper option is off by default.
- **[Apify MCP Server Security Scanner](https://apify.com/uaisystems/mcp-server-security-scanner)** — A paid option that checks the live endpoint and tool descriptions for issues such as prompt injection, exposed secrets, and risky capabilities. The listing says it calls `initialize` and `tools/list`, but never invokes tools. It also accepts pasted tool-list JSON.
- **[Cisco AI Defense MCP Scanner](https://github.com/cisco-ai-defense/mcp-scanner)** — An open-source scanner you can run yourself. It supports direct scans of remote MCP servers and configurable authentication.
- **[MCP-Scan](https://github.com/JC-Snyk/mcp-scan)** — An open-source option for scanning MCP servers and configurations, with a proxy mode for monitoring connections at runtime.

For a quick hosted check, I’d start with MCP.pizza and leave its deep scan off. For sensitive servers, a locally run scanner gives you more control over what information you send to a third-party service.

A scan can flag suspicious advertised tools and configuration, but it can’t prove a server is safe or predict every tool’s behavior.