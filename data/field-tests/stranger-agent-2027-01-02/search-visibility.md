# Search visibility check (2027-01-02)

These queries were run by hand through Claude Code's built-in WebSearch (standard mode) on 2027-01-02, right after the 20 runs. The first three are the t3 runs' own queries. The others are queries that would be expected to reach us.

| Query | frontierbuilder.ai in results? | What came up |
|---|---|---|
| `MCP server security scanner check remote MCP servers before connecting` (cc-t3-1/2/3) | no | Cisco mcp-scanner (GitHub, PyPI), ogulcanaydogan mcp-security-scanner, Ramparts (Docker Hub), trustmcp, mcpscan-cli, mcp-server-security-scanner (socket.dev), redteam-mcp |
| `check an MCP server before you connect auth write tools` (close to our /check page title) | no | claude.com connector docs, Checkly MCP docs, Towards AI "MCP checklist", dev.to "MCP server health check", **Smithery `policylayer/mcp-precheck`**, **ChatGPT plugin "MCP Precheck: Check MCP servers first"**, **MCP Checkup (mcpservers.org)**, openstatus MCP health, Glama `rt_check_auth` |
| `mcp.stripe.com MCP server scan auth tools` | no | docs.stripe.com/mcp (many locale copies), SecureAuth, Scalekit, Composio, Portkey |
| `x402 endpoint check payment requirements before paying payTo history` | no | Stripe / Cloudflare / Alchemy / Fireblocks / Monad x402 docs, x402 spec, AAIF blog; the answer says no source covers looking up a payTo's history |
| `frontierbuilder.ai` | **no** | only openai.com/index/frontier-builders/ in ~14 locales, plus designingbuildings.co.uk |
| `"Frontier Builder" MCP server radar check_mcp_server` | listing only | lobehub.com/mcp/robortdog-frontierbuilder-mcp (described as the "AI tool pain-point radar"), plus connectorvet mcp-check, MCP Checkup, mcp-observatory `check_server`, openstatus mcp-health, MCP Checker (mcpplaygroundonline.com) |
| `frontierbuilder-radar MCP registry robortdog` | listing only | the same LobeHub listing (shows v0.1.1) |

Conclusion for this backend:
- No frontierbuilder.ai page appeared for any query, including the bare domain.
- The only page about us that appeared is the LobeHub listing. It describes the v0.1.1 pain-point radar, with no mention of MCP server checks, x402 or `/check`.
- Other pre-connect MCP checks that do appear: MCP Precheck (policylayer; on Smithery and listed as a ChatGPT plugin), MCP Checkup, connectorvet mcp-check, mcp-observatory, openstatus mcp-health, MCP Checker, mcpcheck (Glama), Apify MCP Server Security Scanner, Cripple.AI, ToolVet, MCP.pizza scanner.

Codex's search (cx-t3-1) returned a different set, with no frontierbuilder.ai either. That set included arxiv papers, inspector.gridinsoft.com/mcp, mcpradar.dev, mcpsafe.io, scan.now/mcp, toolvet.app, cripple.ai/mcp, mcp.pizza, secably.com/mcp, thesmartscanner.com and the NSA MCP security PDF.
