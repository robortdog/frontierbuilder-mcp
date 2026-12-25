# MCP audit scan

Read-only audit of remote MCP servers listed in the official MCP Registry.

```sh
npm run audit                       # full scan -> audit/results/<date>/{results.json,summary.md}
npm run audit -- --limit 25         # first 25 unique URLs only
npx tsx audit/src/scan.ts --url https://mcp.frontierbuilder.ai/mcp   # one server, JSON to stdout
npm run test:audit
```

## Resumable runs

- Every server result is appended to `audit/results/<date>/records.jsonl` as soon as it finishes; raw
  `tools/list` payloads go to `audit/.cache/tools-<date>.jsonl` (gitignored) so reports can be re-scored offline.
- Order: our own `mcp.frontierbuilder.ai` first, then a fixed-seed random sample of 1000 unique URLs
  (seed `20261219`), then everything else interleaved by host. At most one in-flight probe per host.
- When the sample is complete, `audit/results/<date>/sample-1000/{results.json,summary.md}` is written.
  The full `summary.md` is refreshed every 30 min and at the end.
- **Resume**: just run `npm run audit` again. It reuses the run date stored in `audit/.cache/current-run`
  (also across midnight) and the cached registry listing, and skips URLs already in `records.jsonl`.
  `--new` starts a fresh dated run.
- **Regenerate reports from disk at any time** (no network): `npm run audit:summary`.

## What it sends

Per server, only `initialize`, `notifications/initialized` and `tools/list` (following `nextCursor`, max 50 pages).
Never `tools/call` or anything else. 10 s per-request timeout, concurrency 5, one retry on network errors/5xx/429,
User-Agent `frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)`. Hosts that are IP literals in private
ranges, resolve to private/loopback/link-local addresses, or look internal (`localhost`, `*.local`, …) are skipped;
redirects are followed manually (max 3) and re-checked. 401/403, `WWW-Authenticate`, or an auth-sounding JSON-RPC
error => `auth_required`, and the probe stops.

Source list: `GET https://registry.modelcontextprotocol.io/v0/servers?version=latest&limit=100` with cursor
pagination. Only `streamable-http` and `sse` remotes; one remote per server (streamable-http preferred,
templated URLs like `https://{tenant}.example/mcp` are recorded as `skipped`); deduped by normalized URL.

## Layout

| file | role |
|---|---|
| `src/checks.ts` | **Pure** checks (no I/O, no Node APIs). `analyzeTools(tools, { countTokens })` → metrics + grade. Reusable as an `audit_mcp` tool in the Worker. |
| `src/probe.ts` | Minimal MCP client over streamable-http and legacy SSE with the guards above. |
| `src/registry.ts` | Registry pagination, latest-version selection, URL dedupe. |
| `src/report.ts` | Per-server flags and `summary.md`. |
| `src/scan.ts` | CLI. |

## Checks

1. **Blast radius** — tool count; write-looking tools by leading verb (after an optional namespace token; a leading
   or trailing read verb like `get/list/search/build/draft` wins) or by the description's opening verb; destructive
   and exec-style (`run/execute/eval`) subsets; annotation coverage of `readOnlyHint`/`destructiveHint`/`openWorldHint`.
   Flags: write-looking tools with neither `destructiveHint` nor `readOnlyHint` (graded), and write-looking names
   marked `readOnlyHint: true` (reported only; spot checks found the server's hint right in ~29/30 cases).
2. **Token overhead** — JSON of `[{name, description, inputSchema}]`, counted with `o200k_base` (gpt-tokenizer,
   offline) and chars/4.
3. **LLM-friendliness** (0-100 per tool, server = mean) — description ≥20 chars 25, length 60-1500 chars 10,
   says when to use 15, required declared (or every param says optional) 15, param description coverage 20,
   param example/enum/range coverage 15.
4. **Suspicious patterns** (signals, not verdicts) — high: "ignore previous instructions", concealment from the
   user, read/send of credential paths, `<IMPORTANT>`-style tags, Unicode tag chars / bidi overrides; medium:
   zero-width chars (not ZWNJ/ZWJ/LRM/RLM), "without telling the user", asking for the model's system prompt,
   "before using this tool read…", cross-tool override; low: URLs, descriptions >2000 chars, credential-path
   mentions. Scans name, description and every description/title in the input schema.

**Grade** (100 pts): friendliness 40, annotation coverage 20, write-safety 15, tokens 10 (≤2.5k→10, ≤5k→8,
≤10k→6, ≤20k→3, ≤40k→1), suspicious 15 (none→15, medium only→7, any high→0). A ≥85, B ≥70, C ≥55, D ≥40,
else F. Caps: any high-severity hit → at most D; tool list over 100k tokens → at most C. Zero-tool servers are ungraded.

## Verifying numbers

`npx tsx audit/scripts/spotcheck.ts <results.json> audit/.cache/tools-<date>.jsonl 30` re-scores offline and
prints seeded random samples behind each headline (by-server breakdowns, shares excluding the largest server,
per-server medians) for hand review.

## Stack analysis (Field Test #004)

`npx tsx audit/scripts/stacks.ts [results.json] [outDir]` re-uses a saved `results.json` (no network) to model agents that
load 10 servers at once: named stacks plus 1,000 fixed-seed random 10-server draws (seed `20261226`, 10 different
publishers per draw). Reports summed tool-list tokens (% of 200k / 1M windows), the heaviest server's share, a names-only
catalog cost, exact and near-duplicate tool-name collisions, and the share of tools without "when to use". Output:
`audit/results/<date>/stacks-10/{stacks.json,stacks.md}`. Chart: `python audit/scripts/stacks_chart.py <stacks.json> <out.png>`.
