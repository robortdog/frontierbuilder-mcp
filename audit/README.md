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
error => `auth_required`, and the probe stops. Since 2027-01-01:
- `MCP-Protocol-Version` is sent on `initialize` too (the version asked for in the body), then the negotiated one.
- If the registry's transport answers its first request (initialize POST, or the SSE GET) with 404/405, the other
  transport (streamable HTTP vs legacy SSE) is tried once, no retry. Its answer is kept only if it is one (`ok`,
  `auth_required` or `payment_required`); the record then carries `answeredTransport`.
- HTTP 402 that carries a payment offer for the caller (x402 `PAYMENT-REQUIRED` header or `x402Version` body, an
  `accepts` list, or a `payment_required` code) => `payment_required`, with `payment.scheme` `x402` or `other`. A 402
  without an offer (a hosting platform that disabled the project, e.g. Vercel `X-Vercel-Error: DEPLOYMENT_DISABLED`,
  quota notices) stays `error`. Nothing is ever paid.
- Agent payment facts (added 2027-01-01, `audit/src/payments.ts`): the payment requirements of a `payment_required`
  answer are parsed as published into `payment.requirements`: x402 v2 `PAYMENT-REQUIRED` header (base64 JSON, read
  first), x402 v1 JSON body (`accepts` with `maxAmountRequired`), an x402 JSON-RPC error (x402 MCP transport codes
  `402` / `-32042`, `data.x402` or `data`; also on HTTP 200), an `accepts` list without `x402Version` (protocol
  `other`), or only a payment challenge in `WWW-Authenticate` (`Payment`, `x402`, `L402` / `LSAT`). Per option: scheme,
  network, asset, amount raw and (when decimals are published in `extra.decimals` or the asset is a known USDC
  contract) in asset units, payTo, resource, description, mime type, max timeout. A 402 with an offer and a
  `WWW-Authenticate` challenge is `payment_required`, not `auth_required`. Nothing is paid or signed, no keys are held,
  no extra request is sent: this reads the answer the scan already got.
  History: per server, payment terms per run of scan days (`paymentHistory`: registry list in `expand/state.json.gz`,
  cohort from the stored daily indexes), starting on the first payment-required answer (seeded with the previous
  answered day). Day-to-day changes (`paymentChanges`): `payment_newly_required`, `payment_no_longer_required`,
  `pay_to_changed`, `network_or_asset_changed`, `amount_changed` (raw, units and percent), each with the last date
  of the old terms and the first date of the new ones. Unreachable / error days say nothing. Published in
  `latest/servers.json` (+ parts), `check_mcp_server` / `GET /check` (`payment`, `payment_history`,
  `payment_changes`), and `latest/payments.json` + the "Agent payment facts" section of `latest/drift-summary.md`
  (the day's count and change list). Facts only.
- MCP 2026-07-28 (added 2027-01-01): when the legacy answer says the server speaks it (`-32022` / `-32020`, a complaint
  about `Mcp-Method` / `_meta` / 2026-07-28, or `initialize` -> 404 + `-32601`), the probe asks again in that revision:
  `server/discover` (optional; skipped on "method not found"), then `tools/list`, each with `MCP-Protocol-Version`,
  `Mcp-Method` and `params._meta`. No initialize, no sessions, no retry; `protocolVersion` is then `2026-07-28`.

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
   and exec-style (`run/execute/eval`) subsets; annotation coverage of `readOnlyHint`/`destructiveHint`/`openWorldHint`,
   plus how many tools set each hint to `true` (`annotationTrue`; reported, not graded: full coverage can still mean
   every tool says `destructiveHint: true`). Code execution counts as exec even without a leading exec verb: a
   `run/exec/execute/eval/evaluate` token next to a code noun (`code`, `script`, `js`, `python`, `shell`, ...) in the
   name, or a description opening with running/evaluating code ("Evaluate JavaScript expression on page"); SQL is
   left out. `drop` is not delete-type when the tool is drag-and-drop (`drag` in the name, or "dragged" / "onto an
   element" in the description). Both fixes came from Deep Test #001 (Playwright MCP).
   Flags: write-looking tools with neither `destructiveHint` nor `readOnlyHint` (graded), and write-looking names
   marked `readOnlyHint: true` (reported only; spot checks found the server's hint right in ~29/30 cases).
2. **Token overhead** — JSON of `[{name, description, inputSchema}]`, counted with `o200k_base` (gpt-tokenizer,
   offline) and chars/4.
3. **LLM-friendliness** (0-100 per tool, server = mean) — description ≥20 chars 25, length 60-1500 chars 10,
   says when to use 15, required declared (or every param says optional) 15 (half when a `required` param also has a
   `default`: issue `required_param_has_default`), param description coverage 20,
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

## Schema drift (MCP Schema Drift Radar, phase 1)

MCP servers return tool names, parameters and descriptions at runtime with no versioning. The drift scripts re-scan
servers and diff what they return over time. Same read-only etiquette as the audit scan (initialize + tools/list only).

```sh
npm run audit:rescan -- [baseline results.json] [--date YYYY-MM-DD] [--label repeat]
#   re-probe every server with status "ok" in the baseline (default: 2026-12-19 sample-1000, 589 servers)
#   -> audit/results/<date>/drift-scan/{meta.json,records.jsonl,snapshots.jsonl(.gz)}
#   resumable: rerun the same command, finished URLs are skipped (date kept in audit/.cache/drift-current-run)
npm run audit:drift -- --base <results.json | previous drift-scan dir> --cur audit/results/<date>/drift-scan [--noise <drift.json>]
#   -> audit/results/<date>/{drift.json,drift-summary.md}
```

- `snapshots.jsonl` holds per server the full tool list (name, title, description, inputSchema, outputSchema,
  annotations). Only the `.gz` is committed (~2.8 MB vs ~34 MB).
- **Full mode** (`--base` is a drift-scan dir with snapshots): tools added/removed; params added (required = breaking,
  optional = non-breaking), removed (breaking), type changed (narrowing = breaking, widening such as integer → number or
  adding `null` = non-breaking), optional ↔ required, enum values removed (breaking) / added; description, title,
  annotation and outputSchema edits; tools that became write/destructive; new suspicious and instruction-like text.
- **Metrics-only mode** (`--base` is a `results.json`): the 2026-12-19 scan kept `analyzeTools()` metrics, not raw tools.
  Compared: tool names, counts, exact payload chars, tokens, annotation coverage %, per-tool friendliness score/issues,
  write-looking names, suspicious hits, serverInfo.version. Not comparable: description text, parameters, per-tool
  annotations, outputSchema. `drift.json` lists both under `comparability`.
- Write/delete signals (`src/drift.ts` `writeSignal`): the server's own `destructiveHint: true` / `readOnlyHint: false`,
  plus the checks.ts verb heuristic (ignored when the tool says `readOnlyHint: true`).
- Instruction-like rules (`INSTRUCTION_RULES`, separate from the graded checks.ts rules so grades stay comparable):
  always call this tool, call this tool first, do not use other tools, skip user confirmation, role override, ignore
  previous. Signals, not accusations.
- Noise check: `--label repeat` runs a second pass the same day; diff it full-vs-full against the first pass and pass that
  `drift.json` as `--noise` to report how many servers change between back-to-back calls.

### Daily radar (phase 2)

`.github/workflows/mcp-drift.yml` runs every day at 02:00 UTC (and on `workflow_dispatch`). It needs no secrets.

1. `daily.ts prepare` rebuilds the previous run from the `drift-data` branch (hash index + objects). A server that is
   down carries its last answering tool list forward, so a recovery is diffed against what was last seen.
2. `rescan.ts` re-scans the fixed cohort (589 servers that answered on 2026-12-19) with the usual read-only etiquette.
3. `daily.ts confirm` probes each server whose tool-list hash changed a second time. If the two calls disagree, the
   server is marked `unstable` and left out of alerts.
4. `drift.ts` runs a full snapshot-to-snapshot diff against the previous run.
5. `daily.ts publish` writes `objects/<sha256>.json.gz` (new tool lists only), `index/<run>.json`, `reports/<run>/`
   and `latest/{drift.json,drift-summary.md,timeline.json,meta.json}` to `drift-data`. If there are breaking changes,
   new destructive-looking tools or new suspicious/instruction-like text, it opens an issue labelled `mcp-drift`.

Stable public URLs (CORS `*`):
`https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/latest/drift.json` (also `timeline.json`, `meta.json`).

## Registry-wide daily scan (expansion)

`audit/scripts/expand.ts` runs next to the fixed 589-server drift cohort (which it never changes), in the
`expand-plan` / `expand-scan` / `expand-merge` jobs of `.github/workflows/mcp-drift.yml`:

- **Discovery and growth.** Every run reads the registry (`version=latest`), takes every non-templated remote URL
  that is not in the cohort and not opted out, and adds up to 20,000 (5,000 until 2026-12-29, then 10,000 for one run, 20,000 on 2026-12-30 and 30,000 on 2026-12-31; back to 20,000 from 2027-01-01) not-yet-scanned ones to
  the scan list (`drift-data/expand/scanlist.json`), most recently published first, until all are covered.
- **Per-site daily cap** (2026-12-30, `--max-per-site`, default 300). At most 300 servers of one site (rate key:
  registrable domain, or the tenant on multi-tenant platforms) are probed per day, least recently scanned first; the
  rest keep their previous facts and come first on the next days. Reason: on 2026-12-29 usefulapi.io answered HTTP 429
  to 47 of its 301 servers even at one request at a time; 10,000 new servers would have put 2,058 of its servers in one
  job. Skipped servers get no record that day (not `not_scanned`), so their uptime shows fewer scanned days.
- **What is sent.** Same probe as the cohort: `initialize`, `notifications/initialized`, `tools/list`; never a tool
  call, never credentials. 10 s timeout, 1 retry, concurrency 5 per job, one request per host at a time; jobs are
  sharded by host (FNV-1a of the hostname), so the per-host rule holds across the matrix. A refusal (401/403 or
  `WWW-Authenticate`) records the status and the schemes the server advertised; if its own Bearer challenge names a
  `resource_metadata` URL (RFC 9728), that one document is read (single GET) for its `authorization_servers`. Then
  the OAuth discovery check below runs.
- **Dead sites and HTTP 429** (2027-01-01). After 3 timeouts in a row on one site, the rest of that site's servers
  get one try each (no retry) until one answers: on 2026-12-31 textforagents.com timed out on 128 of 130 servers at
  ~21.5 s each (10 s + 1.5 s pause + 10 s retry) and made shard 32 take 48 min. Every server is still probed. An
  HTTP 429 answer (after the probe's own retry) is recorded as `not_scanned` with reason `rate limited: ...`, not
  `error`: the site is telling us to slow down, so that day says nothing about the server and its previous facts
  stay (the 30 s site hold is unchanged). Shard meta counts both (`rateLimited`, `singleTry`).
- **Agent-readability check** (2027-01-02, `audit/src/readability.ts`). For each distinct host of the day's scanned
  servers (registry list + the drift cohort; server list from the official MCP Registry), once per host per day:
  `GET /.well-known/ai-catalog.json` ([AI Catalog](https://github.com/Agent-Card/ai-catalog)),
  `GET /.well-known/mcp/server-card.json` ([SEP-2127](https://modelcontextprotocol.io/seps/2127-mcp-server-cards)),
  up to 3 server-card URLs the catalog lists (https only; on another site they wait for that site's slot), and
  `GET /llms.txt`. Recorded per host and file: HTTP status, valid JSON yes/no (JSON object; JSON files only), spec
  version as published (`specVersion`, else `schemaVersion` / `$schema`; never the card's own `version`, which is
  the server's), SHA-256 of the body, first-seen date (first day it answered 2xx) and last-changed date (last day
  the hash changed, including removal). llms.txt 2xx answers that are HTML pages (catch-all routes) count as invalid.
  Polite: 5 s timeout, no retries, runs after the shard's server probes in the same per-site pool (one request per
  site at a time, same shard as the site's servers), at most 50 hosts of one site per day (least recently checked
  first; the 300-servers-per-site cap is unchanged), a host that answers 429/503 gets no more requests that day and
  neither do the other hosts of its site, and a host with no HTTP answer to the first file gets no more GETs. The plan
  leaves out hosts already checked that UTC day, so a second run does not repeat them. Runtime (measured 2027-01-02,
  3 shards x 300 hosts, concurrency 5): 88-93 s per 300 hosts, about 0.3 s per host per shard; a 1,300-host shard
  adds about 6-7 minutes. Published on drift-data: `readability/state.json.gz` (per host), `readability/runs/<run>.json`
  (day's counts: hosts checked, per file HTTP answer / 2xx / valid / invalid, spec versions, first seen and changed
  today), `readability/trend.json` (one row per day, grows; the adoption history cannot be backfilled) and
  `latest/readability.json` (counts + per-host facts of hosts with a file answering 2xx). Facts only, no scores.
  `expand.ts readability --plan P --shard I --out S --limit N` runs the pass alone (dry runs, timing).
- **Per server per day** (`drift-data/expand/state.json.gz`): status, reachable, HTTP status, `initialize` and
  `tools/list` latency, advertised auth, tool count, server version, tool-list history (objects shared with the cohort).
  These feed `latest/servers.json` with optional fields `scanList`, `trackedSince`, `reachable`, `httpStatus`,
  `initializeMs`, `toolsListMs`, `authScheme`. `auth` becomes `oauth` only when the server's own published
  metadata names an authorization server. Servers from the 2026-12-19 sample that were scanned once and then join
  the daily list keep their slug.
- **Uptime and latency** (2026-12-29). *Up* on a day = the server answered that day's scan: `tools/list` answered
  (`ok`), it refused with a credentials challenge (`auth_required`) or it answered with a payment offer
  (`payment_required`, from 2027-01-01). *Down* = `unreachable` (DNS, timeout,
  connection) or `error` (HTTP 5xx, invalid MCP answer). `skipped` and `not_scanned` days do not count. One day = the
  last scan of that UTC day. `uptime7d` in servers.json covers the 7 days ending on `latestScan`: `daysScanned`,
  `daysUp`, and `pct` (daysUp / 7) only when all 7 days were scanned; otherwise "n of m days". Cohort history comes
  from `index/<run>.json`; registry-list history from `days` in `expand/state.json.gz`, recorded from 2026-12-29 on
  and never backfilled. Latency: `initialize` (includes DNS, TCP and TLS setup of the first request) and all
  `tools/list` pages, ms, from a GitHub Actions `ubuntu-latest` runner (one region, chosen by GitHub). Cohort: a
  server that answers gets 2 more back-to-back probes (no retry, 1 s apart, same host slot, stopped on HTTP 429/503
  or no answer) and the median of the tries is stored with `latencyTries`; tries 2 and 3 may reuse the open
  connection. Registry list: 1 try (no extra load). This is our runner's latency, not a user's.
- **Latency history** (2027-01-01). No extra requests: the figures above, kept per day. Cohort: from `index/<run>.json`
  (every run is kept). Registry list: `lat` in `expand/state.json.gz`, `[date, initialize ms, tools/list ms]` per day with
  a figure, newest 30 days (state written before 2027-01-01 starts from its latest figures, on the day they were
  measured; nothing older is backfilled). servers.json `latencyHistory.d7` / `.d30`: for the 7 and 30 days ending on
  `latestScan`, `days` with a figure and the median of the daily `initialize` and `tools/list` figures (the last scan of
  a day counts; for the cohort each daily figure is itself the median of up to 3 tries). Published by
  `check_mcp_server` and `/check` as `latency_7d` / `latency_30d` (`days`, `initialize_ms_median`,
  `tools_list_ms_median`). Measured from GitHub Actions `ubuntu-latest` runners (one region, chosen by GitHub), so it is
  our runner's latency, not a user's.
- **CDN / edge provider** (2027-01-01, `probe.ts` `edgeProviders`). No extra requests: the response headers of the
  probe that already ran (initialize, tools/list, the SSE GET, refusals and errors alike). A provider is recorded only
  when a header it documents is on the response: Cloudflare `CF-Ray`, Vercel `X-Vercel-Id`, Fastly `X-Served-By:
  cache-...`, Amazon CloudFront `X-Amz-Cf-Id` / `X-Amz-Cf-Pop`, Netlify `X-Nf-Request-Id`, Fly.io `Fly-Request-Id`,
  Render `Rndr-Id`, Azure Front Door `X-Azure-Ref`. Several can be recorded (Render serves through Cloudflare). An HTTP
  answer with none of them is `[]` = unknown, not "no CDN". No IP lookups, no geolocation, no country; only provider
  names are kept, never header values. servers.json `edge` (`providers`, `date` of that scan; the latest scan with an
  HTTP answer), `edge_providers` / `edge_seen` in `check_mcp_server` and `/check`. Counts per provider per run: the
  Actions summary (cohort: re-scan step; registry list: merge step) and `expand/runs/<run>.json` (`edge`).
- **Dry-run style parameters** (2027-01-01, `audit/src/dryrun.ts`). From the stored tool lists, no requests: a tool
  counts when a top-level `inputSchema` property is named like `dry_run` / `dryRun` / `simulate` / `what_if`
  (dry_run), `preview` (boolean) / `preview_id` / `preview_token` (preview), `confirm` / `confirmed` /
  `confirmation` / `confirm_<x>` / a boolean ending in `confirmed` (confirm), or `validate_only` / `check_only` /
  `validate` (boolean) (validate_only). Case, `_`, `-` and `.` are ignored. servers.json `dryRun`: `toolCount`,
  `writeToolCount` / `destructiveToolCount` (of the write- and delete-type tools, how many have one) and per tool the
  parameter names and kinds (at most 100 tools); `dry_run` in `check_mcp_server` and `/check`. It says a parameter by
  that name is published, not that it works.
- **OAuth discovery check** (2026-12-29, `audit/src/authcheck.ts`, cohort and registry list). Only for servers that
  answered `auth_required` (not after HTTP 429/503). Read-only GETs of published metadata: no login, no client
  registration, no tokens, no credentials. (1) Protected-resource metadata (RFC 9728): the `resource_metadata` URL from
  the server's own challenge, else `/.well-known/oauth-protected-resource` path-specific then root (as the MCP
  authorization spec 2025-11-25 tells clients to try); OK = a JSON object naming an authorization server. (2) The
  first authorization server's metadata (RFC 8414 `oauth-authorization-server`, then OIDC `openid-configuration`;
  path-inserted, then path-appended for issuers with a path). Recorded: reachable, `code_challenge_methods_supported`
  includes `S256`, `registration_endpoint` present (dynamic client registration advertised). At most 2 GETs to the
  server's site (inside its slot) and at most 3 per authorization server per run (cached by issuer). A request to an
  authorization server on another site waits for that site's slot (one request per site at a time); if it stays busy
  for 60 s the fact is recorded as not checked. Stored as `auth.check` in the daily data (`prmOk`, `prmSource`,
  `prmUrl`, `authorizationServer`, `asReachable`, `asMetadataUrl`, `pkceS256`, `dcr`, plus error text), published as
  `authCheck` in servers.json and as `auth_check` (`prm_ok`, `as_reachable`, `pkce_s256`, `dcr`, ...) by
  `check_mcp_server`. Facts, no scores. Totals per run are in the Actions summary and `expand/runs/<run>.json`
  (`authChecks`). `--no-auth-check` turns it off. Sample dry run (prints totals, publishes nothing):
  `npx tsx audit/scripts/authcheck.ts --n 60`.
- **Tool-description safety scan** (2026-12-29, `audit/src/descsafety.ts`, cohort and registry list). The
  `check_tool_description` rules (`src/describecheck.ts`: checks.ts `SUSPICIOUS_RULES` + drift.ts `INSTRUCTION_RULES`)
  on every tool name, description and parameter description of the latest stored tool list, and on the `instructions`
  field of `initialize`. No extra requests: tool lists come from the stored objects, instructions from the probe that
  already ran (only the hits are kept, never the text). Low-severity rules (`url_in_description`,
  `sensitive_path_mention`, `very_long_description`) are left out, as in `suspiciousRules`. Per server, published as
  `descriptionSafety` in servers.json (`rulesetDate`, `toolsChecked`, `instructionsChecked`, `hitCount`, `rules`, and up
  to 25 `hits`: rule, rule set, severity, tool (null = instructions), field, excerpt <= 120 chars, `firstSeen`) and as
  `description_safety` by `check_mcp_server`. `firstSeen` is the first stored scan where that rule matched that tool
  and field (cohort: every daily run plus the 2026-12-19 audit hits; registry list: the stored change points;
  instructions: from the first run that checked them, 2026-12-29 on). `daily.ts servers` writes the totals to
  `latest/description-safety.json`, a `## Tool-description safety scan` section in `latest/drift-summary.md` (and the
  run's report copy), `descriptionSafety` in `latest/meta.json` and the Actions summary: servers with hits now, servers
  with hits first seen on the latest scan (and how many of them were tracked before that day), per rule. Facts, no
  scores: a hit is a pattern match, not an accusation.
  Rule `tool_priority_claim` (instruction-like, 2027-01-01; rule set date 2027-01-01): the text tells the model to call
  the tool before or instead of other tools (web search included) or claims priority over them ("before any other
  tool", "prefer this over generic web search", "takes priority over other tools", "ALWAYS call this first for any ...
  request", "this tool must be called first"). Ordering inside a server's own workflow ("call this first to get the id
  other tools need", "always call this before create_post", "before any other tool that acts in a vault") does not
  count. On the 2027-01-01 data (43,236 stored tool lists) it matched 50 fields on 47 servers. Until reviewed it is
  left out of the drift reports and alert issues and of the Actions sample table (`DRIFT_REVIEW_PENDING` in
  `audit/src/drift.ts`); it is in `suspiciousRules`, `descriptionSafety`, the per-rule counts and
  `check_tool_description`.
- **Publish check.** `audit/scripts/checkservers.ts` fails the job if `latest/servers.json`, its `parts` manifest,
  `servers/lookup.json` or any `servers/part-NNN.json` is missing or inconsistent: once on the local files before
  the push and once against raw.githubusercontent.com after it (6 tries, 30 s apart, for the CDN cache).
- **Time budget.** Each shard stops probing after 100 minutes and marks the rest `not_scanned` (previous facts kept);
  the day's list is ordered least recently scanned first. Shard count = ceil(servers after the per-site cap / 1,500), max 60 (measured 1.5 s per server per shard on 2026-12-28, so ~40 min a shard; at most 20 run at once). Each job's
  runtime is written to the Actions summary and `drift-data/expand/runs/<run>.json`.
- **Opt-out.** `audit/optout.txt`: a host (covers subdomains), an exact URL, or a registry name per line.
- **Dry run.** `gh workflow run mcp-drift.yml --ref <branch> -f dry_run=true -f expand_sample=40` probes a small sample
  of newly discovered servers, skips the drift and registry-stats jobs and pushes nothing (results are an artifact).

## npm / PyPI package profiles

`audit/scripts/packages.ts refresh` (workflow `.github/workflows/packages.yml`, daily 06:30 UTC) profiles every npm and
PyPI package listed by a latest, not deleted server in the official MCP Registry (current `registryType` /
`identifier` schema and the 2025 draft `registry_name` / `name`; packages on another `registryBaseUrl`, e.g. a private
npm registry or TestPyPI, are skipped). A package listed by several servers is read once.

```sh
npx tsx audit/scripts/packages.ts refresh --data audit/.cache/pkg --max 50           # live registry, 50 packages
npx tsx audit/scripts/packages.ts refresh --data audit/.cache/pkg --registry listing.json --date 2027-01-01
```

What it sends: one GET per package to `https://registry.npmjs.org/<name>` or `https://pypi.org/pypi/<name>/json`, with
`If-None-Match` / `If-Modified-Since` from the last read (unchanged packages answer 304 and cost no body). User-Agent
`frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)`. At most 6 npm and 3 PyPI requests in flight, at least
60 ms / 150 ms between request starts; HTTP 429 / 503 pause that registry for `Retry-After` (max 120 s, default 30 s)
and after 20 of them that registry is left for the next run. Least recently checked first with a 60-minute budget:
the first full pass (~30k packages, whole packuments) takes more than one run and resumes the next day; later runs are
mostly 304s.

What it keeps (facts only, no scores): latest version (npm `dist-tags.latest`, PyPI `info.version`) and its publish
date, first publish date, version count, releases in the 90 days up to the run date (recounted daily from stored
publish dates, so a 304 still ages the count), npm maintainers (usernames only, never emails) and the account that
published the latest version (with the trusted-publishing flag), PyPI ownership roles and organization, the npm
deprecation message, repository URL (MCP Registry entry first, then npm `repository` / PyPI `project_urls`), install
and run commands derived from the package entry, and owner / publisher changes seen between two of our reads
(`ownerChanges`: maintainers added / removed, publisher of the latest version, PyPI organization; the last 10, each
with the run it was seen and the previous read). An error keeps the last good facts and only sets `statusDetail`.

Files on `drift-data`:

| File | Content |
| --- | --- |
| `packages/state.json.gz` | per package: ETag / Last-Modified, last parsed facts, owner changes, dates |
| `packages/runs/<date>.json` | run totals: requests, 200 / 304 / 404 / error / 429, packages left for the next run |
| `latest/packages.json` | manifest: counts, sources, layout (`parts`, `names`) |
| `latest/packages/part-NNN.json` | `servers`: MCP Registry name -> package profiles; part = FNV-1a(lowercase registry name) % `parts.count` |
| `latest/packages/names-NN.json` | `rows`: `[registryType, package name, registry names]`; part = FNV-1a(name lowercased, runs of `-_.` folded to `-`) % `names.count` |
| `latest/export/packages.json` | every profile in one file (bulk download, CC BY 4.0) |

Readers: `check_mcp_server` (and `GET /check`) adds `packages`, `packages_data_date` and `packages_sources` for the
matched server's registry name, and for a query that is itself a registry name or a package name (package-only
servers are not in the remote scan). The site's server pages read the same part file for their `registryId`
(`registryIdPart` in `src/packages.ts`). Sources to cite: the official MCP Registry, the npm registry and PyPI.

## Coinbase x402 Bazaar payment facts

`audit/scripts/bazaar.ts` (workflow `bazaar.yml`, 05:00 UTC, same concurrency group as the drift radar) adds a second
source kept apart from the MCP Registry scan and its counts: the Coinbase x402 Bazaar discovery catalog
(<https://docs.cdp.coinbase.com/x402/bazaar>; API `GET https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources?limit=1000&offset=N`).

- Catalog: read page by page (1,000 per page, 1 s between pages, retry on 429/5xx). About 59,800 resources on about
  3,700 hosts on 2027-01-01. A resource missing from a *complete* read is kept with `listed: false`.
- Check: one read-only request per resource in rotation. HTTP resources get a GET with no body and no payment header,
  whatever method the catalog lists. A POST-only route that answers 404/405 tells us nothing and is recorded as
  `other`. MCP resources get the scanner's initialize (plus tools/list if it answers). The order is never-checked first,
  then least recently checked, at most 100 per host per day (about 34,000 requests a day), 16 hosts in parallel with one
  request per host at a time and a 300 ms gap. A host that answers 429/503 is left for the next run. The budget is
  80 min; whatever is left is checked first the next day.
- Terms are parsed with the step 1 parser (`audit/src/payments.ts`). The catalog's own accepts list is also recorded
  (`listing`, source `catalog`). History and changes follow the same rules as the MCP server scan: answers that say
  nothing about payment do not count.
- Shared payTo: for each payTo in a listed resource's latest terms (what the endpoint published, otherwise what the
  catalog lists), how many listed resources and hosts name it. EVM addresses are compared case-insensitively.
- Files: `bazaar/state.json.gz` (state), `latest/bazaar.json` (manifest: catalog size, today's checks by outcome,
  parsed count, today's changes, payTo values on the most hosts) and `latest/bazaar/part-NNN.json.gz` (256 gzipped
  parts by resource key). There is also a "Coinbase x402 Bazaar payment facts" section in `latest/drift-summary.md` and
  a `bazaar` entry in `meta.json`.
- Read by `check_payment_endpoint` and `GET /check?resource=`. Nothing is paid or signed and no keys are held. Facts only.
