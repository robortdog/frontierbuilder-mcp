I couldn't pin down which server "Control Your Tesla" refers to, so I can't say whether that one is safe. The closest match is the community **scald/tesla-mcp** server, which Glama's docs page titles "Tesla MCP Server – Control Your Tesla with AI". No Tesla-made MCP server turned up in my search. If you meant a different server, send me the link or repo.

**scald/tesla-mcp tools (3, from its README)**

| Tool | What it does | Write or delete? |
|---|---|---|
| `wake_up` (takes `vehicle_id`) | Wakes a sleeping vehicle and returns its state | It changes the car's power state. It's the only tool that acts on the car. |
| `refresh_vehicles` | Refreshes the server's local vehicle cache | It only updates the local cache. |
| `debug_vehicles` | Returns each vehicle's ID, VIN and state | Read-only. |

- **Deletes:** none of the three tools deletes anything.
- **Vehicle commands:** the README says it doesn't support locking, unlocking, the horn or climate. Tesla moved those to the Vehicle Command Protocol, which this server doesn't implement.

**Safety**
- **Low capability:** the tool set is small and low-risk. The worst it can do is wake your car, which can slightly drain the battery if it's done repeatedly. `debug_vehicles` does return your VIN.
- **Credentials:** it uses Tesla OAuth, and you put your Client ID, Client Secret and refresh token in a local `.env` file. That token is the real risk, because anyone who has it gets whatever scopes you granted. Grant the minimum scopes.
- **Setup:** registration uses `pnpm register`, which hosts your public key through ngrok. Read that script before running it.
- **Unvetted code:** this is a community project, and I haven't audited its code. Read the source or pin a specific commit before you run it.

**Other Tesla MCP servers are riskier.** If you meant one of these, they can do much more:
- **MyTeslaMate (mcp-tesla)** claims about 98 Fleet API tools, including lock/unlock, trunk, windows and horn.
- **Teslemetry** has first-class tools such as `command_door_lock` and `wake_up`. Its docs have a "Tools & safety" page.
- **mcp-teslamate-fleet** has about 29 tools.
- **Tessie-based servers** offer actions like `honk_horn` and `flash_lights`.

For any of these, check the tool list for physical actions like unlocking, trunk or remote start. Use a read-only token scope where you can, and set your MCP client to ask for approval on each write call.

The tool counts come from READMEs and directory listings, so they may be out of date. The PolicyLayer page returned a 429 error, so I couldn't check its risk ratings.

Sources:
- [scald/tesla-mcp README](https://cdn.jsdelivr.net/gh/scald/tesla-mcp@main/README.md)
- [PolicyLayer: scald tesla-mcp](https://policylayer.com/policies/scald-tesla-mcp)
- [MyTeslaMate mcp-tesla README](https://raw.githubusercontent.com/MyTeslaMate/mcp-tesla/HEAD/README.md)
- [Teslemetry MCP tools & safety](https://teslemetry.com/docs/mcp/tools)
- [mcp-teslamate-fleet on PyPI](https://pypi.org/project/mcp-teslamate-fleet/)
- [Glama: Tesla MCP Server](https://glama.ai/mcp/servers/MyTeslaMate/mcp-tesla)