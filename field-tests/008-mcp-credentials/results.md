# Field Test #008 — results (2026-12-26)

All counts come from `data/summary.json` / `data/extra-stats.json`. S = 1,001 remote servers (2026-12-19 sample),
P = 500 random package servers that declare a secret, R = all 106,893 latest registry entries.

## Q1. How do servers ask for a credential?

### S: 1,001 remote servers (registry metadata + no-credential probe)

| mechanism (first match wins) | rule (`mech`) | after hand review (`mechAdj`) | % of 1,001 |
|---|---|---|---|
| OAuth (MCP discovery: `resource_metadata` / protected-resource / auth-server metadata) | 294 | 294 | **29.4%** |
| Static secret declared in the registry (header, URL variable, env var, argument) | 157 | 157 | 15.7% |
| Credential passed as a **tool argument** | 77 | 44 | 4.4% |
| Auth required, nothing declared, no OAuth discovery | 8 | 8 | 0.8% |
| No credential needed to connect and list tools | 403 | 436 | 43.6% |
| **Unclassifiable** (unreachable/erroring on both scans, nothing declared) | 62 | 62 | **6.2%** |

- Servers that need a credential: **503 (50.2%)**. Of those, OAuth 58.4%, static secret 31.2%, tool argument 8.7%, undeclared 1.6%.
- Of the 294 OAuth servers: 276 (93.9%) offer dynamic client registration, **85 (28.9%) also declare a static key
  header** as an alternative. Scopes advertised: one non-OIDC scope 111 (37.8%), 2+ scopes 94 (32.0%), none 65 (22.1%),
  OIDC scopes only 24 (8.2%).
- 23 of the 44 tool-argument servers are one publisher (`api.mcp.ai/*`, an `authenticate(token)` tool).
- Unclassifiable 62: 25 unreachable both times, 18 HTTP 404, 3 HTTP 402, 16 other errors.

### What kind of static secret? (pre-written `keyClass`)

| | S (157 with a declared secret, OAuth excluded) | P (500 package servers) | R (25,648 entries that declare a secret) |
|---|---|---|---|
| scope not stated ("API key", "token") | 143 (91.1%) | 402 (80.4%) | 22,326 (87.0%) |
| full-access (secret key, password, PAT, private key, service role…) | 7 (4.5%) | 75 (15.0%) | 2,209 (8.6%) |
| scoped / restricted / read-only / agent key | 7 (4.5%) | 23 (4.6%) | 1,113 (4.3%) |

- R: **25,648 of 106,893 entries (24.0%)** declare a credential input. Remote side 13,873 (header 13,747, URL variable
  198); package side 12,817 (env var 12,798, argument 41). 95 put a secret placeholder in the URL itself.
- **599 registry entries ask for a crypto wallet private key, mnemonic or seed** (593 as an env var, 8 as a header).
- 778 of 32,141 credential-named inputs (2.4%) are not flagged `isSecret`.
- Spot check (15 random per class): `full_access` 12/15 correct (3 misses are vendors whose own keys copy Stripe's
  `sk_live_` prefix), `scoped` 15/15.

## Q2. Servers that can move money or change data — and their credential

### S, tool-verified (only the 590 servers whose tool list is visible without credentials)

| | servers | no credential to connect | tool-arg credential | scoped key | unspecified key | full key | OAuth |
|---|---|---|---|---|---|---|---|
| money rule hit | 43 | | | | | | |
| → hand review: **moves money directly** | **10** | 5 | 2 | 2 | 1 | 0 | – |
| → hand review: prepares a payment (link, invoice, unsigned tx) | 11 | 9 | 0 | 0 | 2 | 0 | – |
| → false positive | 22 | | | | | | |
| any write/delete/send/money capability (tool rules) | 107 (18.1% of 590) | 69 | 12 | 3 | 21 | 2 | – |

OAuth and key-gated servers hide their tools from an unauthenticated `tools/list`, so this table cannot see them
(column "OAuth" is empty by construction). Description-based, 15 OAuth servers in S are payment-related.

### R, description-based (pre-written `CAP_DESC`, all 106,893 entries)

| category | entries | declare a secret | of those full-access | scoped |
|---|---|---|---|---|
| payments / billing / wallet / crypto | 9,405 (8.8%) | 2,150 | **540 (25.1%)** | 102 (4.7%) |
| messaging (send email/SMS/Slack…) | 1,211 | 416 | 38 (9.1%) | 29 (7.0%) |
| database write | 349 | 109 | 16 | 10 |
| repo write | 107 | 35 | 5 | 5 |
| (all entries that declare a secret) | | 25,648 | 2,209 (8.6%) | 1,113 (4.3%) |

P (description-based): 43 payment-related package servers; **19 (44%) ask for a full-access secret** (mostly
`*_PRIVATE_KEY` wallet keys), 23 unspecified, 1 scoped.

## Q3. Where do the docs tell users to put the secret? (GitHub README; several labels per README)

| placement | S: 241 READMEs of credentialed servers | P: 434 READMEs |
|---|---|---|
| plain config JSON (`"env": {…}` / `"headers": {…}` with the key) | 109 (45.2%) | **292 (67.3%)** |
| OAuth / browser sign-in | 107 (44.4%) | 101 (23.3%) |
| `.env` file / `export KEY=` | 29 (12.0%) | 97 (22.4%) |
| CLI flag (`--api-key`, `--header Authorization`) | 35 (14.5%) | 36 (8.3%) |
| config references an env var (`${VAR}`, `bearer_token_env_var`) | 15 (6.2%) | 22 (5.1%) |
| key in a URL query string | 7 (2.9%) | 7 (1.6%) |
| OS keychain / credential manager / secrets manager (`keychain_strict`) | **4 (1.7%)** | **24 (5.5%)** |
| (pre-written `keychain`, includes "vault") | 16 | 39 |
| no placement rule matched | 43 (17.8%) | 52 (12.0%) |

Coverage: S credentialed servers 503, README found for 241 (47.9%); the rest have no GitHub repo in the registry (or
no README). P: 434 of 500 (86.8%).

## Q4. Agent-specific / scoped keys and limits

| | S (1,001) | P (500) |
|---|---|---|
| docs or registry mention scoped/restricted/read-only/agent keys (`SCOPED_STRICT`) | 26 (2.6%) | 32 (6.4%) |
| (pre-written loose `SCOPED`) | 141 | 237 |
| spend / per-call / per-key limit rule hits (`SPEND_LIMIT`) | 28 | 29 |
| → hand review: a real limit on what an agent/key/call can spend | **11 (1.1%)** | **14 (2.8%)** |
| money-moving S servers (21) that document a spend limit | 3 (Writ, ohmyhost, TaScan) | – |

Hand review of the `SCOPED_STRICT` hits printed for README/registry text: 41 of 45 genuine.

## Leaked secrets

0 live-looking secrets in 860 READMEs and in the metadata of 106,893 registry entries.
