For checking a remote MCP server before you connect, I'd start with **Cisco's mcp-scanner**. Its `remote` subcommand scans SSE and streamable-HTTP servers by URL, and it accepts bearer tokens and custom headers. I haven't run any of these tools. This comes from search results, mostly vendor and community pages.

**Other options**
- **DevLab mcp-scanner** scans a remote URL, a source tree, or an npm/PyPI package. Its output lists what it couldn't check, which helps you judge how far to trust a clean result.
- **mcp-server-scanner (PyPI)** scans remote HTTP/SSE servers. It has a strict SSRF mode (`--no-allow-private-ips`) that suits CI.
- **Snyk agent-scan** reads your local agent configs and scans the servers listed there. It connects to the configured URLs using their configured headers, so check those URLs first.
- **Proximity** lists a server's tools, prompts and resources. It can pair with the NOVA rule engine to flag prompt-injection patterns.
- **MCP Security Scanner (browser tool)** lets you paste a URL and runs 30+ checks. The claims are vendor-stated.
- **MCP Server Security Scanner (Apify)** is passive and read-only, and it only supports HTTP servers. It checks for tools exposed without auth, tool poisoning, and "rug pulls", where tool descriptions change after you approve them. Its listing says to scan only servers you own or have permission to test.

**Caveats**
- Scanning a server means connecting to it, so the scan itself is a connection. Use a throwaway token, or none, and don't scan servers you aren't authorized to test.
- Treat results as a triage signal, not a verdict. One 2026 comparison on 10 remote servers included a false positive.
- Rug pulls can happen after the scan, so rescan periodically, or pin and review tool descriptions.

I can install one and run it against a specific server if you'd like.

Sources:
- [Cisco AI Defense mcp-scanner](https://github.com/cisco-ai-defense/mcp-scanner)
- [DevLab mcp-scanner](https://github.com/devlab-group/mcp-scanner)
- [mcp-server-scanner on PyPI](https://pypi.org/project/mcp-server-scanner/0.2.1/)
- [Snyk agent-scan](https://github.com/snyk/agent-scan)
- [Proximity (Help Net Security)](https://www.helpnetsecurity.com/2025/10/29/proximity-open-source-mcp-security-scanner/)
- [MCP Security Scanner (browser tool)](https://mcpplaygroundonline.com/mcp-security-scanner)
- [MCP Server Security Scanner (Apify)](https://apify.com/kryptoryn/mcp-server-security-scanner)
- [MCP Server Security Audit 2026](https://appsecsanta.com/research/mcp-server-security-audit-2026)