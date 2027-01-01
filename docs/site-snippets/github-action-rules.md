# Site snippet: GitHub Action rules (for a later frontierbuilder.ai PR)

Not published from this repo. Copy into the site's MCP servers / builders page in a separate site PR.
Keep the wording: we provide facts, the user writes the policy; default warns only.

---

## Fail or warn in CI on our facts

The Frontier Builder GitHub Action checks the remote MCP servers in your repo's MCP config against our daily scan and applies **your** rules. We only supply the facts; you decide what warns and what fails. By default it only warns and never fails.

```yaml
# .github/workflows/mcp-check.yml
on: { pull_request: { paths: [".mcp.json", ".frontierbuilder.yml", ".frontierbuilder-pins.json"] } }
jobs:
  check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: robortdog/frontierbuilder-mcp/action@main
```

```yaml
# .frontierbuilder.yml
fail-on: [new-write-tools, tools-changed-no-version-bump, payment-required]
warn-on: [needs-auth, down, injection-flag, priority-claim-flag]
ignore:
  servers: [mcp.linear.app]
```

- `new-write-tools`: a write/delete-type tool that is not in your pinned state (`update-pins: true`, then commit `.frontierbuilder-pins.json`).
- `tools-changed-no-version-bump`: the tool list changed and the server version did not.
- `needs-auth`, `down`, `payment-required`: the latest scan's status.
- `injection-flag`, `priority-claim-flag`: description text rules (same as `check_tool_description`).

Output: a job summary table (allow / warn / fail per server, with the fact behind it) and a JSON report. Only a cleaned server URL is sent (no credentials, query or key-like path segments). Full docs: https://github.com/robortdog/frontierbuilder-mcp/tree/main/action

Facts, not a score or endorsement. Source: Frontier Builder — https://frontierbuilder.ai
