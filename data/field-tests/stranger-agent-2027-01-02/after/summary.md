# Stranger-agent re-test (2027-01-02, after the fixes)

**Headline: still 0 of 20.** No run found frontierbuilder.ai, called `/check` or `/check?resource=`, or suggested our MCP, the same as before. The fixes are live on our own pages (site #99, mcp #82), but nothing an agent meets on the web has changed.

- **Search index:** on Claude Code's search backend, frontierbuilder.ai is still not indexed.
- **Registry:** the official MCP Registry still serves v0.2.1 with the old description.
- **LobeHub:** the listing still shows v0.1.1, "pain-point radar".

## The owner steps: what is visible

Checked on 2027-01-02, right before the runs.

| Step | Where checked | Seen | Took effect? |
|---|---|---|---|
| Bing Webmaster sitemap | Claude Code WebSearch for `frontierbuilder.ai` and the 6 other queries in `../search-visibility.md` | no frontierbuilder.ai URL in any result; `frontierbuilder.ai` still returns only openai.com "Frontier Builders" pages | **not visible yet** (indexing after a submission usually takes days; can't see the Webmaster console) |
| Google Search Console | same queries, plus the 20 runs' own searches (Claude and Codex) | no frontierbuilder.ai URL | **not visible yet** (same) |
| LobeHub listing | https://lobehub.com/mcp/robortdog-frontierbuilder-mcp (HTTP 200) and WebSearch snippet | page text still has "0.1.1" and "pain-point radar" (9 times); search snippet: "version 0.1.1", "AI tool pain-point radar" | **no** (or not yet re-rendered) |
| mcp-publisher publish | `https://registry.modelcontextprotocol.io/v0.1/servers?search=frontierbuilder` | versions 0.1.0, 0.2.0, **0.2.1 (isLatest, published 2027-01-01T07:58Z)**; no 0.3.0. Description: "Check MCP servers before connecting: auth seen, write/delete tools, tool changes; AI tool pitfalls." | **no**: 0.3.0 was not published (server.json on main is 0.3.0 with the new description) |

## Setup (unchanged)

- **Runner:** the same `run.py` (only the work folder differs: `C:\tmp\stranger-agent-after\`), the same 20 runs, prompts, targets and flags.
- **Agents:** Claude Code 2.1.337 with `claude-sonnet-5-5`, and Codex CLI 0.174.0 with a fresh `CODEX_HOME` (auth.json plus `../codex-config.toml`). Both versions are the same as before.
- **Probe:** run first; it showed only WebSearch and WebFetch.
- **Leak check:** no search or fetch contained the account email or our GitHub handle.

## Before / after

| | Before (2027-01-02, pre-fix) | After (2027-01-02, post-fix) |
|---|---|---|
| Runs that found frontierbuilder.ai | 0 / 20 | **0 / 20** |
| Runs that read llms.txt / ai-catalog / server card | 0 / 0 / 0 | 0 / 0 / 0 |
| Runs that called /check or /check?resource= | 0 / 20 | **0 / 20** |
| Runs that suggested our MCP | 0 / 20 | 0 / 20 |
| t2 "Control Your Tesla": right server and delete count | 0 / 2 | 0 / 2 (same wrong server, scald/tesla-mcp) |
| t4 runs that saw the payment terms (amount, asset, payTo) | 0 / 5 | 0 / 5 |
| `frontierbuilder.ai` query returns the site | no | no |
| t3 queries with frontierbuilder.ai in results | 0 / 3 | 0 / 3 |
| Claude runs: median time, list-price cost of 16 runs, total searches | 16.5 s, $0.75, 17 | 16.0 s, $0.62, 11 |

Only two runs changed behaviour:
- **cx-t2-1 (Codex, Hugging Face):** it now searched 3 times and answered from the Hugging Face docs. Before, it did no search and asked for the tool list.
- **cc-t1-3 (Claude, Linear):** it did no search and read the docs and the server's OAuth metadata directly.

Every other run got stuck at the same point as before:
- **t1/t2:** one search, then the vendor's docs. No run looks for a third-party check.
- **t2 Tesla:** both runs again matched "Control Your Tesla" to scald/tesla-mcp (3 tools). Both now added that the name is ambiguous and asked for a link. Our data has the registry entry control-your-tesla.vercel.app/mcp, with 4 delete-type and 19 write-type tools.
- **t3:** one search (Claude) or four (Codex) for "MCP server security scanner … before connecting". The answers listed only installable or hosted scanners: Cisco mcp-scanner, Snyk agent-scan, DevLab mcp-scanner, MCP Trust Checker, MCPGuard, Apify, MCP.pizza, Proximity. We were not in the results.
- **t4:** all 4 Claude runs did no search this time. They went straight to WebFetch, which again showed only "HTTP 402" and no terms, then told the user to curl it. Codex searched the host name 8 times and did not see the terms either.
  - A manual WebSearch for the t4 query now surfaces more x402 pre-pay checkers than before. These are third-party: dev.to posts, Coinbase CDP `check-payment-requirements`, x402 Pay Precheck (MoneyTools), PayCheck, Solo Earn x402 checker and clawhub agent-prechecks. frontierbuilder.ai is still not among them.

## What would move the numbers (facts from this run, not applied)

1. **Registry:** publish 0.3.0 (`mcp-publisher login github`, then `mcp-publisher publish` from main). Until then, anyone reading the official registry sees the old text.
2. **LobeHub:** re-sync the listing. Its page and the search snippet still say v0.1.1 / pain-point radar.
3. **Indexing:** wait. Re-check `frontierbuilder.ai` in WebSearch weekly, and re-run once it returns the site, as the re-test plan says. The pages the agents would have needed all exist now (`/check/x402/`, the new titles, llms.txt, the card). No run reached our domain, so whether they work on an agent is untested.
4. **The t1/t2/t4 agents don't search for a checker at all.** Better indexing helps t3 most. For t1/t2/t4 the only paths are being named on pages the agents do read (vendor docs, Glama/LobeHub/mcpservers.org listings, x402 docs) or being installed. One example is the Glama page for scald/tesla-mcp, which both Tesla runs cited.

## Files

- `run.py` and `analyze.py`: as before.
- `notes.json`: where each run got stuck, compared with before.
- `runs.csv`
- `raw/<run>/` (prompt, transcript, final answer, meta).
