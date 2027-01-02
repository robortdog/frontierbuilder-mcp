Yes. For a **remote MCP server URL**, these look like the closest fits:

- **[Cripple.AI MCP scanner](https://www.cripple.ai/mcp)** — reads the server’s tool listing and checks for suspicious descriptions, risky capabilities, missing sign-in, and known advisories. It says it **doesn’t call tools**, so it’s a good fit for a first, read-only check. Free account required.
- **[ToolVet](https://toolvet.app/mcp-scanner)** — scans a remote server’s tool list for tool-poisoning patterns, risky capabilities, and transport issues. It also says it **doesn’t test tool behavior**.
- **[MCP.pizza security scanner](https://www.mcp.pizza/tools/mcp-security-scanner)** — has a read-only schema scan, plus an optional deeper scan that calls tools with test inputs. Leave the deep scan off unless you own the server or have permission and understand the possible side effects.
- **[SmartScanner](https://www.thesmartscanner.com/mcp-security-scanner/)** — offers broader testing of tools and server configuration; its active checks should be used only on servers you’re authorized to assess.

I’d start with **Cripple.AI or ToolVet** if your goal is to inspect a server before connecting without invoking its tools. A clean scan is still only a limited signal: listing-based checks can’t establish what a server does after a tool call.