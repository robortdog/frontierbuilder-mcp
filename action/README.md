# Frontier Builder MCP server check (GitHub Action)

Checks the remote MCP servers in your repo's MCP config against [Frontier Builder](https://frontierbuilder.ai)'s daily read-only scan of the official MCP Registry, prints what we saw, and applies **your** rules: each rule warns, fails the job, or is off.

We only provide facts (last scan and result, auth seen, tool count, write/delete-type tools, tool list changes, server version, payment offers, description text flags). The policy is yours. These are facts from our scan, not a score or an endorsement. If a server is not tracked, we have no data on it, and that tells you nothing either way.

**Default: warn only.** With no settings, a few rules warn (annotations and the job summary) and nothing fails. The job fails only for rules you put in `fail-on`.

## Quick start

```yaml
# .github/workflows/mcp-check.yml
name: MCP server check
on:
  pull_request:
    paths: [".mcp.json", "mcp.json", ".cursor/mcp.json", ".vscode/mcp.json", ".frontierbuilder.yml", ".frontierbuilder-pins.json"]
  schedule:
    - cron: "0 6 * * 1"   # weekly
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: robortdog/frontierbuilder-mcp/action@main
        # no inputs: warn only, never fails
```

Opt in to failing, in the workflow:

```yaml
      - uses: robortdog/frontierbuilder-mcp/action@main
        with:
          fail-on: new-write-tools,tools-changed-no-version-bump,payment-required
          warn-on: needs-auth,down,injection-flag,priority-claim-flag
          ignore-servers: mcp.linear.app
```

Or in a `.frontierbuilder.yml` at the repo root (workflow inputs win over it):

```yaml
# .frontierbuilder.yml — your policy; Frontier Builder only supplies the facts.
fail-on:
  - new-write-tools                  # a write/delete-type tool that is not in your pinned state
  - tools-changed-no-version-bump    # tool list changed, server version did not
  - payment-required                 # server answered HTTP 402 with a payment offer
warn-on:
  - needs-auth                       # server asked our scanner for credentials
  - down                             # latest scan could not reach it / got an error
  - injection-flag                   # injection-style text in a tool description or instructions
  - priority-claim-flag              # "always call this tool", "call this first", ...
ignore:
  servers: [mcp.linear.app, "io.github.acme/*"]   # allow-list: never warn or fail on these
  tools: ["search_*"]                              # left out of write/delete and description rules
pins: .frontierbuilder-pins.json     # pinned state (see below); this is the default
```

You can also set levels one by one with a `rules:` map (`fail`, `warn` or `off`):

```yaml
rules:
  injection-flag: fail
  down: off
```

## Rules

| Rule | Matches when (our facts) | Default |
|---|---|---|
| `new-write-tools` | A write/delete-type tool is not in your pinned state for that server. Without a pin for it: a write/delete-type tool was added in our latest ~7-day change window (after `pinned-date` if set). | warn |
| `new-delete-tools` | Same, for destructive/delete-type tools. | warn |
| `tools-changed-no-version-bump` | With a pin: the tool list changed (last tool change, tool count or write/delete-type set) since the pin and the reported server version is the same. Without a pin: tools were added/removed in our latest change window and the server version did not change. | warn |
| `down` | Latest scan status `unreachable` or `error`. | warn |
| `payment-required` | Latest scan got HTTP 402 with a payment offer (e.g. x402). Nothing is paid. | warn |
| `injection-flag` | A tool description, parameter description or the server's initialize instructions hit an injection-style text rule (e.g. `hidden_instruction_tag`, `ignore_previous_instructions`, `conceal_from_user`, `role_override`, `skip_user_confirmation`). | warn |
| `priority-claim-flag` | A description claims priority over other tools: `always_call_this_tool`, `call_this_first`, `do_not_use_other_tools`, `cross_tool_override`. | warn |
| `needs-auth` | Latest scan status `auth_required` (the server asked for credentials). | off |
| `tools-changed` | Tool list changed after `pinned-date` (or after the server's pin). | off |
| `no-auth` | tools/list answered our scanner without credentials. | off |
| `write-tools` | Has any write/delete-type tools. | off |
| `delete-tools` | Has any destructive/delete-type tools. | off |
| `not-tracked` | Not in our scan. | off |

Levels: later sources win: the defaults (only when no `warn-on` is set anywhere), then the file's `rules:`, `warn-on`, `fail-on`, then the workflow's `warn-on`, `fail-on`. A `warn-on` list replaces the warn rules before it, the `fail-on` input replaces the file's fail rules, and a rule in both `warn-on` and `fail-on` fails. `warn-on: none` turns every warning off. A lookup that fails (network or API) warns, or fails with `fail-on-error: true`.

## Pinned state

`new-write-tools`, `new-delete-tools` and `tools-changed-no-version-bump` compare with a pinned state you commit. To create or refresh it, run once with `update-pins: true` and commit the file:

```yaml
      - uses: robortdog/frontierbuilder-mcp/action@main
        with:
          update-pins: true
      # then commit .frontierbuilder-pins.json, e.g. with a PR-creating action, or run it locally:
      #   INPUT_UPDATE_PINS=true node action/check.mjs
```

The file holds, per cleaned server URL: the date, server version, tool count, write/delete-type and destructive tool names, and last tool change. Review its diff like any lockfile. A server you have not pinned uses the `pinned-date` / recent-change fallback.

## Output

- **Job summary:** the result (allow / warn / fail) and a table: server, URL, result, the rule and fact behind it, last scan, auth seen, tools / write / destructive, server version.
- **Annotations:** `::warning` for warn rules, `::error` for fail rules, one per rule matched.
- **JSON report** (the `report` output, in `$RUNNER_TEMP/frontierbuilder-mcp-check.json`):

```json
{
  "report_version": 2,
  "decision": "warn",
  "totals": { "allow": 1, "warn": 1, "fail": 0 },
  "rules": { "new-write-tools": "fail", "down": "warn" },
  "results": [
    {
      "name": "acme", "url": "https://mcp.acme.example/mcp", "decision": "warn", "ignored": false,
      "matches": [{ "rule": "down", "level": "warn", "fact": "unreachable on 2027-01-01 (...); last ok: 2026-12-30" }],
      "violations": [],
      "server": { "...": "the full /check facts" }
    }
  ]
}
```

Outputs: `checked`, `failed`, `warned`, `decision` (`allow` / `warn` / `fail`), `report`. Use them in later steps, e.g. `if: steps.mcp.outputs.decision == 'warn'`.

## Inputs

| Input | Default | What it does |
|---|---|---|
| `fail-on` | | Rules that fail the job (comma separated). |
| `warn-on` | the defaults above | Rules that only warn; `none` for none. |
| `ignore-servers` | | Allow-list: servers never warned or failed on. Matches the config name, URL, host, registry id or our server name; `*` globs. |
| `ignore-tools` | | Tool names (`*` globs) left out of the write/delete-type and description-flag rules. |
| `rules-file` | `.frontierbuilder.yml` (or `.yaml` / `.json`) | Rules file; optional. |
| `pins` | `.frontierbuilder-pins.json` | Pinned-state file. |
| `update-pins` | `false` | `true`: write today's facts to the pins file. |
| `pinned-date` | | `YYYY-MM-DD`: for `tools-changed`, and the new-tool fallback for servers without a pin. |
| `config` | `.mcp.json, mcp.json, .cursor/mcp.json, .vscode/mcp.json, .gemini/settings.json` | Config files to read (whichever exist). Reads `mcpServers`, `servers` and `mcp.servers` entries that have an http(s) `url`. JSONC comments are fine. |
| `servers` | | Extra server names or URLs, comma or newline separated. |
| `fail-on-error` | `false` | Fail when a lookup fails instead of warning. |
| `api-url` | `https://mcp.frontierbuilder.ai/check` | The HTTP check endpoint. |

The rules file takes the same keys (`fail-on`, `warn-on`, `rules`, `ignore-servers`, `ignore-tools`, `ignore: {servers, tools}`, `pins`, `pinned-date`, `servers`, `config`, `fail-on-error`). It is a small YAML subset (maps, lists of strings, `[a, b]` lists, `#` comments) or JSON; unknown keys and rule names are errors, so typos don't silently turn a rule off.

## What is sent, what is printed

- Only the server URL is sent, one `GET https://mcp.frontierbuilder.ai/check?server=<url>` per server, with no auth header.
- Before the URL is sent, printed or written to the pins file, `user:password@`, `?query` and `#fragment` are removed. Path segments that look like keys or tokens (long mixed letters and digits, or `${VAR}` placeholders) become `REDACTED`, and on GitHub they are also added to the log mask. A redacted URL still matches its server by host.
- `headers`, `env`, `command` and `args` in your config are never read out, sent or printed. Stdio servers are skipped.
- The API also drops credentials, query strings and fragments on its side. Frontier Builder does not log the request.

## Run it locally

```sh
node action/check.mjs                                        # reads ./.mcp.json and ./.frontierbuilder.yml
INPUT_SERVERS="https://mcp.linear.app/mcp" INPUT_WARN_ON=needs-auth node action/check.mjs
INPUT_UPDATE_PINS=true node action/check.mjs                 # write .frontierbuilder-pins.json
```

## What the facts mean

- **Auth seen** is what our scanner saw: `none` means tools/list answered without credentials. `unknown` or `oauth` means the server asked for credentials. It says nothing about how secure your own setup is.
- **Write/delete-type tools** come from tool annotations (`readOnlyHint`, `destructiveHint`) or the verb in the tool's name and description (create, update, delete, send, ...). It is a classification, not a test of what the tool does.
- **Last tool change** is the date of the most recent daily scan whose tool list (names, descriptions or input schemas) differed from the previous scan.
- **Server version** is what the server reports in `initialize` (`serverInfo.version`); `null` when it reported none or never answered.
- **Description flags** are pattern matches from the same rules as the `check_tool_description` MCP tool, not a judgement of the server or its author.

Method: https://frontierbuilder.ai/mcp/servers/#method. Source: Frontier Builder — https://frontierbuilder.ai
