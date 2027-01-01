# Fact sheet: canary egress test, 2027-01-01

For an article. Every number is followed by its source: a file and line in this folder. `S` means `summary.json` and `P` means `evidence/payloads.json`. Nothing here is public yet.

## Hook (context, not tested)

- Codex Desktop sent raw Git diffs with analytics off. OpenAI confirmed a June bug and disabled it. Source: openai/codex issue #71902. Codex Desktop was not tested, because it needs the owner's login.

## What was tested

- **6 MCP servers, official packages, 2 runs each, plus 1 extra fetch run: 13 runs.** Source: S `"run":` entries; results.md "Results per server".
- **Versions:** filesystem 2.6.0, memory 2.2.4, context7-mcp 4.9.22, chrome-devtools-mcp 1.17.0, mcp-server-git 2026.12.25, mcp-server-fetch 2026.12.25. Source: S 1135–1147 (`tool_versions`).
- **Proxy:** mitmproxy 12.3.2 from PyPI, venv 54,118,100 bytes. Source: S 1135–1147.
- **7 synthetic canary tokens** (.env, file body, commit message, uncommitted diff, memory note, page body, page URL). Source: `evidence/canaries.json` lines 2–8.
- **60 s idle after the tool calls in every run.** Durations ran from 73.7 s to 84.0 s. Source: S 758 (filesystem-default 74.7), 1032 (memory-default 73.7), 513 (fetch-default 84.0).

## Headline numbers

- **0 canary hits** in URLs, headers or bodies, in every run. Source: S 188, 361, 424, 488, 615, 674, 734, 800, 867, 937, 1008, 1069, 1131 (`canary_hits_total`).
- **0 remote hosts reached outside the proxy** in every run, by 1 s TCP polling of the process tree. Source: S 163, 338, 416, 480, 594, 655, 714, 792, 859, 927, 998, 1061, 1123 (`outside_proxy: {}`).
- **3 of 6 servers made 0 network requests** in both runs: filesystem, memory and git. Source: S 787, 854 (filesystem), 922, 993 (git), 1056, 1118 (memory).
- **84 proxied requests in total:** 13 + 10 (chrome), 2 + 2 (context7), 57 + 0 + 0 (fetch). Source: S 68, 249, 398, 462, 522, 709, 650.

## chrome-devtools-mcp 1.17.0

- **Default run:** 13 requests, 18,767 request bytes, 22,533 response bytes. Source: S 68–70.
- **Usage statistics (documented, on by default):** 2 POSTs to play.googleapis.com, 4,890 body bytes (5,350 with headers). Source: S 72–77.
- **Update check (documented):** 1 GET to registry.npmjs.org, with 181 request bytes. Source: S 83–86.
- **Chrome browser background:** update.googleapis.com 4 requests with 8,088 body bytes, and www.google.com 2 requests. Source: S 138–142, 129. The other background hosts got 1 request each. Source: S 96, 107, 118, 152.
- **Opt-out** (`--no-usage-statistics --no-performance-crux`, `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1`): 10 requests, 13,236 request bytes, all Chrome browser background. There was no play.googleapis.com and no registry.npmjs.org. Source: S 249–251, and the host keys at S 252–320.
- **Opt-out removed 3 requests and 5,531 request bytes:** 5,350 + 181. Source: S 75, 86.
- **What the statistics carry:** `server_start` flag usage. Source: P 50.
- **Per-call data:** each call carries `tool_name`, `success`, `latency_ms`, `is_localhost: true`, `url_length: 100` and `raw_client_name`. Source: P 103.
- **Shutdown event:** the shutdown flush ends with `server_shutdown`. Source: P 123.
- **No page URL, page text or token** appears in the statistics. Source: S 188 (`canary_hits_total: 0`).
- **Chrome TLS:** the opt-out run logged 3 client TLS closes at browser shutdown (www.google.com, update.googleapis.com, www.gstatic.com). Source: S 321–336.
- **CrUX:** no request to chromeuxreport.googleapis.com. The traced page was on 127.0.0.1. Source: S 72–155 (no such host key).

## @upstash/context7-mcp 4.9.22

- **Default:** 2 requests to context7.com, 955 request bytes, 0 body bytes, 1,951 response bytes. Source: S 398–407.
- **`OTEL_SDK_DISABLED=true`:** the same 2 requests and 955 request bytes. Source: S 462–471.
- **What it carries:** the query text in the URL. Source: P 129, 186. Its headers include `X-Context7-Client-IDE` (the MCP client name). Source: P 152, 209.

## mcp-server-fetch 2026.12.25

- **First use:** 57 requests to registry.npmjs.org (npm install of Readability.js dependencies), 22,103 request bytes, 3,870,859 response bytes. Source: S 526–531.
- **Second run** (install already done): 0 requests. Source: S 709.
- **`--no-readability-js` on a fresh readabilipy JS dir:** 0 requests. Source: S 650.
- **The README documents the install:** "Its JavaScript dependencies are then installed with npm on first use, which contacts the npm registry." Source: mcp-server-fetch 2026.12.25 PyPI METADATA, line 90.

## Sources outside this folder

- chrome-devtools-mcp README lines 35–39 (CrUX, `--no-performance-crux`).
- chrome-devtools-mcp README lines 41–55 (usage statistics on by default, opt-out flag and env vars).
- chrome-devtools-mcp README line 60 (`CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS`).
- chrome-devtools-mcp 1.17.0 `out/Default/gen/src/telemetry/watchdog/ClearcutSender.js` line 8: flush interval `15 * 60 * 1000`.
- @upstash/context7-mcp README lines 1563–1600 (OpenTelemetry; "The stdio transport does not open a telemetry port"; `OTEL_SDK_DISABLED=true` is the hard-off switch).
