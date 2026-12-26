# Field Test #008 — How do public MCP servers ask for credentials?

Read-only measurement, 2026-12-26. Builds on the 2026-12-19 MCP Registry audit (`audit/results/2026-12-19/sample-1000`)
and the 2026-12-26 drift re-scan (`audit/results/2026-12-26/drift-scan`). No model calls. Rules were written before the
first classification run; see `RULES.md`, including the "Changes after first run" section. Results: `results.md`.

## Populations

| set | what | n | data used |
|---|---|---|---|
| **S** | the 2026-12-19 fixed-seed sample of remote servers (+ our reference server) | 1,001 | registry metadata, no-credential re-probe of the 411 non-`ok` servers, tool lists from 2026-12-26, GitHub READMEs |
| **P** | fixed-seed (20261226) random 500 of the 12,817 latest package (stdio) entries that declare a secret input | 500 | registry metadata, GitHub READMEs |
| **R** | every latest, non-deleted registry entry on 2026-12-26 | 106,893 | registry metadata only |

## Reproduce (resumable; every step skips finished work)

```sh
node field-tests/008-mcp-credentials/fetch-registry.mjs    # ~10 min, 1,069 pages -> .cache/registry (gitignored)
node field-tests/008-mcp-credentials/auth-probe.mjs        # no-credential initialize + /.well-known metadata, 411 URLs
node field-tests/008-mcp-credentials/build-targets.mjs     # join sample <-> registry, pick README targets
node field-tests/008-mcp-credentials/fetch-readmes.mjs     # raw.githubusercontent.com, 1,499 targets -> .cache/readmes
npx tsx field-tests/008-mcp-credentials/classify.mjs       # offline: data/classified-*.csv, data/summary.json
node field-tests/008-mcp-credentials/extra-stats.mjs       # offline: wallet keys, Stripe shapes, committed extract
node field-tests/008-mcp-credentials/spotcheck-keyclass.mjs  # prints 15 random servers per key class
```

Re-running `fetch-registry.mjs` on another day gives a different registry. The committed
`data/registry-credential-inputs.jsonl.gz` is the 2026-12-26 extract (25,648 entries: input names, kinds, class; no
descriptions).

## What it sends

- Registry: `GET /v0/servers?version=latest&limit=100` (cursor pagination) and `GET /v0/servers/{name}/versions/{v}`
  for 8 sample entries no longer listed (all 404).
- MCP servers (411 URLs): one JSON-RPC `initialize` POST (or SSE GET) **without credentials**, then GETs of
  `/.well-known/oauth-protected-resource[/path]`, `/.well-known/oauth-authorization-server[/path]` and
  `/.well-known/openid-configuration`. Never `tools/call`. 10 s timeout, concurrency 5, one request at a time per host,
  private/loopback hosts refused, at most 3 redirects. User-Agent `frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)`.
- GitHub: `raw.githubusercontent.com/{owner}/{repo}/HEAD/{subfolder}/README.md` (and case variants).

## Secrets

READMEs and registry text were scanned for live-looking secrets (Stripe `sk_live_`/`rk_live_`, GitHub PATs, AWS key IDs,
Slack, Anthropic, OpenAI project and Google API keys; placeholders discarded). **0 matches** in 860 READMEs and 106,893
registry entries. Raw READMEs stay in the gitignored `.cache/`; no value is ever written to `data/`.

## Files

| file | content |
|---|---|
| `RULES.md` | pre-written classification rules + post-hoc changes |
| `lib.mjs` | the rules as code (regexes copied from RULES.md) |
| `data/auth-probe.jsonl` | per URL: status, `WWW-Authenticate`, protected-resource + auth-server metadata (scopes, DCR) |
| `data/classified-sample.csv` | S, one row per server: mechanism (`mech`, `mechAdj`), key class, capabilities, README placement, Q4 flags |
| `data/classified-packages.csv` | P, one row per server |
| `data/manual-labels.json` | hand review of the noisy rules (tool-arg credentials, money tools, spend limits) |
| `data/summary.json` | every count used in `results.md` |
| `data/extra-stats.json` | registry-wide wallet private keys and Stripe credential shapes |
| `data/stripe-before-after.json` | Stripe quotes (docs.stripe.com/mcp, /keys, npm `@stripe/mcp`) + the mcp.stripe.com probe |
