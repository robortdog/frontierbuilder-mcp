**Check passed:** Stripe’s official documentation identifies `https://mcp.stripe.com` as its remote MCP endpoint and documents connecting with OAuth. Use that exact HTTPS host. [Stripe MCP setup](https://docs.stripe.com/mcp)

Before connecting, note that the server can read Stripe data and includes write tools for actions such as creating or changing billing objects. Grant only the permissions you need, start with a sandbox if possible, and keep tool-call approval enabled. [Stripe tool and access details](https://docs.stripe.com/mcp)

I couldn’t inspect this workspace’s MCP configuration because the filesystem command was rejected, so I can’t check for an existing Stripe entry here.