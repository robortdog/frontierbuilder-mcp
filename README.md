# frontierbuilder-mcp

Read-only remote MCP server for [Frontier Builder](https://frontierbuilder.ai)'s AI tool pain-point radar. Agents check here before connecting to an MCP server (our scan facts: auth seen, write/delete-type tools, recent tool changes; then verify the tool list they see against our latest scan) and before choosing an AI tool (reported pitfalls, pricing, source, workaround ideas, dated deadlines). Read-only, no auth.

[Frontier Builder](https://frontierbuilder.ai) AI 工具痛点雷达的只读远程 MCP 服务器。Agent 在连接 MCP 服务器前先来查（我们的扫描事实：是否需要认证、写入/删除类工具、近期工具变化；连接后可用我们的最新扫描核对看到的工具列表），选用 AI 工具前也先来查（已知坑点、定价、来源、替代/绕行思路、有日期的截止事项）。只读，无需认证。

- Runtime: Cloudflare Workers (Free plan OK), stateless Streamable HTTP at `/mcp`, no Durable Objects, no auth. Built on the official MCP TypeScript SDK v2 (`@modelcontextprotocol/server` `createMcpHandler`). It serves MCP `2026-07-28` and 2025-era clients (stateless fallback) on the same endpoint.
- Data: fetches `https://frontierbuilder.ai/data/radar.json` per request through Cloudflare's cache (`cacheTtl` 300s). Falls back to the bundled `src/snapshot.json` if the fetch fails. Records with `status: "example"` are ignored.
- Per-server MCP data (`check_mcp_server`): `latest/servers.json` on the `drift-data` branch, rebuilt daily by the drift radar workflow (`audit/scripts/daily.ts servers`) from the daily hash indexes, the stored tool lists and the 2026-12-19 sample. Same 300s cache; falls back to the bundled `src/servers-snapshot.json` (refresh with `npm run servers:snapshot` after extracting `drift-data` into `audit/.cache/drift-data`).
- Split layout (since 2026-12-29): `latest/servers.json` keeps its URL and shape, but holds the whole 2026-12-19 sample of 1,000 (daily cohort included, and sample servers that later joined the registry-wide list, marked `inSample`; ~1.4 MB), plus `parts` and `lookup`. The registry-wide daily list is in `latest/servers/part-000.json` … `part-127.json`, one part per URL host (`partOf` in `src/servers.ts`; under ~1 MB each at full coverage), and `latest/servers/lookup.json` holds `[name, registryId, host]` rows (~6 MB / 1.7 MB gzipped at full coverage). The Worker (`lookupServer`) checks the cohort first, then loads one part for a URL query, or the name table and the candidates' parts for a name query. If those fetches fail, it answers from the cohort. `alternatives` still ranks within servers.json only.
- Stored tool lists (`verify_tool_list`): `servers.json` now carries `snapshot` (`full` / `names` / `none`), `toolNames` and `toolsSha` per server; the full list is fetched from `drift-data/objects/<toolsSha>.json.gz` (override with `OBJECTS_URL`), checked against its sha256, and memoised. If it cannot be fetched, names are compared and the reply says so.
- Deadline calendar (`upcoming_deadlines`, and the "Upcoming deadlines" block in `check_tool` / `check_mcp_server`): `https://frontierbuilder.ai/data/deadlines.json`, same 300s cache plus a per-isolate memo; falls back to the bundled `src/deadlines-snapshot.json` (refresh with `npm run deadlines:snapshot`).
- Deep tests (the "Deep test by Frontier Builder" block and `deep_tests` field in `check_tool` / `check_mcp_server`): a compact copy of the site's `data/deep-tests/*.json`, bundled as `src/deeptests-snapshot.json` (refresh with `npm run deeptests:snapshot`; the site has no deep-test index file, so the script lists the folder on the site repo). Attached when the query, the matched radar name or the matched server's names are the tested server (package name, `owner/repo`, or the label in the title such as "Playwright MCP"; exact after normalising, so `rae-playwright-mcp` does not match). Local stdio servers are not in our remote scan, so an untracked `check_mcp_server` query can still get a deep test; the `ok` / `not_found` call outcome is unchanged. Each matched deep test also gets `version_check` (`tested_version`, `latest_version`, `newer_since`, `retest_pending`, `note`) and a "Version: tested 1.17.0, latest 1.18.0 on npm (since …), re-test pending" line, from the site's `data/deep-test-versions.json` (checked daily against npm / PyPI by the site's Deep test versions workflow). That file is fetched live through the Cloudflare cache (~5 min, `DEEP_TEST_VERSIONS_URL` overrides it) only when a deep test matched; if the fetch fails, the snapshot's `version_watch` is used; `version_check` is null when neither has a row for the tested version.
- Agent payment facts (the `payment`, `payment_history`, `payment_changes` fields and the "Payment requirements" lines in `check_mcp_server` / `GET /check`): for servers from the official MCP Registry that answer the read-only scan with a payment-required response (x402 v1 body, x402 v2 `PAYMENT-REQUIRED` header, x402 JSON-RPC error, or a `WWW-Authenticate` payment challenge), the terms as published (protocol and version, scheme, network, asset, amount raw and in units when decimals are known, payTo, resource, description, max timeout) and their day-to-day changes with dates. Daily list: `latest/payments.json` on `drift-data` and the "Agent payment facts" section of the drift report. Read only: nothing is paid or signed and no keys are held. Facts only.
- HTTP 402 kind (`payment_required_kind`, `payment_required_evidence` in `check_mcp_server` / `GET /check`, in the `server` block and `live_probe` of `diagnose_mcp_connection` / `GET /diagnose`; `src/paymentkind.ts`): what an HTTP 402 in the latest scan (or the live probe) was. `payment_offer` means payment terms were published (parsed into `payment`). `hosting_or_quota_message` means no terms, and the answer carries text such as `DEPLOYMENT_DISABLED` / `X-Vercel-Error`, "restricted due to the following violations", "out of credits", "limit of integrations" or a usage / plan / resource limit, about the server's own hosting account; the matched text is in `payment_required_evidence`. `generic` means no terms and no such marker. `null` means no HTTP 402 was seen. On 2027-01-01, 486 scanned URLs answered HTTP 402 and 16 of them published payment terms. Terms are only reported for `payment_offer`.
- Coinbase x402 Bazaar payment endpoints (`check_payment_endpoint`, `GET /check?resource=<URL>`): a second source, separate from the official MCP Registry scan. The daily `x402 Bazaar payment facts` workflow (`audit/scripts/bazaar.ts`) reads the whole [Bazaar discovery catalog](https://docs.cdp.coinbase.com/x402/bazaar) and sends each resource one read-only request in rotation: a GET with no body, or the MCP initialize for MCP resources. Each day it checks resources never checked before first, then the least recently checked, at most 100 per host, within an 80 min budget, and leaves a host alone for the day after a 429/503. It records the terms the endpoint published and the terms the catalog lists, day-to-day changes (payTo, network or asset, amount with percent, payment newly or no longer required), and how many listed resources and hosts share each payTo. Published on `drift-data` as `latest/bazaar.json` plus `latest/bazaar/part-NNN.json.gz`, with a section in the drift report. Nothing is paid or signed and no keys are held. Facts only.
- `GET /` returns a JSON description: endpoint, tools, live record count, how to connect. `GET /check?server=` and `GET /data/servers.{json,csv}` are the plain HTTP API and bulk download (see below).

运行在 Cloudflare Workers 免费套餐上，`/mcp` 为无状态 Streamable HTTP，不用 Durable Objects，无鉴权。数据按请求拉取并经 Cloudflare 缓存 5 分钟，拉取失败时回退到打包的快照。`status` 为 `example` 的记录会被忽略。

## Agent rule for CLAUDE.md / AGENTS.md / 写进 CLAUDE.md 或 AGENTS.md 的规则

Paste this into your project's `CLAUDE.md` or `AGENTS.md` so your agent checks a remote MCP server with us before adding or connecting it. Also in [`docs/agent-rule.md`](docs/agent-rule.md).

把下面这段英文规则贴进项目的 `CLAUDE.md` 或 `AGENTS.md`，agent 在添加或连接远程 MCP 服务器前会先调用我们的 `check_mcp_server`，连接后调用 `verify_tool_list`。结果是我们扫描到的事实，不是结论；只发送服务器名或 URL（连接后再发送该服务器的工具列表）。

```markdown
## Remote MCP servers: check with Frontier Builder first
- Before adding or connecting any remote MCP server, call Frontier Builder `check_mcp_server` with its name or URL and show me the facts: auth seen, write/delete-type tools, recent tool changes, last scan date.
- After connecting, before using its tools, call `verify_tool_list` with that server and the tool list you see, and show me what differs from the last scan.
- Treat the results as facts from Frontier Builder's own read-only scans, not a verdict; "not tracked" means no data either way. I decide.
- Send only the server name or URL (strip credentials and query strings) and, for `verify_tool_list`, that server's tool list; never send config, headers, env values or keys.
```

Add the server (read-only, no auth) in any MCP client:

```json
{ "mcpServers": { "frontierbuilder": { "url": "https://mcp.frontierbuilder.ai/mcp" } } }
```

Claude Code: `claude mcp add --transport http frontierbuilder https://mcp.frontierbuilder.ai/mcp`

## HTTP API, bulk data and GitHub Action (no MCP client needed)

The same facts are available over plain HTTPS, with no auth, CORS open and no request logging.

**Look up one server:** `GET https://mcp.frontierbuilder.ai/check?server=<name, registry name or URL>`. It returns the `check_mcp_server` structuredContent as JSON: `found`, `match_confidence`, `server` (`auth_seen`, `tool_count`, `write_tools`, `destructive_tools`, `recent_changes`, `last_tool_change`, `last_scanned`, `page_url`, ...), `upcoming_deadlines`, `deep_tests`, `data_date` and `source`, plus `removed_from_input`. Credentials (`user:pw@`), the `?query` and the `#fragment` are removed on the server before the lookup and are never echoed back. `Cache-Control: public, max-age=300`. A missing or unusable `server` returns HTTP 400 with an `error` code. `page_url` is `null` when the server has no page on frontierbuilder.ai (most servers on the registry-wide list).

**Why a connection failed:** `GET https://mcp.frontierbuilder.ai/diagnose?server=<name or URL>` returns the `diagnose_mcp_connection` structuredContent as JSON (`categories`, `findings`, `fix_hints`, `server.last_answered`, `live_probe`, ...), with the same input cleaning as `/check`. Add `&live=1` for a rate-limited, read-only live probe from the Worker (those replies are `no-store`; without it, `public, max-age=300`).

**OpenAPI:** `https://mcp.frontierbuilder.ai/openapi.json` is an OpenAPI 3.1 description of `/check`, `/diagnose` and the bulk downloads (`src/openapi.ts`). The `/check` response schema is generated from the same zod schema the MCP tool publishes as its `outputSchema`, and `test/http.test.ts` validates real replies against it.

```sh
# by URL (quote it; curl encodes it)
curl -sG https://mcp.frontierbuilder.ai/check --data-urlencode "server=https://api.githubcopilot.com/mcp/"
# by name, only the fields you need
curl -sG https://mcp.frontierbuilder.ai/check --data-urlencode "server=Linear" | jq '{found, data_date, server: .server | {name, url, auth_seen, tool_count, write_tools, last_tool_change, page_url}}'
# in a script: stop if the server has write/delete-type tools
curl -sG https://mcp.frontierbuilder.ai/check --data-urlencode "server=$URL" | jq -e '.found and (.server.write_tools | length) == 0' >/dev/null || echo "review before connecting"
```

**Bulk data:** every tracked server, one row each, regenerated by the daily scan (`audit/scripts/daily.ts servers` writes `drift-data/latest/export/`):

- `https://mcp.frontierbuilder.ai/data/servers.csv`: CSV with a header row. List columns are joined with `; `.
- `https://mcp.frontierbuilder.ai/data/servers.json`: `{ generated, latest_scan, count, licence, fields, columns, rows }`. `rows` is a table (one array per server, in `columns` order), which keeps the file small.
- `https://mcp.frontierbuilder.ai/data/`: what each column means, plus licence and source.

Columns: `slug, name, registry_id, url, transport, scan_list, tracked_since, last_scanned, last_status, last_ok, auth_seen, auth_scheme, tool_count, write_tools_count, destructive_tools_count, write_tools, destructive_tools, last_tool_change, page_url`.

```sh
curl -sL https://mcp.frontierbuilder.ai/data/servers.csv -o frontierbuilder-mcp-servers.csv
curl -s https://mcp.frontierbuilder.ai/data/servers.json | jq -r '.columns as $c | .rows[] | [$c, .] | transpose | map({(.[0]): .[1]}) | add | select(.auth_seen == "none" and .destructive_tools_count > 0) | .url'
```

Licence: our scan data (scan dates, status, auth seen, tool counts, write/delete-type tools, tool changes) is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Cite "Source: Frontier Builder — https://frontierbuilder.ai". Server names, registry names and URLs come from the official MCP Registry, keep its own terms, and should be cited to https://registry.modelcontextprotocol.io.

**GitHub Action:** [`action/`](action/README.md) reads the remote server URLs in your repo's `.mcp.json` / `mcp.json` / `.cursor/mcp.json` / `.vscode/mcp.json`, calls `/check` for each, and applies rules **you** write: each rule warns, fails or is off. We only provide the facts. Default: warn only, never fails. Output: a job summary table (allow / warn / fail per server, with the rule and fact behind it) and a JSON report.

```yaml
- uses: actions/checkout@v4
- uses: robortdog/frontierbuilder-mcp/action@v1
  with:
    fail-on: new-write-tools,tools-changed-no-version-bump,payment-required   # opt in; empty = never fails
    warn-on: needs-auth,down,injection-flag,priority-claim-flag
    ignore-servers: mcp.linear.app                                              # allow-list
```

Or put the same policy in `.frontierbuilder.yml`:

```yaml
fail-on: [new-write-tools, tools-changed-no-version-bump, payment-required]
warn-on: [needs-auth, down, injection-flag, priority-claim-flag]
ignore:
  servers: [mcp.linear.app]
  tools: ["search_*"]
```

`new-write-tools` and `tools-changed-no-version-bump` compare with a pinned state: run once with `update-pins: true` and commit `.frontierbuilder-pins.json`. All rules: [action/README.md](action/README.md#rules).

Only a cleaned URL is sent and printed: no credentials, query or fragment, and key-like path segments become `REDACTED`. Headers, env and stdio commands are never read out.

## Tools / 工具

| Tool | Input | Returns |
|---|---|---|
| `search_radar` | `query?`, `category?`, `limit?` (default 10, max 50) | Matching records (name, pitfalls, tool idea, category). Every query word must match. No query means newest first. |
| `check_tool` | `name` (required, e.g. `{"name": "Cursor"}`) | Best fuzzy match with a verdict line, pitfalls, pricing, source, URL, and tool idea. If nothing matches, a "not tracked yet" message with the [submit link](https://github.com/robortdog/frontierbuilder-site/issues/new?template=submit-tool.yml). A missing or empty `name` returns an error that says what to pass. |
| `list_categories` | none | Categories with counts. |
| `check_mcp_server` | `server` (required: name, MCP Registry name or endpoint URL, e.g. `{"server": "https://mcp.stripe.com"}`) | Facts from our own read-only scans of remote servers in the official MCP Registry (no scores): a fixed daily cohort from the 2026-12-19 sample plus a registry-wide daily scan list that grows each run; `servers_tracked` counts both (servers.json + part files): name + URL, last scan date and result, auth seen (`none` / `unknown`; the scanner does not record API key vs OAuth), tool count, write- and destructive/delete-type tool names, suspicious-text rule ids, tools added/removed and server version change over about 7 days; since 2027-01-01 also 7- and 30-day latency medians (from GitHub Actions runners, not your latency), the CDN / edge provider when a documented response header proves it (otherwise unknown), and which tools have a dry-run / preview / confirm / validate-only style parameter. Ends with the scan date, the method link and the source line. Unmatched queries get a plain "not tracked" reply. Matching upcoming deadlines for the server (entries about its MCP endpoint, by brand) are appended. |
| `check_tool_description` | `text` (required, up to 20,000 chars; may include parameter descriptions), `tool_name?` | Runs our own text rules on the description you send: the suspicious-text rules from the MCP audit (`audit/src/checks.ts` `SUSPICIOUS_RULES`, with severity) and the instruction-like rules from the drift radar (`audit/src/drift.ts` `INSTRUCTION_RULES`), imported directly so they never drift from the scans. Each hit: rule id, rule set, severity, where (`text` / `tool_name`), UTF-16 `start`/`end`, the matched span (invisible characters shown as `<U+XXXX>`), context and a one-line meaning. Summary is only "No known patterns found." or "N patterns found."; no verdicts. The text is never logged or counted (the live tail line shows only its length and the hit count). |
| `verify_tool_list` | `server` (required; name, registry name or URL), `tools?` (names, or objects with `name` + optional `description`, `inputSchema`, `annotations`, `title`, `outputSchema`; max 1000) and/or `tools_sha256?` | Compares the tool list the agent sees with our latest stored scan of that server: `same` / `changed` (for the fields compared), tools added and removed, description / input-schema (param-level, breaking flagged) / annotation changes, new write-type tools, medium/high text-rule ids in added or changed descriptions, both sha256 values, and our scan date. Only the fields the agent sends are compared. Daily-tracked servers are compared against the full stored list (`drift-data` `objects/<sha256>.json.gz`, hash-checked on load); servers we only have names for, or no tool list at all, get a plain "no full snapshot" / "no tool list" note. The canonical hash: tools sorted by name, only `name`/`title`/`description`/`inputSchema`/`outputSchema`/`annotations`, object keys sorted, `JSON.stringify` without whitespace (`audit/src/drift.ts` `canonicalTools`). |
| `diagnose_mcp_connection` | `server` (required; name, registry name or URL; credentials, `?query` and `#fragment` dropped), `live?` (default `false`) | Call after a connection to a remote MCP server failed. Our latest scan facts on why, each as a finding with a code and category: down (`down_dns`, `down_tls`, `down_timeout`, `down_connection`, `down_http_5xx`, `down_http_404`), needs auth (`needs_auth`, `oauth_metadata_seen` with the authorization server, PKCE and dynamic client registration facts), `payment_required` (HTTP 402 offer, x402 or other), `protocol_version_mismatch`, `transport_mismatch` (the registry lists one transport, the other answered), `rate_limited` (HTTP 429), plus the last date it answered and 7-day uptime. `fix_hints` only when a hint follows from a finding (use the transport that answered, the registry URL, an OAuth-capable or pre-registered client, x402 support, Retry-After). `live: true` adds a read-only probe from the Worker: one `initialize` POST and/or one SSE GET (plus the OAuth protected-resource metadata GET on a 401), 4 s per request, https on port 443 with public hostnames only, redirects re-checked, 5 probes a minute per caller IP (sha256-hashed into the key, never stored) and per target host (Cloudflare Rate Limiting binding `PROBE_LIMITER`). No tools/list, no tool calls, no credentials. HTTP: `GET /diagnose?server=<name or URL>&live=1`. |
| `alternatives` | `server_or_tool` (required; MCP server name/URL or AI tool name), `kind?` (`mcp_server` / `ai_tool`, for ambiguous names), `limit?` (default 3, max 10) | For an MCP server: other tracked servers that look like the same kind, by shared distinctive tool-name and server-name keywords (IDF-weighted cosine over all tracked servers; at least 2 shared keywords and similarity >= 0.35; other hosts only; the MCP Registry has no category field), with facts side by side for the server and each alternative: auth seen, tool count, write/delete-type tools, rule hits, recent changes, upcoming deadlines. For an AI tool: other products (one per product family) in the same radar category, with tier, pricing, pitfalls and deadlines. Labelled "Similar by our data, not endorsements."; returns nothing rather than weak matches. |
| `upcoming_deadlines` | `tool?`, `vendor?`, `change_type?` (`model-retirement`, `api-retirement`, `shutdown`, `deprecation`, `auth-change`, `pricing-change`), `within_days?` (default 90, max 365), `limit?` (default 20, max 50) | Officially announced, dated changes from today to today + `within_days`, soonest first: date, `days_left`, tool, vendor, change type, what changes, agent impact, vendor `source_url`, evidence, checked date. Fuzzy `tool` (every word must appear, typos tolerated) and `vendor` (`google` also matches Google Cloud, `aws` matches Amazon Web Services). Says how many matching entries fall after the window. Ends with the calendar's update date and the source line. `check_tool` appends the deadlines that name the matched tool. |

All tools are annotated `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: false` (except `diagnose_mcp_connection`: `openWorldHint: true`, because `live: true` contacts the named server). Every result ends with `Source: Frontier Builder — https://frontierbuilder.ai`.

### Structured output / 结构化输出

Every tool publishes a JSON `outputSchema` in `tools/list` and returns `structuredContent` next to the text reply, so agents can write rules on fields (for example "ask the user before connecting if `server.write_tools` is not empty"). Every structured reply has `data_date` (YYYY-MM-DD of the data behind it), `loaded_from` (`live` / `snapshot`) and `source` (always `Source: Frontier Builder — https://frontierbuilder.ai`). Field names are snake_case; risk-relevant facts are plain fields (`auth_seen`, `tool_count`, `write_tools`, `destructive_tools`, `suspicious_rules`, `recent_changes`, `pitfall_count`, `pain_points`, `source_url`). Tool errors (e.g. a missing required argument) stay plain `isError` text with no `structuredContent`.

每个工具都在 `tools/list` 里发布 JSON `outputSchema`，并在文本回复旁返回 `structuredContent`，agent 可以直接按字段写规则。每个结构化回复都带 `data_date`、`loaded_from` 和 `source`。

## Local dev & test / 本地开发与测试

```bash
npm install
npm run dev          # wrangler dev -> http://localhost:8787/  and  http://localhost:8787/mcp
npm test             # unit tests + end-to-end (starts wrangler dev on :8799, uses the official MCP client)
npm run test:unit    # matching/search logic only
npm run typecheck
npm run snapshot     # refresh the bundled fallback snapshot from the live site
```

The e2e test starts `wrangler dev` and covers `GET /`. It also runs the official `@modelcontextprotocol/client` (connect, `tools/list`, every tool) and raw 2025-style JSON-RPC (`initialize`, `tools/list`, `tools/call`, invalid input). Finally it checks that `tool_call` log lines are emitted.

e2e 测试会自动启动 `wrangler dev`，用官方 MCP 客户端和原始 JSON-RPC 各跑一遍 initialize、tools/list 和 3 个工具的调用。

Manual check with MCP Inspector / 手动调试: `npx @modelcontextprotocol/inspector`, then connect to `http://localhost:8787/mcp` with transport "Streamable HTTP".

## Deploy / 部署

```bash
npx wrangler login     # owner runs this once (opens browser) / 所有者自行登录一次
npm run deploy         # = wrangler deploy -> https://frontierbuilder-mcp.<your-subdomain>.workers.dev
curl https://frontierbuilder-mcp.<your-subdomain>.workers.dev/
```

After a new deep test is published on the site (`data/deep-tests/*.json`), run `npm run deeptests:snapshot` and redeploy (`npm run deploy`): deep tests are bundled, not fetched live (only their version check is). After a re-test (new `package.version` on the site), refresh the snapshot the same way.

Output schemas use `z.looseObject` (no `additionalProperties: false`), so adding a reply field stays compatible with clients that cached an older `tools/list`; `test/outputschema.test.ts` enforces this.

### Optional custom domain `mcp.frontierbuilder.ai` / 可选自定义域名

The `frontierbuilder.ai` zone must be on the same Cloudflare account. It already is if the site's DNS is managed there for Pages. Do one of the following:

前提：`frontierbuilder.ai` 的 DNS 托管在同一个 Cloudflare 账号下。然后二选一：

1. Uncomment the `routes` line in `wrangler.jsonc` (`{ "pattern": "mcp.frontierbuilder.ai", "custom_domain": true }`), then run `npm run deploy`. Cloudflare creates the DNS record and certificate.
   在 `wrangler.jsonc` 中取消 `routes` 注释后重新 `npm run deploy`，Cloudflare 会自动创建 DNS 记录和证书。
2. Or go to Dashboard → Workers & Pages → `frontierbuilder-mcp` → Settings → Domains & Routes → Add → Custom domain → `mcp.frontierbuilder.ai`.

## Connect / 连接

Claude (claude.ai, Desktop, mobile): Frontier Builder Radar is listed as a community connector in the [Claude Connectors Directory](https://claude.ai/directory/connectors/frontierbuilder-radar). Open that page while signed in to Claude and add the connector there; it then shows under Settings → Connectors and can be turned on per chat from the tools menu. No account or API key on our side.

Claude（网页、桌面、手机）：已作为社区连接器收录在 [Claude Connectors Directory](https://claude.ai/directory/connectors/frontierbuilder-radar)，登录 Claude 后在该页添加，之后会出现在 设置 → 连接器 中，可在对话的工具菜单里按需启用，无需账号或 API key。

Claude Code:

```bash
claude mcp add --transport http frontierbuilder https://mcp.frontierbuilder.ai/mcp
# or the workers.dev URL / 或用 workers.dev 地址
```

Claude Code plugin (check an MCP server before you add or use it / 添加或使用 MCP 服务器前先检查): bundles this server, a `/frontier-builder:check-mcp-server <name or URL>` skill (`check_mcp_server`, then `verify_tool_list` with the tool list Claude sees once connected) and an optional suggest-only hook for new servers in your config.

```
/plugin marketplace add robortdog/frontierbuilder-mcp
/plugin install frontier-builder@frontierbuilder
```

Only the server name or URL (credentials, query and fragment removed) and, after connecting, that server's tool list leave your machine; the hook sends nothing. Details: [`plugins/claude-code/README.md`](plugins/claude-code/README.md).

插件只发送服务器名或 URL（去掉凭据、查询串和片段），连接后再发送该服务器的工具列表；hook 不发送任何内容。

Cursor: add this to `~/.cursor/mcp.json` (global) or `.cursor/mcp.json` (project):

```json
{ "mcpServers": { "frontierbuilder": { "url": "https://mcp.frontierbuilder.ai/mcp" } } }
```

Cline: add this to `cline_mcp_settings.json` (MCP Servers → Configure → "Configure MCP Servers"). Nothing to clone, build or install; no API key. Step-by-step for agents: [`llms-install.md`](llms-install.md).

```json
{ "mcpServers": { "frontierbuilder": { "type": "streamableHttp", "url": "https://mcp.frontierbuilder.ai/mcp" } } }
```

## Server Card / 服务卡片

`GET https://mcp.frontierbuilder.ai/mcp/server-card` returns the [SEP-2127](https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/seps/2127-mcp-server-cards.md) Server Card (`<streamable-http-url>/server-card`), `Content-Type: application/mcp-server-card+json`, open CORS, `Cache-Control: public, max-age=3600` and an `ETag` (`If-None-Match` gets `304`). It is built in `src/card.ts` from `server.json`, so the card, the registry entry and the live `serverInfo` share one `name` / `version`. CI validates it against the vendored schema in `schemas/` (`test/card.test.ts`). Fetching it is not a tool call and is not counted.

## Usage metrics / 调用统计

Workers Logs and invocation logs are **off** (`observability.enabled: false`, `logs.invocation_logs: false` in `wrangler.jsonc`), so Cloudflare keeps no per-request records (URL, headers, IP) and no console lines for this Worker. Lookup arguments (`query`, `name`, `server`, ...) and what they matched are never logged.

Workers Logs 和 invocation logs 已关闭，Cloudflare 不保留请求记录（URL、请求头、IP）或日志行。查询参数及其匹配结果从不记录。

For live debugging only, `npx wrangler tail --format json | grep tool_call` shows one line per tool call with counts, timing, status and error codes, for example (nothing is stored):

```json
{"event":"tool_call","tool":"check_tool","found":true,"data":"live","ms":42}
```

The per-tool call counts below (Analytics Engine) are separate and stay on.

### Daily call counts (Analytics Engine) / 每日调用次数

For a per-tool, per-day history, every tool call writes **one** Workers Analytics Engine data point (binding `CALLS`, dataset `frontierbuilder_mcp_calls`, see `wrangler.jsonc` and `src/counter.ts`):

| field | value |
|---|---|
| `index1` | tool name |
| `blob1` | tool name (`search_radar`, `check_tool`, `list_categories`, `check_mcp_server`, `upcoming_deadlines`, ...), or `initialize` for a 2025-protocol handshake |
| `blob2` | outcome: `ok`, `not_found` (check_tool / check_mcp_server found nothing tracked, upcoming_deadlines returned no entries) or `error` (missing name, `isError` result or thrown error) |
| `blob3` | traffic: `test` when the request has `X-FB-Test: 1` (or `?fb_test=1` on the URL), else `real`. Empty on points written before this field existed |
| `blob4` | coarse client name from MCP `clientInfo.name`: lowercased, versions stripped, `[a-z0-9._-]` only, max 32 chars; `unknown` when not sent. `http` for the plain HTTP routes (`http_check`, `http_data_json`, `http_data_csv`) |
| `blob5` | client version from MCP `clientInfo.version`, cut to `major.minor` (`2.3.4` -> `2.3`); `unknown` when missing or not numeric; `n/a` on the HTTP routes. Empty before 2027-01-01 |
| `blob6` | User-Agent family: a fixed label from a list in `src/counter.ts` (`claude-user`, `chatgpt-user`, `gptbot`, `perplexity-user`, `googlebot`, `cursor`, `glama`, `curl`, `python-requests`, `node`, `browser`, ...), `other` when nothing matches, `none` without the header. Never any part of the header itself. Empty before 2027-01-01 |
| `double1` | `1` |

Counts only: no query text, looked-up names, IP, User-Agent string, patch version or session id go into this dataset. `npm run calls` prints, besides the per-day tables, real traffic per `client@major.minor` and per User-Agent family (MCP tool calls, initialize handshakes, `/check`, bulk downloads), so we can see which clients and fetchers (Claude, Cursor, ChatGPT, directory probers) call us.

**Test traffic.** Our own scripts and tests send `X-FB-Test: 1`: the audit scanner when it probes `mcp.frontierbuilder.ai` (`audit/src/probe.ts`) and the e2e tests. Do the same in any manual check against production (`curl -H 'X-FB-Test: 1' ...`, or add `?fb_test=1` to the URL in a client config).

**Site usage (`POST /event`, `src/events.ts`).** frontierbuilder.ai's beacon counts two things in the same dataset, one point each: `site_check_search` (a lookup on /check/; `blob5` = `form`, `example` or `link`) and `site_download` (a click on a data download link; `blob5` = a file id from a fixed list such as `state-json` or `servers-csv`). `blob4` is `site`. Anything outside those fixed labels is stored as `other`; the searched name or URL, page URL, referrer, IP and User-Agent string are never stored. `blob3` is `real` only for requests whose `Origin` is `https://frontierbuilder.ai` (previews and other origins count as `test`). The endpoint always answers 204.

**Client names.** The server is stateless. A 2026-protocol client sends `clientInfo` on every request, so its tool calls carry the client name. A 2025-protocol client sends it only in `initialize`, so its tool calls show `unknown` and the Worker counts the `initialize` itself (one `initialize` point per handshake, with the client name) as the per-client signal. Analytics Engine keeps data for 3 months; check Cloudflare's current limits.

每次工具调用写一条 Analytics Engine 数据点，只含工具名、结果（ok / not_found / error）、real/test 标记和粗粒度客户端名、客户端主次版本号（如 2.3）和 User-Agent 类别（固定标签，如 claude-user、curl、browser，不存 UA 原文），不含查询内容、IP 或会话 id。我们自己的脚本和测试带 `X-FB-Test: 1`，计为 test。

**One-time setup (owner) / 一次性设置：**

1. Deploy as usual (`npm run deploy`); the dataset is created on the first write.
2. Create an API token: Dashboard → My Profile → API Tokens → Create Custom Token, permission **Account → Account Analytics → Read**, limited to this account. Keep it out of the repo.
3. Find the account id (Dashboard → Workers & Pages, right-hand sidebar).

**Print per-tool, per-day counts, real vs test per day and calls per client for the last 7 days / 打印最近 7 天按工具按天的次数、每天 real/test 和按客户端的次数:**

```sh
CF_ACCOUNT_ID=<account id> CF_API_TOKEN=<token> npm run calls          # last 7 UTC days
CF_ACCOUNT_ID=<account id> CF_API_TOKEN=<token> npm run calls -- 30    # last 30 days (max 90)
```

Output:

```text
day         tool             total     ok  not_found  error
2026-12-31  check_tool          12      9          3      0

day         calls_real  calls_test  unmarked  init_real  init_test
2026-12-31           8           4         0          5          1

client                            calls_real  calls_test  unmarked  init_real  init_test
cursor                                     0           0         0          5          0
unknown                                    8           0         0          0          0
claude-code                                0           4         0          0          0
frontierbuilder-mcp-audit                  0           0         0          0          1
```

`unmarked` = points written before the traffic / client fields existed (up to 2026-12-30).

The same query by hand (SQL API, `POST https://api.cloudflare.com/client/v4/accounts/$CF_ACCOUNT_ID/analytics_engine/sql` with `Authorization: Bearer $CF_API_TOKEN`):

```sql
SELECT
  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,
  blob1 AS tool,
  blob2 AS outcome,
  blob3 AS traffic,
  blob4 AS client,
  SUM(_sample_interval * double1) AS calls
FROM frontierbuilder_mcp_calls
WHERE timestamp > NOW() - INTERVAL '7' DAY
GROUP BY day, tool, outcome, traffic, client
ORDER BY day, tool, outcome, traffic, client
FORMAT JSON
```

`_sample_interval` corrects for Analytics Engine sampling, so the sums stay accurate at high volume.

## MCP audit scanner / MCP 审计扫描器

[`audit/`](audit/) is a separate CLI that audits **other** public MCP servers. It is not part of the Worker bundle and is never deployed.

[`audit/`](audit/) 是独立的命令行工具，用来审计**其他**公开 MCP 服务器；不属于 Worker，也不会被部署。

```bash
npx tsx audit/src/scan.ts --url https://mcp.frontierbuilder.ai/mcp   # audit one server, JSON to stdout
npm run audit                  # scan remote servers from the official MCP Registry (resumable)
npm run audit:summary          # rebuild summary.md from results on disk, no network
npm run test:audit             # unit tests for the checks
```

- **Read-only.** Each server receives only `initialize`, `notifications/initialized` and `tools/list`, never `tools/call`. 10 s timeout, at most 1 retry, 5 servers in parallel and at most 1 per host, public hosts only, User-Agent `frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)`. A 401/403 or OAuth challenge is recorded as `auth_required` and the probe stops; an HTTP 402 with a payment offer (e.g. x402) as `payment_required` (nothing is paid). If the listed transport answers 404/405, the other one (SSE vs streamable HTTP) is tried once.
- **Checks:** blast radius and annotation coverage, token overhead of the tool list, LLM-friendliness of descriptions, and suspicious patterns (signals, not verdicts), combined into an A–F grade. The checks are a pure module ([`audit/src/checks.ts`](audit/src/checks.ts)), so they can later back an `audit_mcp` tool. Rubric and details: [`audit/README.md`](audit/README.md).
- **Published results:** [`audit/results/2026-12-19/sample-1000/`](audit/results/2026-12-19/sample-1000/) holds a fixed-seed random sample of 1,000 registry servers (`summary.md`, plus per-server metrics in `results.json`; raw tool lists are not included).

## Publish checklist / 发布清单

Deploy first. A public `/mcp` URL is required everywhere.

先部署，各平台都要求有公开可访问的 `/mcp` 地址。

### Official MCP Registry ([docs](https://modelcontextprotocol.io/registry/quickstart))

- [ ] Push this repo to GitHub as `robortdog/frontierbuilder-mcp`, or edit `repository.url` in `server.json` to match.
- [ ] Make sure `remotes[0].url` in `server.json` is the live URL. The draft uses `https://mcp.frontierbuilder.ai/mcp`; switch it to the workers.dev URL if you skip the custom domain.
- [ ] Publish from GitHub Actions, nothing to install or log in to locally: bump `version` in `server.json` on `main` (the registry rejects a version it already has), then Actions → **Publish to MCP Registry** → Run workflow on `main` ([`.github/workflows/publish-registry.yml`](.github/workflows/publish-registry.yml)). It downloads a pinned, Sigstore-verified `mcp-publisher` release, runs `mcp-publisher login github-oidc` (GitHub OIDC; the registry grants `io.github.<repository owner>/*`, here `io.github.robortdog/*`, no secret needed) and `mcp-publisher publish` (validates `server.json`). Manual only: no schedule, no push trigger.
- [ ] Verify: the workflow's last step prints name, version and description from `curl "https://registry.modelcontextprotocol.io/v0/servers?search=frontierbuilder"` and fails if the new version is not listed.
- [ ] Fallback by hand: install `mcp-publisher` (Homebrew `brew install mcp-publisher`, or a release binary from github.com/modelcontextprotocol/registry), `mcp-publisher login github` as `robortdog`, then `mcp-publisher publish`.
- [ ] Optional: use a domain-based name such as `ai.frontierbuilder/radar` with `mcp-publisher login dns --domain frontierbuilder.ai` (Ed25519 key plus a TXT record). The name and URL then visibly belong to the same publisher.
- [ ] Each later release: bump `version` in `server.json`, merge to `main`, then run the workflow again.

`server.json` is a draft written against the `2025-12-11` schema, the current one according to the registry docs as of 2026-12. The description is 95 characters, under the 100-character limit. Validate it again with `mcp-publisher publish` before relying on it.

### Smithery

- [ ] Nothing to submit. Smithery (now part of Arcade) shut down its connection services on 2026-10-31, deprecated its CLI, and now shows a curated set of verified servers with no documented submission path. No `smithery.yaml` is needed.

### Glama

- [x] Listed: Glama mirrored the registry entry as a connector, https://glama.ai/mcp/connectors/io.github.robortdog/frontierbuilder-radar (checked 2026-12-30).
- [ ] To claim ownership, open the listing, choose "Claim ownership", and follow the verification Glama shows (for example a `/.well-known/glama.json` on the server's domain). For the GitHub repo listing, a root `glama.json` with `maintainers: ["robortdog"]` works. Verify the exact format on Glama before adding either.

## Listings / 收录

- Official MCP Registry: [`io.github.robortdog/frontierbuilder-radar`](https://registry.modelcontextprotocol.io/v0/servers?search=frontierbuilder)
- Claude Connectors Directory (community connector): [Frontier Builder Radar](https://claude.ai/directory/connectors/frontierbuilder-radar)
- Glama connector: [Frontier Builder Radar](https://glama.ai/mcp/connectors/io.github.robortdog/frontierbuilder-radar), where you can browse the tools and try the server online.

[![Frontier Builder Radar MCP connector](https://glama.ai/mcp/connectors/io.github.robortdog/frontierbuilder-radar/badges/score.svg)](https://glama.ai/mcp/connectors/io.github.robortdog/frontierbuilder-radar)
