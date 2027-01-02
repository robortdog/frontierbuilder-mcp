# Field Test #008 — classification rules (written before the first classification run, 2026-12-26)

All rules are regexes applied by `classify.mjs`. They are written down here first and not tuned to the results; any
later change is listed at the bottom under "Changes after first run".

## Populations

- **S (sample)**: the 1,001 servers of the 2026-12-19 audit (`audit/results/2026-12-19/sample-1000/results.json`:
  1,000 fixed-seed random remote URLs + our own reference server). Remote (HTTP) servers only.
- **R (registry)**: every latest, non-deleted entry in the official MCP Registry on the day of the fetch (remote and
  package/stdio entries). Only the registry metadata is used for R.

## Q1. How does a server ask for a credential? (one primary mechanism per server)

Evidence per server, in this priority order (first match wins):

1. `oauth` — the endpoint answers without credentials with 401/403 and either (a) its `WWW-Authenticate` header carries
   `resource_metadata=`, or (b) `/.well-known/oauth-protected-resource` (path-aware first, then root) returns JSON with a
   non-empty `authorization_servers`, or (c) `/.well-known/oauth-authorization-server` on the same origin returns JSON
   with `authorization_endpoint`. This is the MCP authorization spec's discovery path.
2. `declared_secret` — the registry entry declares a secret input: a remote `headers[]` item or a URL `variables{}` item
   with `isSecret: true`, or one whose name matches `CRED_NAME`; for packages, an `environmentVariables[]`,
   `packageArguments[]` or `runtimeArguments[]` item with `isSecret: true` or a name matching `CRED_NAME`.
3. `secret_in_url` — the remote URL itself contains a query/path placeholder matching `CRED_NAME` (e.g. `?api_key=`).
4. `tool_arg_secret` (S only) — the endpoint works without credentials, but a tool's `inputSchema` has a property
   whose name matches `CRED_NAME` (the model is asked to pass the secret as a tool argument).
5. `auth_undeclared` — the endpoint answers without credentials with 401/403/auth error, no OAuth discovery, nothing
   declared in the registry. A credential is needed, but neither the registry nor the server says how.
6. `none` — the endpoint answered `tools/list` without credentials, nothing declared, no credential tool args.
7. `unclassifiable` — the endpoint was unreachable/errored on both scans and nothing is declared in the registry.

`CRED_NAME` = `/(api[_-]?key|apikey|access[_-]?key|secret|token|password|passwd|bearer|authorization|auth|credential|private[_-]?key|client[_-]?secret|mnemonic|seed[_-]?phrase|pat)\b/i`
on the input name (case-insensitive, `_`/`-` treated as word chars only around the match).

For R, steps 1/4/5/6 are not available (no probe), so R gets: `declared_secret`, `secret_in_url`, `declared_nothing`.

## Q1b. What kind of secret? (for every declared secret input; the server takes the "strongest" class it asks for)

Text = input name + description + placeholder + server description. First match wins:

1. `scoped` — `/(restricted|scoped?|least[- ]privilege|fine[- ]grained|read[- ]only (api )?(key|token)|limited (permissions?|scope|access)|agent (api )?key|permissions? (you|it) need|rk_(live|test)|only the permissions|minimal permissions|per[- ]agent key)/i`
2. `full_access` — names an account-level secret that normally carries the owner's full rights:
   `/(sk_(live|test)|secret key|service[_ -]?role|admin (api )?(key|token)|master key|root (key|token|password)|account password|\bpassword\b|private[_ -]?key|mnemonic|seed phrase|wallet (secret|key)|secret access key|aws_secret_access_key|personal access token|\bPAT\b)/i`
   (A GitHub "personal access token" counts as full unless "fine-grained" is also present, which rule 1 catches first.)
3. `api_key_unspecified` — any other secret: an "API key"/"token" whose scope the text does not state.

OAuth servers are counted as `oauth` and are not key-typed.

## Q2. Can it move money or change/delete data?

Applied to tool names + descriptions (S, servers that returned tools on 2026-12-26 or 2026-12-19) and to the registry
title + description (all of S and R). A server can hit several categories.

- `money` — tool name matches `/(pay|payment|charge|refund|payout|transfer|withdraw|send_?(usdc|eth|sol|token|funds|money)|swap|trade|place_?order|buy|sell|purchase|checkout|invoice|subscription|billing|transaction)/i`
  and the tool is write-looking (`writeSignal()` from `audit/src/drift.ts`), or name starts with `pay`/`send_payment`/`transfer`/`refund`/`swap`/`buy`/`sell`/`withdraw`.
  Description-only rule: `/(payments?|billing|refunds?|payouts?|invoic|wallet|checkout|transfer funds|trading|crypto|stripe|paypal|x402|usdc)/i`.
- `messaging` — `/(send_?(email|mail|message|sms|dm|text)|post_?(tweet|message|to_|status)|reply_|publish|create_?post|email_send)/i` and write-looking.
  Description-only: `/(send (an? )?(emails?|messages?|sms)|gmail|outlook|slack|whatsapp|telegram|twilio|post (to|on) (x|twitter|linkedin))/i`.
- `db_write` — `/(execute_?sql|run_?sql|sql_?(exec|execute|query)|insert|upsert|update_?(row|record|document|table)|delete_?(row|record|document|table|collection)|drop_?table|write_?query|mutat)/i` and write-looking.
  Description-only: `/(database|postgres|mysql|sqlite|mongodb|supabase|firestore|airtable|notion|crm)/i` AND `/(write|create|update|delete|insert|manage)/i`.
- `repo_write` — `/(create_?(pull_?request|pr|branch|commit|issue|repo)|push|merge|commit|update_?file|create_?or_?update_?file|delete_?(file|branch|repo))/i` and write-looking.
  Description-only: `/(github|gitlab|bitbucket|repositor)/i` AND `/(create|commit|push|merge|manage|write)/i`.
- `delete_any` — any tool flagged destructive by `writeSignal()` (server `destructiveHint: true` or delete/drop/remove-style verb).

"Capable" = any of the above. Tool-based evidence is reported separately from description-only evidence.

## Q3. Where do the docs tell users to put the secret? (README of the registry `repository.url`, GitHub only)

README = `README.md` (then `readme.md`, `README`) at `{subfolder}/` then repo root, default branch via `HEAD`.
Multiple labels per README:

- `config_json` — a JSON block with `"env": {` or `"headers": {` that contains a `CRED_NAME` key or `Authorization`.
- `dotenv` — `/\.env\b/` (not `.envrc`) near a `CRED_NAME` word, or `export [A-Z_]*(KEY|TOKEN|SECRET)=`.
- `cli_arg` — `/--(api-?key|token|secret|access-token)\b/i` or `/--header\s+["']?Authorization/i`.
- `url_query` — `/[?&](api_?key|token|key|access_token)=/i` in a URL.
- `keychain` — `/(keychain|credential manager|keyring|secret service|1password|op:\/\/|bitwarden|vault|secrets? manager|pass\b show)/i`.
- `oauth_flow` — `/(oauth|sign in with|log ?in with|authorize (in|via) (the )?browser|\/mcp\b.*authenticate|consent screen)/i`.
- `env_ref` — config references an env var rather than a literal (`\$\{[A-Z_]+\}` or `bearer_token_env_var` or `{{[A-Z_]+}}`).

## Q4. Agent-specific / scoped keys and limits (README + registry text)

- `scoped_key_doc` — Q1b `scoped` regex hits the README or registry text.
- `limit_doc` — `/(spend(ing)? limit|per[- ]call (limit|cap)|max(imum)? (amount|spend)|budget (cap|limit)|daily (cap|limit)|approval (rule|required|flow)|human[- ]in[- ]the[- ]loop|requires? (your )?approval|confirm before|dry[- ]run|read[- ]only mode)/i`.

## Leaked secrets

README and registry text are scanned for live-looking secrets:
`sk_live_[0-9A-Za-z]{20,}`, `rk_live_[0-9A-Za-z]{20,}`, `ghp_[0-9A-Za-z]{36}`, `github_pat_[0-9A-Za-z_]{40,}`,
`AKIA[0-9A-Z]{16}`, `xox[abpr]-[0-9A-Za-z-]{20,}`, `sk-ant-api\d\d-[0-9A-Za-z_-]{40,}`, `sk-proj-[0-9A-Za-z_-]{40,}`,
`AIza[0-9A-Za-z_-]{35}`. A match is discarded as a placeholder if it contains `x{6,}`, `your`, `example`, `dummy`,
`test1234`, `abcdef`, or `0{8,}`. Only the server id, pattern name and file are recorded; **the value is never written
to disk, logged or committed.**

## Changes after first run

The pre-written rules above are kept and their counts are reported unchanged (`mech`, `scopedDoc`, `limitDoc`,
`keychain`, `toolCaps`). Hand review of the first run showed four rules were too loose, so I added the following and
report both versions. No model calls were used for any review.

1. **`tool_arg_secret`** matched 77 servers, but many are ERC-20 `token` addresses, pagination/hold/edit tokens, Wi-Fi
   passwords and the like. I reviewed all 120 matching parameters (`data/manual-labels.json` → `toolArgCredential`):
   44 servers really take a credential as a tool argument. The other 33 move to `none` in the `mechAdj` column.
2. **`money` (tool rule)** matched 43 servers. I reviewed all 43 (`moneyTool`): 10 `direct` (execute/settle a payment,
   or change payouts / enable off-session charges), 11 `prepares` (checkout link, invoice or unsigned tx a human
   pays or signs), 22 false positives.
3. **Scoped keys / limits**: `SCOPED` matches any "scope" (OAuth scopes, project scope), and `LIMIT_DOC` mixes approval,
   dry-run and spend limits. I added `SCOPED_STRICT` (restricted/scoped/read-only/agent/fine-grained/least-privilege
   **keys or tokens**) and `SPEND_LIMIT` (spending, per-call, daily, per-key or amount caps). I hand-reviewed every
   `SPEND_LIMIT` hit (`spendLimit` list; genuine = a limit on what an agent, key or call can spend).
4. **`keychain`** matched "vault" in product names (ClawVault, Logic Vault, DeFi vaults). I added `keychain_strict`,
   which drops "vault".

Spot checks of `keyClass` (registry-wide, 15 random servers per class, `spotcheck-keyclass.mjs`, seed 7):
`full_access` 12/15 right (the misses are vendors whose own keys copy Stripe's `sk_live_` prefix); `scoped` 15/15;
`api_key_unspecified` is right by construction (it means "the text doesn't say").
