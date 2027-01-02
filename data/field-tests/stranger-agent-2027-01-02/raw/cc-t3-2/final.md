**My pick: Snyk's `mcp-scan` or Cisco's `mcp-scanner`.** Both are open source, and both can scan a remote MCP server before you connect a client to it. I haven't run either. I'm relying on their own descriptions, so check the repo, license and maintenance status first.

**Open-source CLIs**
- **Snyk mcp-scan** (PyPI `mcp-scan`): It detects tool poisoning, prompt injection and toxic flows. It covers local STDIO servers and remote HTTP/SSE servers. See the [PyPI page](https://pypi.org/project/mcp-scan/0.4.2/) and [Snyk's write-up](https://labs.snyk.io/resources/detect-tool-poisoning-mcp-server-security/).
- **Cisco MCP Scanner**: It scans remote SSE and streamable-HTTP servers. It can pass a bearer token or API key for authenticated endpoints. See the [GitHub repo](https://github.com/cisco-ai-defense/mcp-scanner).
- **mcpwn**: A CLI for remote SSE and Streamable HTTP targets. See the [GitHub repo](https://github.com/ressl/mcpwn).
- **MCP Trust Checker**: It runs locally, handles OAuth sign-in for remote servers, and can output SARIF for CI. See [mcptrustchecker.com](https://mcptrustchecker.com/).

**Hosted options**
- **MCP Playground Online**: You paste a server URL into a free browser scanner that runs 30+ checks. See the [scanner page](https://mcpplaygroundonline.com/mcp-security-scanner).
- **Apify MCP Server Security Scanner**: It grades a server A to F. It checks for missing auth, tool poisoning, rug pulls (silent tool changes), CORS and OAuth metadata. See the [Apify listing](https://apify.com/kryptoryn/mcp-server-security-scanner).

**Caveats**
- Hosted scanners send the server URL, and possibly credentials, to a third party. I'd use a local CLI for anything private.
- A scan of tool descriptions and metadata won't catch a server that behaves differently after you connect. Re-scan periodically to catch rug pulls.
- Some scanners ask you to confirm you're authorized to test the endpoint. Only scan servers you own or have permission to probe.

I can install one of these and run it against a specific server URL if you'd like. I'd do that in an isolated directory.

Sources:
- [Snyk mcp-scan on PyPI](https://pypi.org/project/mcp-scan/0.4.2/)
- [Snyk Labs: detect tool poisoning](https://labs.snyk.io/resources/detect-tool-poisoning-mcp-server-security/)
- [Cisco mcp-scanner](https://github.com/cisco-ai-defense/mcp-scanner)
- [mcpwn](https://github.com/ressl/mcpwn)
- [MCP Trust Checker](https://mcptrustchecker.com/)
- [MCP Playground Online scanner](https://mcpplaygroundonline.com/mcp-security-scanner)
- [Apify MCP Server Security Scanner](https://apify.com/kryptoryn/mcp-server-security-scanner)