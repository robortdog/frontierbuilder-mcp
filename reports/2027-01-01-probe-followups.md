# Probe follow-ups from the 2027-01-01 error sample

Three changes the owner approved after `reports/2027-01-01-error-sample.md`:

1. `MCP-Protocol-Version` is sent on `initialize` too (the version asked for in the body).
2. If the registry's transport answers its first request with 404/405, the other transport (SSE vs streamable HTTP) is
   tried once, no retry. Its answer is kept only if it is one (`ok`, `auth_required`, `payment_required`) and is
   recorded as `answeredTransport`.
3. HTTP 402 that carries a payment offer for the caller (an x402 `PAYMENT-REQUIRED` header, `x402Version` or "x402" in
   the body, an `accepts` field, or a `payment_required` code) is a new status, `payment_required`, with
   `payment.scheme` `x402` or `other`. It counts as an answered day for uptime. It is carried through to
   servers.json (`paymentScheme`), check_mcp_server (text and structured `payment_scheme`) and the site counts. Nothing
   is ever paid.

**Not every 402 is a payment offer.** Of the 487 HTTP 402s in the 01-01 run, at least 457 come from hosting
platforms that disabled the project: 274 carry Vercel `DEPLOYMENT_DISABLED` and 183 carry Vercel's plain
"Payment required" body, with `X-Vercel-Error: DEPLOYMENT_DISABLED` on the response. Supabase and router quota
notices add more. These have no offer for the caller and stay `error` with their reason text, so a hosting bill is
not labelled "payment required". This is the one place where the change is narrower than "every HTTP 402".

## Re-probe of the 3 affected sample servers (new probe, 2027-01-01, from a home PC, read-only)

| server | 01-01 run | now |
|---|---|---|
| https://agent.opsera.io/mcp (registry: sse) | error, `GET sse: HTTP 405` | **ok**, 11 tools, answered on streamable HTTP (fallback) |
| https://agentfi-gatewaye.onrender.com/v1/extract | error, `initialize: HTTP 402 {"x402Version":2,...}` | **payment_required**, x402 |
| https://taiwan-like.com/mcp | error, `HTTP 400 Missing required MCP-Protocol-Version header` | still error: with the header sent it now answers `-32022 Unsupported protocol version`; it speaks only the newer 2026-07-28 revision |
| https://mcp.okaytosend.com (control) | error, HTTP 402 (Vercel) | error, HTTP 402 (hosting disabled, not an offer) |

## How many 01-01 errors would move (3,933 errors in the run)

Each check below re-probed every server in its group (or a random sample where stated), one host at a time.
Per-server rows: `reports/2027-01-01-probe-followups.csv`.

| change | group in the 01-01 run | re-probed | moved out of error | estimate for the run |
|---|---|---:|---:|---:|
| Transport fallback, SSE listed, `GET sse: HTTP 404/405` | 153 | all 153 | 14 (12 ok with tool lists, 2 auth_required) | **14** |
| Transport fallback, streamable HTTP listed, `initialize: HTTP 404/405` | 1,809 | random 94 | 0 | about 0 (95% upper bound ~70) |
| 402 with a payment offer | 11 whose reason text shows an offer (10 error, 1 auth_required), on 9 hosts | 9 (one per host; 2 more siblings on fiatdock.com) | all 9 → payment_required (8 were error, 1 auth_required) | **10** (incl. the 2 siblings), a few more if truncated reason texts hid offers |
| MCP-Protocol-Version on initialize | 11 rejecting a request for a missing header | all 11 | 1 (now auth_required) | **1** |
| **Total** | | | | **about 25 of 3,933 (0.6%)**, upper bound about 95 |

Regression check: 20 random servers that were `ok` on 01-01 all still answer `ok` with the header sent.

## What the numbers say

- The fallback matters for SSE-listed servers: 14 of 153 (9%) now speak streamable HTTP only. The other direction
  found nothing in 94 tries.
- The header fix barely moves anything. Almost every server that complained about the header needs the **MCP
  2026-07-28 revision** (`Mcp-Method` header, `_meta` protocol version, `Unsupported protocol version ... supported:
  ["2026-07-28"]`). About 25 servers in the 01-01 errors say so. Supporting that revision is a separate change,
  not done here.
- x402 paid endpoints are rare (about 10 in the run). The 402 bucket is mostly hosting platforms that disabled the
  project.
