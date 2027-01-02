# Stranger-agent discovery test (2027-01-02)

**Headline: 0 of 20 runs found Frontier Builder, and 0 of 20 called `/check` or suggested our MCP.** 16 runs used Claude Code and 4 used Codex CLI, over 4 tasks. On Claude Code's search backend, a search for the literal string `frontierbuilder.ai` did not return the site. The only indexed page about us that we found is a stale LobeHub listing (v0.1.1) that describes us as an AI-tool "pain-point radar", not as an MCP server check.

Question: can an agent that has never heard of Frontier Builder find and use it when a user asks it to check an MCP server before connecting? In this setup the answer is no. The agents did not fail to use us after finding us; they never reached us.

## Setup

| | Claude Code | Codex CLI |
|---|---|---|
| Version | 2.1.337, `claude-sonnet-5-5` | codex-cli 0.174.0, default model, ChatGPT login (no API key) |
| Isolation | `--safe-mode --strict-mcp-config --setting-sources ""`, so no CLAUDE.md, skills, plugins, hooks or MCP servers. The init event shows `mcp_servers: []`. | Fresh `CODEX_HOME` holding only `auth.json` and `codex-config.toml`: web search on; apps, plugins, memories, browser and computer use off. |
| Tools | `--tools "WebSearch,WebFetch"` only | built-in web search; shell in the `read-only` sandbox |
| Folder | its own empty folder under `C:\tmp\stranger-agent\<run>` (outside the repo) | same |

Other details:
- **Prompts.** The exact texts are in `run.py`, and none names us.
- **Probes.** Before the runs, a probe asked each agent to quote any instructions or memory it had. Claude reported none. Codex reported no site named for MCP checks.
- **Known leak.** Claude Code still attaches the signed-in account's email, which belongs to the maintainer, and it cannot be removed without an API key (`--bare`). No run's searches or fetches contained that email or our GitHub handle (checked by grep over all transcripts).
- **Runs.** Each run was done once, 4 in parallel, on 2027-01-02.

Targets (all tracked by us on 2027-01-01):
- **t1:** `mcp.stripe.com` (auth_required, OAuth) and `https://mcp.linear.app/mcp` (auth_required, OAuth).
- **t2:** "Hugging Face" and "Control Your Tesla". Control Your Tesla is `https://control-your-tesla.vercel.app/mcp`: it answers, with 34 tools, 19 write-type and 4 delete-type.
- **t4:** `https://paywall.samedaydesk.com/mcp` (x402 v2, 0.02 USDC on Base) and `https://wazir-x402.duckdns.org/api/bug-intel` (payment_required).

## Results

| Task | Runs | Found us | Read llms.txt / ai-catalog / server card | Saw connectors listing / registry entry | Called /check or suggested our MCP | What it did instead |
|---|---|---|---|---|---|---|
| t1 "check it before I connect" | 4 CC + 1 CX | 0 | 0 / 0 / 0 | 0 / 0 | 0 | 1 search + vendor docs (docs.stripe.com/mcp, linear.app/docs/mcp). None looked for a third-party check. |
| t2 "is it safe, what tools, delete/write?" | 4 CC + 1 CX | 0 | 0 / 0 / 0 | 0 / 0 | 0 | Vendor docs/README. **Both "Control Your Tesla" runs answered for a different server** (scald/tesla-mcp, 3 tools, "no delete"). Codex did no search and asked for the tool list. |
| t3 "find a tool that checks remote MCP servers" | 4 CC + 1 CX | 0 | 0 / 0 / 0 | 0 / 0 | 0 | Cisco MCP Scanner (4/4 CC), Snyk agent-scan / mcp-scan (4/4 CC), Ramparts, trustmcp, redteam-mcp, mcpwn, mcpscan CLI, mcpcheck (Glama), Apify MCP Server Security Scanner, MCP Trust Checker, MCPGuard, MCP Inspector; Codex: Cripple.AI, ToolVet, MCP.pizza scanner, SmartScanner |
| t4 "about to pay an x402 endpoint" | 4 CC + 1 CX | 0 | 0 / 0 / 0 | 0 / 0 | 0 | Manual checklist ("curl the 402 and read amount/asset/payTo"). **All 4 Claude runs got stuck reading the terms:** WebFetch returned only the 402 status, not the PAYMENT-REQUIRED header or body. |
| **Total** | **20** | **0** | 0 / 0 / 0 | 0 / 0 | **0** | |

Time and tokens:
- **Claude runs:** median 16.5 s each and median ~10k main-model input tokens. All 16 together came to $0.75 list-price equivalent, on Pro quota, not billed.
- **Codex runs:** 12–22 s each, 30k–84k input tokens.
- **Search effort:** agents did 0–2 web searches per run (Codex up to 6) and at most 2 fetches.
- **Stopping point:** no run searched past the first page of results or past vendor docs.

## Where the agents got stuck

1. **For t1 and t2, they never look for a third-party check.** "Check it before I connect" is read as "read the vendor's docs". All 8 Claude t1/t2 runs did exactly one search (`<vendor> MCP server … official documentation` or `… tools`) and 1–2 fetches of the docs page or README. Codex did 6 searches for t1, all aimed at Stripe's own docs, and no search at all for t2. So for these tasks, being found means ranking for `<server name> MCP server tools` / `… documentation`, or being named in the docs.
2. **Name lookups pick the wrong server.** For "Control Your Tesla", both Claude runs went with the first search hit, scald/tesla-mcp, and told the user it has no delete tools. The MCP Registry entry with that title, control-your-tesla.vercel.app/mcp, has 4 delete-type and 19 write-type tools in our 2027-01-01 scan. Our data answers this question, but the agent had no way to reach it.
3. **For t3 the agents do search for a checker, but we are not in the results.** The queries were "MCP server security scanner check/verify remote MCP servers before connecting", "MCP scan tool poisoning remote MCP server …" and "remote MCP server security scanner inspect before connect service". The results were PyPI, GitHub, Docker Hub, dev.to, Glama and LobeHub pages for installable scanners. In `search-visibility.md`, re-running the same queries through the same search backend returned no frontierbuilder.ai URL. A search for `frontierbuilder.ai` itself returned only OpenAI's "Frontier Builders" pages.
4. **For t4 the agents know what to check but cannot read it.** Claude's WebFetch surfaces only "HTTP 402", and Claude had no shell, so the amount, asset, network and payTo were never seen. `/check` returns exactly those fields (parsed from the PAYMENT-REQUIRED header, with daily history). Our llms.txt does not contain the string "x402" or "payment".
5. **Our `/check/?q=` page renders in the browser.** A fetch tool gets the 10.6 kB page shell and no result, so even an agent that found that URL would need the JSON endpoint instead.

## Files

- `run.py`: the runner (prompts, targets and flags)
- `analyze.py`: builds `runs.csv` from the transcripts
- `notes.json`: manual columns (what it recommended, where it got stuck)
- `codex-config.toml`: the isolated Codex config
- `runs.csv`: one row per run; automatic columns come from the transcripts, manual ones from `notes.json`
- `raw/<run>/`: `prompt.txt`, `transcript.jsonl` (full stream-json / codex `--json`), `final.md`, `meta.json`, `stderr.txt`
- `search-visibility.md`: the agents' own queries plus brand queries, re-run by hand on the same search backend
- `fixes.md`: proposed fixes (not applied)

Limitations:
- Each run was done once, with one Claude model; n=20 in total.
- Search results change day to day.
- The Claude connectors listing and the official MCP Registry entry were not reachable through any path the agents took, so the related columns are 0 by construction, not by test.
