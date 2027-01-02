For checking a remote MCP server before you connect, I'd start with **Cisco AI Defense's mcp-scanner**. It's an open-source CLI that scans remote SSE and streamable-HTTP servers. It supports bearer tokens and custom headers, and it looks for prompt injection, malicious tool patterns, and supply-chain risks. I haven't run any of these tools, and this comes from search results only. Read each project's docs before you rely on one.

**Tools for scanning remote servers**
- **Cisco mcp-scanner** is the one described above. It uses YARA rules and LLM-based analysis.
- **MCP Trust Checker** runs locally and gives a 0–100 trust score. A `--login` flag lets it scan OAuth-protected remote servers, and it outputs SARIF for CI.
- **MCP Security Scanner (browser)** is a free web tool. You paste a server URL and it runs 30+ checks on auth, transport, CORS, and headers. It's the quickest to try, but you'd be sending the URL to a third party.
- **Apify MCP Security Scanner** is hosted. It checks for unauthenticated tools, tool poisoning, missing Origin checks, and CORS issues. It also flags silent tool changes and grades servers A to F. It covers HTTP endpoints only, not stdio.

**Tools for checking config and supply chain**
- **mcpscan (glatinone)** is a static local scanner that makes no network calls. It flags remote servers with no auth and notices when a server's domain changes between runs.
- **Michigan Public Tech MCP Security Scanner** reads configs and manifests. It can also scan live endpoints if you enable remote discovery and confirm you're authorized.

Several of these tools say to scan only servers you own or have permission to test. For a third-party server, a config-level check like mcpscan is safer, or you can ask the provider first.

Sources:
- [Apify MCP Server Security Scanner](https://apify.com/kryptoryn/mcp-server-security-scanner)
- [glatinone/mcpscan](https://github.com/glatinone/mcpscan)
- [Michigan Public Tech MCP Security Scanner](https://apify.com/michiganpublictech/mcp-security-scanner)
- [cisco-ai-defense/mcp-scanner](https://github.com/cisco-ai-defense/mcp-scanner)
- [MCP Security Scanner (browser)](https://mcpplaygroundonline.com/mcp-security-scanner)
- [MCP Trust Checker](https://mcptrustchecker.com/)