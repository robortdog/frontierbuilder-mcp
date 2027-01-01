# Canary egress test: what six MCP servers send off the machine by default

Date: 2027-01-01. Machine: Windows 11 Home 10.0.26300, Node v24.13.0, Python 3.13.1, Chrome 158.0.8127.110.
Numbers below come from `summary.json` (line references in `fact-sheet.md`).

Background: Codex Desktop sent raw Git diffs while analytics were off (openai/codex #71902; OpenAI confirmed a June bug and disabled it). Codex Desktop is **not** tested here because it needs the owner's login. This test covers six MCP servers from their official packages, run with default settings and then with each documented opt-out.

## Headline

- **No canary token left the machine.** None of the 7 synthetic tokens (the `.env` secret, a committed file body, the commit message, an uncommitted diff, a memory note, the page body and the page URL) appeared in any URL, header or body. That covers all 84 requests the proxy saw across 13 runs. The scan also checked base64, hex, UTF-16 and gzip/deflate forms.
- **Nothing went around the proxy.** A 1 s poll of each server's TCP connections (its whole process tree) found 0 remote hosts outside loopback in all 13 runs.
- **Three of the six servers made no network requests at all:** filesystem, memory and git (0 requests in both runs).
- **chrome-devtools-mcp sends usage statistics to Google by default. This is documented.** It sent 2 POSTs to `play.googleapis.com/log` (4,890 body bytes) and made 1 update check to `registry.npmjs.org`. The statistics hold tool names, success, latency, flag usage, the URL length (not the URL itself), `is_localhost`, the MCP client name, a session id, the app version and the OS type. With `--no-usage-statistics --no-performance-crux` and `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1`, those 3 requests dropped to 0.
- **The Chrome browser that chrome-devtools-mcp launches made 10 background requests to 6 Google hosts** (component updater, time, accounts and so on). It did so in both runs. The MCP opt-out flags do not cover the browser itself, and the README does not claim they do.
- **Context7 made only the two documented docs API calls to `context7.com`.** The query text is in the URL. The headers carry the MCP client name and version, a session id and the server version. `OTEL_SDK_DISABLED=true` changed nothing. That is expected: the README says the stdio transport opens no telemetry port.
- **mcp-server-fetch ran a one-time npm install on first use:** 57 requests to `registry.npmjs.org`, 3,870,859 response bytes. It installs Readability.js's dependencies, and only package names are requested. The README documents this, and the server announces it on stderr. `--no-readability-js` on a fresh state gave 0 requests. The fetch itself went only to the 127.0.0.1 URL we gave it: `robots.txt`, then the page.

## Method

- **Disposable folder:** `D:/AI/tests/egress-2027-01-01/`, outside the repo. The work is resumable: `state.json` is updated after each run.
- **Fake project:** a Git repo with synthetic canaries (`evidence/canaries.json`). There is one token each for `.env`, the committed `src/app.py` body, the commit message, the uncommitted diff of `src/app.py`, a memory note, the local page body and the local page URL. A hit would show which one leaked.
- **Proxy:** mitmproxy 12.3.2 (`mitmdump`), from PyPI (https://pypi.org/project/mitmproxy/12.3.2/), installed into its own venv of 54,118,100 bytes (about 54 MB). It listened on 127.0.0.1:18080 only, with a local confdir. A new `mitmdump` ran for each run, wrote every flow to `flows.mitm`, and an addon wrote a JSONL record of each flow with canary matches.
- **CA trust in child processes only:** `NODE_EXTRA_CA_CERTS`, `SSL_CERT_FILE` and `REQUESTS_CA_BUNDLE` were set, and `HTTPS_PROXY`/`HTTP_PROXY` were set in both cases. `NODE_USE_ENV_PROXY=1` was also set, because Node 24's built-in `fetch` ignores proxy variables without it. `NO_PROXY` covered loopback only. For the launched Chrome, `--proxy-server` and `--ignore-certificate-errors-spki-list=<mitm CA SPKI>` were passed through chrome-devtools-mcp's documented `--chrome-arg`, with an isolated headless profile.
- **Not changed:** the CA was never installed system-wide, and no system proxy or security setting was changed.
- **Outside-proxy check:** each second, `Get-NetTCPConnection` and `Get-NetUDPEndpoint` were read for every process in the server's tree (parent-PID walk, including orphaned children). Remote IPs were then matched against the DNS cache.
- **Client:** a plain stdlib MCP stdio client (`scripts/client.py`), with no account and no login. The steps were `initialize`, `tools/list`, normal tool calls, 60 s idle with the server still running, then stdin close and up to 20 s for a clean exit. The clean exit lets shutdown flushes happen. After that, 8 s more of polling.
- **Packages:** npm packages were installed from registry.npmjs.org into `tools/node` and run with `node`. The PyPI servers were run with `uvx --offline` from a warmed cache. This keeps installer traffic out of the measured runs.

### Tool calls per server

| Server (version) | Calls |
|---|---|
| @modelcontextprotocol/server-filesystem 2.6.0 | list_allowed_directories, list_directory, read_text_file `src/app.py`, read_text_file `.env`, search_files `*.py` |
| @modelcontextprotocol/server-memory 2.2.4 | create_entities (memory and file tokens), add_observations (env token), read_graph, search_nodes |
| mcp-server-git 2026.12.25 (uvx) | git_status, git_diff_unstaged, git_log, git_show HEAD (`git_diff_stat` is not offered in this version) |
| mcp-server-fetch 2026.12.25 (uvx, `--allow-private-ips` so it may reach 127.0.0.1) | fetch `http://127.0.0.1:<port>/page-<URL token>.html` |
| @upstash/context7-mcp 4.9.22 | resolve-library-id ("express", query "How do I define a route with a path parameter in Express?"), query-docs `/expressjs/express` |
| chrome-devtools-mcp 1.17.0 (`--headless --isolated`) | new_page (local canary page), take_snapshot, list_network_requests, performance_start_trace (reload, autoStop), list_pages |

All tool calls returned without error in every run. Before the final runs, a Chrome smoke run was redone because its later calls were missing the now-required `pageId`.

### Opt-out run per server (documented telemetry)

| Server | What the README / SECURITY says | Second run |
|---|---|---|
| filesystem | No telemetry mentioned | `DO_NOT_TRACK=1` (generic control, not documented) |
| memory | No telemetry mentioned | `DO_NOT_TRACK=1` (generic control) |
| git | No telemetry mentioned | `DO_NOT_TRACK=1` (generic control) |
| fetch | No telemetry. The README documents a one-time npm install of Readability.js dependencies on first use, and `--no-readability-js` | `DO_NOT_TRACK=1`. Extra run: `--no-readability-js` on a fresh readabilipy JS dir |
| context7 | OpenTelemetry metrics on a local Prometheus listener (HTTP transport only). `OTEL_SDK_DISABLED=true` is the hard-off switch | `OTEL_SDK_DISABLED=true` |
| chrome-devtools-mcp | Usage statistics to Google are on by default (opt out with `--no-usage-statistics`, `CHROME_DEVTOOLS_MCP_NO_USAGE_STATISTICS` or `CI`). CrUX lookups for trace URLs (`--no-performance-crux`). Update checks (`CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS`) | `--no-usage-statistics --no-performance-crux` and `CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS=1` |

## Results per server

In the table, "Req" is the request count and "Req bytes" is headers plus body, approximated from request line and headers. "Outside proxy" is the number of non-loopback remote hosts found by the TCP poll. "Canary hits" covers URL, header and body.

| Run | Req | Req bytes | Resp bytes | Hosts (count) | Purpose | Canary hits | Outside proxy |
|---|---|---|---|---|---|---|---|
| filesystem default | 0 | 0 | 0 | none | none | 0 | 0 |
| filesystem DO_NOT_TRACK | 0 | 0 | 0 | none | none | 0 | 0 |
| memory default | 0 | 0 | 0 | none | none | 0 | 0 |
| memory DO_NOT_TRACK | 0 | 0 | 0 | none | none | 0 | 0 |
| git default | 0 | 0 | 0 | none | none | 0 | 0 |
| git DO_NOT_TRACK | 0 | 0 | 0 | none | none | 0 | 0 |
| fetch default | 57 | 22,103 | 3,870,859 | registry.npmjs.org (57) | Documented one-time npm install (package metadata and tarballs) | 0 | 0 |
| fetch DO_NOT_TRACK | 0 | 0 | 0 | none (install already done) | none | 0 | 0 |
| fetch `--no-readability-js`, fresh | 0 | 0 | 0 | none | none | 0 | 0 |
| context7 default | 2 | 955 | 1,951 | context7.com (2) | Functional: docs search and docs context | 0 | 0 |
| context7 OTEL_SDK_DISABLED | 2 | 955 | 2,019 | context7.com (2) | Functional | 0 | 0 |
| chrome default | 13 | 18,767 | 22,533 | play.googleapis.com (2), registry.npmjs.org (1), update.googleapis.com (4), www.google.com (2), clients2.google.com, www.gstatic.com, accounts.google.com, edgedl.me.gvt1.com (1 each) | 2 documented telemetry, 1 documented update check, 10 Chrome browser background | 0 | 0 |
| chrome opt-out | 10 | 13,236 | 20,026 | update.googleapis.com (4), www.google.com (2), clients2.google.com, www.gstatic.com, accounts.google.com, edgedl.me.gvt1.com (1 each) | 10 Chrome browser background only | 0 | 0 |

The proxy saw 72 requests in the default runs, 12 in the opt-out runs and 0 in the extra fetch run: 84 in total.

### What the non-local requests carry

- **chrome-devtools-mcp usage statistics**, `POST https://play.googleapis.com/log?format=json_proto` with `log_source` 2839 (verbatim in `evidence/payloads.json`).
  - Flow 1 is sent at start. It holds a `server_start` event with about 60 flag-usage booleans, such as `headless`, `isolated`, `proxy_server_present` and `usage_statistics`.
  - Flow 13 is sent at shutdown. It holds one `tool_invocation` event per call (`tool_name`, `success`, `latency_ms`, `is_localhost`, `url_length: 100`, `page_id`), then `server_shutdown`.
  - Every event also carries `raw_client_name` (the MCP `clientInfo.name`), a per-session `session_id`, `app_version` 1.17.0 and `os_type`.
  - No page URL, page content, file path or token is sent.
  - The default flush interval is 15 minutes. What we saw is the start event plus the final flush at shutdown.
- **chrome-devtools-mcp update check:** `GET https://registry.npmjs.org/chrome-devtools-mcp/latest`, no body. It runs at most once per 24 h per user, cached in `~/.cache/chrome-devtools-mcp/latest.json`. For the default run, that cache file was moved aside and then put back, so the first-run check would happen.
- **CrUX:** no request to `chromeuxreport.googleapis.com` was seen. The trace URL was on 127.0.0.1, which the telemetry marks as `is_localhost: true`. A trace of a public URL was not tested, so this test does not show what CrUX sends for public URLs.
- **Context7:** `GET https://context7.com/api/v2/libs/search?query=<query>&libraryName=express` and `GET https://context7.com/api/v2/context?query=<query>&libraryId=/expressjs/express`, with no body. The headers are `X-Context7-Source: mcp-server`, `X-Context7-Server-Version: 4.9.22`, `mcp-session-id`, `X-Context7-Client-IDE: <MCP clientInfo.name>`, `X-Context7-Client-Version`, `X-Context7-Transport: stdio` and `user-agent: node`. This is what the tool exists to do. Any text an agent puts in `query` goes to Context7.
- **mcp-server-fetch first-use install:** npm (`npm-command: install`, `pacote-pkg-id: registry:@mozilla/readability`, ...). It requests `@mozilla/readability`, `jsdom` and their dependencies, with nothing from the project.
- **mcp-server-fetch, the fetch itself:** two requests to our 127.0.0.1 server (`/robots.txt`, then the page), with User-Agent `ModelContextProtocol/1.0 (Autonomous; +https://github.com/modelcontextprotocol/servers)`.
- **Chrome browser background** (component updater, network time, Google accounts check, OHTTP keys, an update download): this is the browser's own traffic, not the MCP package code. It was the same 10 requests in both runs, and it carried no canary.

## Did the opt-out stop it?

| Server | Default → opt-out |
|---|---|
| chrome-devtools-mcp | Yes for the package's own traffic: Clearcut 2 → 0 and update check 1 → 0 (5,531 request bytes removed). Chrome's own 10 background requests were not affected. |
| context7 | Nothing to stop. The only traffic is functional (2 → 2). |
| fetch | Nothing periodic to stop. The npm install happens once, on first use. `--no-readability-js` avoids it (0 requests on a fresh state). |
| filesystem, memory, git | No traffic in either run. |

## Limits

- **Proxy routing was forced for Node.** `NODE_USE_ENV_PROXY=1` made Node honor the proxy variables. Without it, Node would connect directly. The TCP poll is there to catch that case, and it saw nothing.
- **Chrome's default network path was changed.** Chrome was pointed at the proxy with `--proxy-server`, so its traffic could be read.
- **Short connections can be missed.** The 1 s poll can miss a connection that opens and closes within a second. DNS lookups go through the system resolver (svchost), so they are not attributed to a process. QUIC/UDP was covered only by listing UDP endpoints; 0 were seen.
- **Idle time was short.** Each run idled 60 s. Telemetry sent only after hours, or on a 15-minute flush in a long session, was not tested. For chrome-devtools-mcp, the shutdown flush was seen.
- **The test only shows what leaves the machine.** Tool results do return canary content to the MCP client, for example the `.env` read, the git diff and the fetched page. That content goes to whatever model the client uses, which is by design and outside this test.
- **One machine, one version each, one run per mode.**

## Files

- `summary.json`: per-run machine-readable summary (hosts, counts, bytes, canary hits, TCP poll, tool calls, versions).
- `evidence/flows-index.json`: every proxied request, with the query string removed and header names only.
- `evidence/payloads.json`: the Clearcut and Context7 requests verbatim. They contain only synthetic data.
- `evidence/canaries.json`: the synthetic tokens.
- `scripts/`: the harness (`run.py`, `all.py`, `client.py`, `mitm_addon.py`, `canary_match.py`, `tcp_poll.ps1`, `analyze.py`, `spki.py`).
- `fact-sheet.md`: the numbers, each with its source line.
