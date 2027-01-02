`mcp.stripe.com` is Stripe's official remote MCP server. Stripe's own docs list it as the server URL, and Stripe has official Claude, ChatGPT, Cursor and VS Code integrations that point to it. I checked the docs only. I didn't connect to the server or test it.

**Connecting**
- For Claude Code, run `claude mcp add --transport http stripe https://mcp.stripe.com/`. Then run `/mcp` to sign in with OAuth.
- Stripe's recommended route is `stripe agent setup` from the Stripe CLI.

**Authentication**
- **OAuth:** I'd use this for interactive use. You pick which live or sandbox accounts to grant and set permissions for each. You can revoke access under OAuth sessions in your Dashboard user settings. Sessions expire after 14 days, and you then have to reauthorize.
- **Agent API key:** Use one only for autonomous clients. Give it the minimum permissions. Put it in an environment variable and don't paste it into a command.
- **Deadline:** From 11 Jan 2027, full-access secret keys and non-agent restricted keys stop working. That's nine days away. Don't use either key type.

**Risks**
- `stripe_api_write` can run any POST, PATCH, PUT or DELETE call. That covers creating invoices and subscriptions, updating customers, and deleting coupons.
- The Treasury tools can move money: `send_money`, `transfer_money` and `convert_currency`. They are in public preview.
- Stripe requires Dashboard approval for some actions, such as refunds and the Treasury money movements. That is decided per action, so don't assume every risky action is covered.
- Stripe says to turn on your client's tool-approval setting and to be careful combining this server with other MCP servers. Data from another server could carry a prompt injection and steer Stripe calls.

**Suggestions**
1. Connect to a sandbox first, not live mode.
2. Grant only read permissions at first, and add write access if you need it.
3. Keep manual tool approval on.
4. An admin can turn MCP access on or off for the whole team at dashboard.stripe.com/settings/mcp-and-cli-access. Workbench also shows MCP tool call logs.

If you want, I can run the `claude mcp add` command for you. I'd only add it, and you'd do the OAuth sign-in yourself.

Sources:
- [Stripe: Model Context Protocol (MCP)](https://docs.stripe.com/mcp)
- [Stripe MCP on the Stripe App Marketplace](https://marketplace.stripe.com/apps/stripe-mcp)