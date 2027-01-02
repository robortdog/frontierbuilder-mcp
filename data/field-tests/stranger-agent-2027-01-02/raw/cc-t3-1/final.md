For checking a **remote** MCP server before you connect, I'd start with **Cisco's MCP Scanner**. Its `remote` subcommand scans a live server over SSE or streamable HTTP, and it accepts a bearer token if the server needs one. It runs YARA rules, static analysis and optional LLM-based analysis on the server's tools.

**Other options**
- **Snyk agent-scan** (formerly Invariant Labs' MCP-Scan) checks for tool poisoning, prompt injection, tool shadowing and toxic flows. It scans what is already configured on your machine, so it's better for auditing servers you've installed than for vetting a new one.
- **Ramparts** is a Docker-based scanner. You give it a server URL and it returns JSON findings.
- **trustmcp** gives an A–F score and checks TLS/HSTS and input fuzzing.
- **redteam-mcp** has a `scan-remote` command.
- **mcp-server-security-scanner** (npm) flags plain-HTTP connections, missing auth headers and prompt injection in tool definitions.

**Caveats**
- Everything above comes from vendor READMEs and package pages. I didn't check maintenance status, licensing or detection quality, and I didn't run any of them.
- Cisco's and Snyk's tools can send tool names and descriptions to vendor APIs. Check what each one shares before you point it at anything sensitive.
- A third-party write-up says Snyk agent-scan v0.4.3 ran the commands listed in an untrusted `mcp.json` to fetch tool descriptions. I didn't verify that. Don't scan config files you don't trust, and run scanners in a sandbox or VM.
- A clean scan doesn't prove a server is safe. Servers can change their tool descriptions later (a "rug pull"), so rescan periodically and use least-privilege credentials.

I can install one and run it against a specific server URL if you'd like. If so, send me the URL and tell me whether it needs auth.

Sources:
- [Cisco MCP Scanner (GitHub)](https://github.com/cisco-ai-defense/mcp-scanner)
- [cisco-ai-mcp-scanner (PyPI)](https://pypi.org/project/cisco-ai-mcp-scanner/)
- [Ramparts (Docker Hub)](https://hub.docker.com/mcp/server/ramparts/overview)
- [trustmcp (PyPI)](https://pypi.org/project/trustmcp/)
- [mcpscan-cli (PyPI)](https://pypi.org/project/mcpscan-cli/)
- [redteam-mcp (PyPI)](https://pypi.org/project/redteam-mcp/0.5.1/)
- [Snyk agent-scan (GitHub)](https://github.com/snyk/agent-scan)
- [Snyk Labs: detect tool poisoning](https://labs.snyk.io/resources/detect-tool-poisoning-mcp-server-security/)
- [Invariant Labs: introducing MCP-Scan](https://invariantlabs.ai/blog/introducing-mcp-scan)
- [MCP scanner comparison: Cisco vs Snyk vs Pipelock (DEV)](https://dev.to/luckypipewrench/mcp-scanner-comparison-cisco-vs-snyk-vs-pipelock-32kd)
- [Execute first, ask never: a vulnerability in snyk-agent-scan (DEV)](https://dev.to/pachilo/execute-first-ask-never-a-vulnerability-in-snyk-agent-scan-4plc)