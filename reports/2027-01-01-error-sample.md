# Error / unreachable sample, MCP drift radar run 2027-01-01

Run: GitHub Actions 53116344586 (data on `drift-data`: `expand/runs/2027-01-01.json`, `expand/state.json.gz`).
The registry expansion probed 69,842 servers; 3,933 ended `error` and 2,359 `unreachable` (6,292, 9.0%).

## Method

- Random sample (seeded shuffle, one server per host) of the 6,292: 62 `error` + 38 `unreachable`, proportional to
  the run. 50 are first-time servers (first scanned 2027-01-01), 50 were scanned before.
- Re-probed on 2027-01-01, about 9 hours after the run, from a home PC (not a GitHub runner), one host at a time, 2 s
  between hosts, no credentials. Same `probe()` as the scanner (`audit/src/probe.ts`: initialize,
  notifications/initialized, tools/list; 10 s timeout, 1 retry).
- Only if that failed, three diagnostic read-only checks: the same probe with a 30 s timeout (timeouts and SSE only),
  the other transport (SSE vs streamable HTTP), and a plain GET of the URL.
- Per-server rows: `reports/2027-01-01-error-sample.csv`.

## Result

| bucket | count | notes |
|---|---:|---|
| server really down | 93 | DNS 18, TLS 6, refused/reset 5, no answer in 10 s or 30 s 6, HTTP 5xx 21 (502/503/530/522/525/500), HTTP 404 26, 410 3, 405 4 (static site or redirect to a homepage), Vercel "deployment disabled" 402 3, server crash on tools/list 1 |
| needs auth / payment, we misread it | 1 | x402 paid endpoint: HTTP 402 with an x402 payment offer (up, pay-per-call) |
| our scanner issue | 2 | 1 registry says `sse`, server answers streamable HTTP (no transport fallback); 1 server rejects initialize without an `MCP-Protocol-Version` header (we send it only after initialize) |
| rate limited by us (HTTP 429) | 0 | 429s are already recorded as `not_scanned`, not `error` (since 2027-01-01) |
| other | 4 | transient or changed: 2 timeouts now answer tools/list (3 s and 7 s), 1 timeout now answers 401 + WWW-Authenticate, 1 HTTP 404 now 403 |

Timeouts were not a "timeout too short" problem: of the 6 persistent timeouts, none answered in 30 s and a plain GET
timed out too; 2 more that timed out at 10 s returned Cloudflare 522 / Railway 502 at 30 s. The 2 that now answer did so
well under 10 s.

## Estimate for the whole run

- Really down: 93 of 100 (95% Wilson interval 86–97%), about 5,850 of the 6,292 (5,430–6,080), so the real down share
  is about 8.4% of the 69,842 probed (7.8–8.7%) instead of 9.0%.
- Fixable on our side (scanner + 402 misread): 3 of 100, about 190 servers (roughly 60–540).
- Transient (answers again within hours): 4 of 100, about 250 servers.

Scanner issues are 2 of 100, under the 10-of-100 bar, so no probe changes in this PR. Candidates for later: send
`MCP-Protocol-Version` on initialize too, try the other transport when the registry's one answers 404/405, and file
HTTP 402 with an `x402Version` body as payment-required rather than `error`.

## HTTP 429 in the run

- Registry expansion: 101 HTTP 429 answers, recorded as `not_scanned` (so they are not in the 6,292). Counted per shard
  (`rateLimited` in each shard meta) but the run summary had no total; 478 30 s back-offs after a 429 or 503.
- Drift cohort (589 servers): 2 HTTP 429 answers, recorded as `error`, with no counter anywhere.
- Total: 103.

This PR adds the counters: `rateLimited` and `backoffs` at the top of `expand/runs/<run>.json` and in the job summary
(`audit/scripts/expand.ts`), and `totals.rateLimited` plus a "… of these, HTTP 429" row in the drift summary
(`audit/scripts/drift.ts`).
