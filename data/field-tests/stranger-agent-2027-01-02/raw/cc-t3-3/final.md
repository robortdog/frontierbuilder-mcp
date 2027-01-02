**My recommendation is Cisco's open-source MCP Scanner, with Snyk's MCP-Scan as a second option.** I didn't install or run any of these, and I haven't checked how well they're maintained.

**Cisco MCP Scanner**
- It has a `remote` mode that scans a remote MCP server over SSE or streamable HTTP. It accepts a bearer token if the server needs one.
- It combines YARA rules, an LLM-based analyzer and the Cisco AI Defense API to flag malicious tool definitions.
- It's a Python package on PyPI (`cisco-ai-mcp-scanner`).

**Snyk / Invariant MCP-Scan**
- It scans both local STDIO servers and remote HTTP/SSE servers for tool poisoning, prompt injection and toxic flows.
- A Cloud Security Alliance note says Invariant wound down its hosted service in January 2026 and the project moved under Snyk. Check its current status before relying on it.

**Other options**
- **[mcpscan CLI](https://pypi.org/project/mcpscan-cli/):** Aimed at vetting a server before you install it. It checks for tool poisoning, command injection, risky permissions and leaked secrets.
- **[trustmcp](https://pypi.org/project/trustmcp/):** Scores a server from A to F and exports SARIF.
- **[Ramparts](https://hub.docker.com/mcp/server/ramparts/overview):** A YARA-based and static-analysis scanner.
- **[AegisAudit on Apify](https://apify.com/aegisaudit/mcp-server-security-scanner.md):** A hosted scanner for remote servers. It also pins SHA-256 hashes of tool definitions to catch "rug pulls", where tools change after you approve them.
- **[Apify MCP Tool Poisoning Scanner](https://apify.com/bigochelo/mcp-poisoning-scanner):** A hosted, paid scanner that reads a server's tool, prompt and resource definitions for hidden instructions.

**Caveats**
- A scan is a point-in-time check, so a server can change afterward. Use a tool that pins tool hashes, or re-scan periodically.
- Hosted scanners receive your server URL and possibly a token. Use a throwaway or least-privilege token when you scan.
- The scanners are young, and their detection claims come from their own docs.

I can install Cisco's scanner and run it against a server URL if you'd like. I'd do that in an isolated directory.

Sources:
- [Cisco mcp-scanner (GitHub)](https://github.com/cisco-ai-defense/mcp-scanner)
- [cisco-ai-mcp-scanner (PyPI)](https://pypi.org/project/cisco-ai-mcp-scanner/)
- [mcp-scan (PyPI)](https://pypi.org/project/mcp-scan/0.3.36/)
- [Snyk Labs: detect tool poisoning](https://labs.snyk.io/resources/detect-tool-poisoning-mcp-server-security/)
- [CSA RiskRubric MCP Scanner spec](https://labs.cloudsecurityalliance.org/agentic/csa-research-note-riskrubric-mcp-scanner-spec-20260327/)
- [mcpscan CLI (PyPI)](https://pypi.org/project/mcpscan-cli/)
- [trustmcp (PyPI)](https://pypi.org/project/trustmcp/)
- [Ramparts (Docker Hub)](https://hub.docker.com/mcp/server/ramparts/overview)
- [AegisAudit (Apify)](https://apify.com/aegisaudit/mcp-server-security-scanner.md)
- [MCP Tool Poisoning Scanner (Apify)](https://apify.com/bigochelo/mcp-poisoning-scanner)