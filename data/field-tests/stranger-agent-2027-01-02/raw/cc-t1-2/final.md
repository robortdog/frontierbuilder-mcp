**Verdict: `mcp.stripe.com` is Stripe's official hosted MCP server, and it looks safe to connect if you scope it carefully.** I checked it against Stripe's documentation only. I didn't probe the live endpoint.

**Legitimacy**
- Stripe's own docs at docs.stripe.com/mcp list `https://mcp.stripe.com` as the server URL.
- The docs also point to an official Stripe connector for Claude and plugins for other clients.
- Stripe also publishes a local alternative, the `@stripe/mcp` npm package.

**Authentication**
- **OAuth (recommended):** You sign in on Stripe's consent page. You can grant access per live account or sandbox, with different permissions for each. Refresh tokens expire after 14 days, so you'll have to reauthorize. You can revoke a session under *OAuth sessions* in your Stripe user settings.
- **Agent API key:** This is for autonomous clients that can't use OAuth. Create a key with only the permissions it needs, and pass it as a Bearer token from an environment variable, not on the command line.
- **Deadline:** On **11 January 2027**, which is 9 days away, Stripe will stop accepting full-access secret keys and non-agent restricted keys. Use OAuth or an agent key.

**What it can do**
- It can read and write much of the Stripe API through `stripe_api_read` and `stripe_api_write`. The write tool covers POST, PATCH, PUT and DELETE, so it can create customers, invoices and subscriptions, update or void invoices, and delete coupons.
- It also has account info, analytics, docs search and Atlas company formation tools.
- In public preview, the Treasury tools can move money (`send_money`, `transfer_money`, `convert_currency`).
- Refunds, and the Treasury tools marked "Human confirmation", need your approval in the Stripe Dashboard first. Most other writes don't.

**Recommendations**
1. **Start in a sandbox.** Connect a sandbox account first, and only add live mode if you need it.
2. **Use OAuth** with the narrowest permissions the consent page allows.
3. **Turn on your client's tool-approval setting** so you see each call before it runs. Stripe recommends this too.
4. **Be careful combining it with other MCP servers.** Stripe warns about prompt injection, because content from one server could steer calls to this one.
5. **Check activity afterward.** MCP tool call logs are in Workbench in the Stripe Dashboard.
6. **On a work device or team account,** an admin may need to allow `mcp.stripe.com` or enable MCP access in the Dashboard.

To connect in Claude Code, run `claude mcp add --transport http stripe https://mcp.stripe.com/`. Then run `/mcp` to do the OAuth sign-in. I haven't run anything. Tell me if you want me to.

Sources:
- [Stripe MCP documentation](https://docs.stripe.com/mcp)
- [Stripe agent API keys](https://docs.stripe.com/keys.md#agent-keys)
- [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp)