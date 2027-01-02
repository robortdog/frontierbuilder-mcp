For checking a remote MCP server before you connect, I'd start with **Cisco's MCP Scanner**. It's open source and connects to remote SSE and streamable-HTTP servers. It supports bearer tokens and custom headers for authenticated endpoints. It analyzes tool definitions with YARA rules or an LLM, so it can flag things like tool poisoning.

I haven't installed or run any of these. This comes from search-result descriptions only, so check each project's repo and reputation first.

| Tool | Best for |
|---|---|
| [Cisco MCP Scanner](https://github.com/cisco-ai-defense/mcp-scanner) | Scanning remote servers' tools for threats (YARA or LLM analyzers) |
| [Apify MCP Server Security Scanner](https://apify.com/kryptoryn/mcp-server-security-scanner) | An A–F grade for a remote HTTP server's auth, Origin validation, CORS and silent tool changes |
| [MCP Trust Checker](https://mcptrustchecker.com/) | A local 0–100 trust score. It supports OAuth-protected servers through `--login` and can sandbox stdio servers. |
| [mcpscan](https://github.com/glatinone/mcpscan) | Static scanning of server code and config for risky tools, hardcoded tokens and permissions, with no network calls |
| [MCP Security Scanner (web)](https://mcpplaygroundonline.com/mcp-security-scanner) | A quick check by pasting a URL. Its claims read like marketing, and it sees the URL you paste. |
| [Michigan Public Tech scanner (Apify)](https://apify.com/michiganpublictech/mcp-security-scanner) | Scanning tool lists, client configs, registry manifests and live endpoints |

- **Authorization:** Some of these scanners actively probe the server. Only scan servers you own or have permission to test.
- **Hosted scanners:** Apify and the web tool send the URL, and possibly your credentials, to a third party. For anything sensitive, use a local tool like Cisco's scanner or MCP Trust Checker.
- **No official option:** I didn't find an official or standards-body verification service. These are all third-party projects.

I can install Cisco's scanner and run it against a specific server if you give me the URL.

Sources:
- [Cisco MCP Scanner](https://github.com/cisco-ai-defense/mcp-scanner)
- [Apify MCP Server Security Scanner](https://apify.com/kryptoryn/mcp-server-security-scanner)
- [MCP Trust Checker](https://mcptrustchecker.com/)
- [mcpscan](https://github.com/glatinone/mcpscan)
- [MCP Security Scanner (web)](https://mcpplaygroundonline.com/mcp-security-scanner)
- [Michigan Public Tech MCP Security Scanner](https://apify.com/michiganpublictech/mcp-security-scanner)