`mcp.stripe.com` is Stripe's official hosted MCP server, and it's documented at [docs.stripe.com/mcp](https://docs.stripe.com/mcp). I checked it against Stripe's docs only. I didn't connect to the endpoint or test it.

**Legitimacy**
- Stripe's own docs name `https://mcp.stripe.com` as the server URL. Stripe also lists an official connector for Claude and a plugin for ChatGPT.
- Make sure you type the URL exactly. Lookalike domains are the main risk with MCP servers.

**Connecting from Claude Code**
```
claude mcp add --transport http stripe https://mcp.stripe.com/
```
Then run `/mcp` to sign in with OAuth.

**Authentication**
- **OAuth (recommended):**
  - You choose which live or sandbox accounts to grant and what permissions each gets.
  - Sessions expire after 14 days, and you can revoke them in the Dashboard under user settings, then OAuth sessions.
- **Agent API key (for autonomous clients):**
  - Create it with minimal permissions.
  - Keep it in an environment variable, not on the command line.
  - Stripe says that from **11 January 2027**, MCP will reject full-access secret keys and non-agent restricted keys. That is 9 days from now.

**Risks**
- **Write access:** `stripe_api_write` can POST, PATCH, PUT and DELETE. That covers refunds, subscriptions, invoices, coupons and webhooks.
- **Treasury tools:** These can send and transfer money.
- **Human confirmation:** Stripe requires approval in the Dashboard for some actions, such as refunds and Treasury transfers. Other writes don't need it.
- **Prompt injection:** Stripe warns about this when the server runs alongside other MCP servers. Customer names and invoice notes are untrusted text that could try to steer the agent.

**Recommendations**
1. Connect to a **sandbox** first, and grant live mode only when you need it.
2. Use OAuth with the narrowest permissions.
3. Keep your client's per-tool approval turned on, especially for `stripe_api_write` and the Treasury tools.
4. Avoid combining this server with untrusted MCP servers.
5. Admins can turn MCP access on or off for the whole team in the Dashboard. You can review tool-call logs in Workbench.

Do you want me to run the `claude mcp add` command for you?

Sources:
- [Stripe Model Context Protocol (MCP) docs](https://docs.stripe.com/mcp)