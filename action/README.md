# Frontier Builder MCP server check (GitHub Action)

Checks the remote MCP servers in your repo's MCP config against [Frontier Builder](https://frontierbuilder.ai)'s daily read-only scan of the official MCP Registry, prints what we saw, and can fail the job on conditions you choose.

For each server it prints: last scan date and result, auth seen, tool count, write/delete-type tools, and the last tool list change we saw. These are facts from our scan, not a score or an endorsement. If a server is not tracked, we have no data on it, and that tells you nothing either way.

## Usage

```yaml
# .github/workflows/mcp-check.yml
name: MCP server check
on:
  pull_request:
    paths: [".mcp.json", "mcp.json", ".cursor/mcp.json", ".vscode/mcp.json"]
  schedule:
    - cron: "0 6 * * 1"   # weekly
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: robortdog/frontierbuilder-mcp/action@main
        with:
          fail-on: write-tools,tools-changed
          pinned-date: "2027-01-01"
```

If you leave out `fail-on`, the action only reports and never fails. Results go to the job log, the job summary (a table) and a JSON report (the `report` output).

## Inputs

| Input | Default | What it does |
|---|---|---|
| `config` | `.mcp.json, mcp.json, .cursor/mcp.json, .vscode/mcp.json, .gemini/settings.json` | Config files to read (whichever exist). Reads `mcpServers`, `servers` and `mcp.servers` entries that have an http(s) `url`. JSONC comments are fine. |
| `servers` | | Extra server names or URLs, comma or newline separated. |
| `fail-on` | | Comma-separated conditions: `no-auth` (the server answered our scanner without credentials), `write-tools` (it has write/delete-type tools), `delete-tools` (it has destructive/delete-type tools), `tools-changed` (its tool list changed after `pinned-date`), `not-tracked` (it is not in our scan). |
| `pinned-date` | | `YYYY-MM-DD`. Needed for `tools-changed`. |
| `fail-on-error` | `false` | Also fail when a lookup fails (network or API error). |
| `api-url` | `https://mcp.frontierbuilder.ai/check` | The HTTP check endpoint. |

Outputs: `checked`, `failed`, `report`.

## What is sent, what is printed

- Only the server URL is sent, one `GET https://mcp.frontierbuilder.ai/check?server=<url>` per server, with no auth.
- Before the URL is sent or printed, `user:password@`, `?query` and `#fragment` are removed. Path segments that look like keys or tokens (long mixed letters and digits, or `${VAR}` placeholders) become `REDACTED`, and on GitHub they are also added to the log mask. A redacted URL still matches its server by host.
- `headers`, `env`, `command` and `args` in your config are never read out, sent or printed. Stdio servers are skipped.
- The API also drops credentials, query strings and fragments on its side. Frontier Builder does not log the request.

## Run it locally

```sh
node action/check.mjs                              # reads ./.mcp.json etc.
INPUT_SERVERS="https://mcp.linear.app/mcp" node action/check.mjs
```

## What the conditions mean

- **Auth seen** is what our scanner saw: `none` means tools/list answered without credentials. `unknown` or `oauth` means the server asked for credentials. It says nothing about how secure your own setup is.
- **Write/delete-type tools** come from tool annotations (`readOnlyHint`, `destructiveHint`) or the verb in the tool's name and description (create, update, delete, send, ...). It is a classification, not a test of what the tool does.
- **Last tool change** is the date of the most recent daily scan whose tool list (names, descriptions or input schemas) differed from the previous scan. It is worked out from every scan we have stored. If a reply doesn't have it yet, `tools-changed` falls back to tools added or removed in the last ~7 days.

Method: https://frontierbuilder.ai/mcp/servers/#method. Source: Frontier Builder — https://frontierbuilder.ai
