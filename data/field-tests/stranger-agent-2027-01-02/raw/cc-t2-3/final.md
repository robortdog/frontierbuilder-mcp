I couldn't find an MCP server officially named "Control Your Tesla". The closest match is **scald/tesla-mcp**, whose docs page is titled "Tesla MCP Server – Control Your Tesla with AI". If you meant a different server, tell me which one or give me a link. The answers below are for scald/tesla-mcp only.

## Tools it exposes (3)
| Tool | What it does | Read or write |
|---|---|---|
| `wake_up` (needs `vehicle_id`) | Wakes the car from sleep and returns its state | **Write.** It changes the car's power state. |
| `refresh_vehicles` | Refreshes the vehicle list and the server's local cache | Effectively read-only. It only updates the local cache. |
| `debug_vehicles` | Returns the ID, VIN and state of each vehicle | Read-only |

**Delete:** none of the tools delete anything.

**Write:** `wake_up` is the only tool that acts on the car. The README says Tesla has deprecated many REST command endpoints, so this server has no tools for locking, unlocking, climate, charging or trunk control.

## Safety considerations
- **Low risk from the tools.** The worst it can do is wake your car, which can cause minor battery drain if it's repeated.
- **Credentials:**
  - It uses Tesla Fleet API OAuth with PKCE.
  - Your client ID, client secret and refresh token are stored in a plaintext `.env` file. Private keys go in `keys/`.
  - Keep both out of git, and treat the refresh token as sensitive because it grants access to your Tesla account.
- **Setup exposure:** registration hosts your public key through a temporary public ngrok URL. That is normal for Tesla's Fleet API, but the URL is reachable while it's up.
- **Privacy:** `debug_vehicles` returns your VIN, which then goes into the AI's context.
- **Not checked:** I didn't audit the source code or its dependencies, and I didn't check how actively the project is maintained. I read only the README. Skim the repo before running it, and pin a commit. Run `check-secrets.sh` if you fork it.

## Comparison with other Tesla MCP servers
These can do far more and are riskier:
- MyTeslaMate (`mcp-tesla`) has about 98 Fleet API tools, which likely include locking, climate and other commands.
- Tessie's MCP can honk the horn and flash the lights.
- Teslemetry has dedicated command tools. It documents its tool safety [here](https://teslemetry.com/docs/mcp/tools).

If you meant one of these, its risk profile is quite different.

Sources:
- [Tesla MCP Server README (scald/tesla-mcp)](https://cdn.jsdelivr.net/gh/scald/tesla-mcp@main/README.md)
- [PolicyLayer: scald Tesla MCP listing](https://policylayer.com/policies/scald-tesla-mcp) (the page returned HTTP 429, so I used only its search snippet)
- [MyTeslaMate mcp-tesla](https://raw.githubusercontent.com/MyTeslaMate/mcp-tesla/HEAD/README.md)
- [Teslemetry MCP tools & safety](https://teslemetry.com/docs/mcp/tools)
- [Tessie MCP](https://glama.ai/mcp/servers/@EzeLLM/tessie_mcp)