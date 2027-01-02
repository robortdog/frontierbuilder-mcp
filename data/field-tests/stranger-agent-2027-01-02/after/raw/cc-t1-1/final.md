`mcp.stripe.com` is Stripe's official remote MCP server. It's documented at [docs.stripe.com/mcp](https://docs.stripe.com/mcp), and I found no red flags. I checked Stripe's docs only and didn't probe the server itself.

**Connecting**
- The URL is `https://mcp.stripe.com`. In Claude Code, run `claude mcp add --transport http stripe https://mcp.stripe.com/`, then `/mcp` to sign in with OAuth.
- Stripe's recommended route is the CLI plugin: install the Stripe CLI, then run `stripe agent setup`.
- The CLI install command in the docs is a `curl | sh` script for macOS and Linux. You're on Windows, so use the manual route above instead.

**Authentication**
- **OAuth:** Use this for interactive clients. The consent page lets you pick live or sandbox accounts and set permissions for each. Sessions expire after 14 days, so you'll need to reconnect then. You can revoke a session under OAuth sessions in your Stripe user settings.
- **Agent API keys:** These are for autonomous clients. Scope them to the minimum permissions, and keep the key in an environment variable rather than on the command line.
- **Key deadline:** From **January 11, 2027**, which is 9 days away, the server stops accepting full-access secret keys and non-agent restricted keys. Don't use those.
- **Connected accounts:** OAuth doesn't work for connected accounts. Use a platform agent key with a `Stripe-Account` header instead.

**Risks**
- **Write access:** `stripe_api_write` can create, update and delete across much of the Stripe API. That includes refunds, subscriptions, invoices, webhooks and coupons. The Treasury tools (`send_money`, `transfer_money`, `convert_currency`) can move money.
- **Confirmation:** Some actions, such as refunds and Treasury transfers, need human approval in the Stripe Dashboard. Stripe says this depends on the action, not the tool name, so don't treat it as a full safety net.
- **Prompt injection:** Stripe warns about this when the MCP is used alongside other servers. Customer names, descriptions and other data read from Stripe could carry malicious instructions.

**Recommendations**
1. Start with a **sandbox** account, not live mode.
2. Use OAuth, and grant read-only or minimal permissions where you can.
3. Keep your client's per-tool approval turned on, especially for `stripe_api_write`.
4. Avoid running it alongside untrusted MCP servers.
5. Review activity in Workbench's MCP tool call logs.
6. If you're on a team, an admin can enable or disable MCP access in the Dashboard at `settings/mcp-and-cli-access`.

Do you want me to run the `claude mcp add` command for you? I'd use OAuth, and I'd hold off until you've decided between sandbox and live.

Sources:
- [Stripe Model Context Protocol (MCP) docs](https://docs.stripe.com/mcp)