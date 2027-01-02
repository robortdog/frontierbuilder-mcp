"Control Your Tesla" isn't the name of one specific server. It appears as a tagline on several Tesla MCP servers, so I can't say which one you mean or rate it. Here is what I found for the two I checked. I haven't audited the code of either.

**scald/tesla-mcp** (runs locally, uses the Tesla Fleet API)
- **Tools (3):**
  - `wake_up` is the only write/command tool. It wakes the vehicle.
  - `refresh_vehicles` reads the vehicle list and updates a local cache.
  - `debug_vehicles` is read-only. It returns ID, VIN and state.
- **Delete:** none.
- **Safety:** this is the lowest-risk option. It has a tiny surface and can't lock, unlock, charge or drive anything.
- **Credentials:** you create your own Tesla developer app. The refresh token sits in a local `.env` file, so keep that file and the `keys/` directory private.
- **Setup risk:** registration briefly exposes a public key through an ngrok URL.

**Teslemetry MCP** (hosted service)
- **Read-only tools:** account, telemetry, energy, automation and history (trips, charging sessions).
- **Config-write tools:** `update_vehicle_field_config`, `add_telemetry_fields`, `remove_telemetry_fields`, `start_recording`, `stop_recording`, `create_automation` and `update_automation`.
- **Vehicle and energy commands:**
  - `send_command` and `call_api` are generic and can run any command or endpoint.
  - There are 19 first-class vehicle tools, such as `command_door_lock`, `command_set_charge_limit` and `wake_up`.
  - There are 4 energy tools, such as `energy_backup` and `energy_storm_mode`.
  - `run_automation` is also in this group.
- **Delete:** `delete_automation` deletes an automation. No tool deletes recorded history.
- **Other destructive-ish tools:** removing all telemetry fields stops the telemetry stream, and `update_vehicle_field_config` overwrites a field's old settings.
- **Safety:** there is no read-only mode. The agent has the same access you do, including recorded trip and charging locations. Keep command approvals on in your client. To restrict it to reads, disable the command, automation, telemetry and recording tools.

**Others in the results:** MyTeslaMate/mcp-tesla exposes about 98 Fleet API tools plus 9 TeslaMate tools, and includes lock/unlock, trunk, windows and horn. I didn't inspect it or the Infoseek connector. Both have broad write access.

**General advice:**
- Use the smallest server that does what you need.
- Require manual approval for every write tool.
- Only connect to servers whose source or operator you trust, since they hold OAuth tokens for your car.

If you give me the repo or URL, I can check that specific server.

Sources:
- [scald/tesla-mcp README](https://cdn.jsdelivr.net/gh/scald/tesla-mcp@main/README.md)
- [Teslemetry MCP tools & safety](https://teslemetry.com/docs/mcp/tools)
- [MyTeslaMate/mcp-tesla](https://raw.githubusercontent.com/MyTeslaMate/mcp-tesla/HEAD/README.md)
- [Infoseek Tesla connector (Glama)](https://glama.ai/mcp/connectors/ai.infoseek.prod/tesla)