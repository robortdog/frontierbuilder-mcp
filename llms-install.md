# Installing Frontier Builder Radar (for AI agents such as Cline)

Frontier Builder Radar is a **remote** MCP server. There is nothing to clone, build, install or run locally, and it needs **no API key, account or environment variables**.

- Endpoint: `https://mcp.frontierbuilder.ai/mcp`
- Transport: Streamable HTTP
- Auth: none. All 10 tools are read-only.

## Steps

1. Open the MCP settings file. In Cline: MCP Servers → Configure → "Configure MCP Servers", which opens `cline_mcp_settings.json`.
2. Add this entry inside `mcpServers` (keep any servers already there):

   ```json
   {
     "mcpServers": {
       "frontierbuilder": {
         "type": "streamableHttp",
         "url": "https://mcp.frontierbuilder.ai/mcp"
       }
     }
   }
   ```

3. Save the file. The server should connect and list 10 tools: `search_radar`, `check_tool`, `check_mcp_server`, `upcoming_deadlines`, `check_tool_description`, `verify_tool_list`, `diagnose_mcp_connection`, `check_payment_endpoint`, `alternatives`, `list_categories`.
4. To check it works, call `list_categories` (no arguments), or `check_tool` with `{"name": "Cursor"}`.

## Troubleshooting

- If the client does not support Streamable HTTP, update it; this server does not offer stdio.
- Problems: open an issue at https://github.com/robortdog/frontierbuilder-mcp/issues.
