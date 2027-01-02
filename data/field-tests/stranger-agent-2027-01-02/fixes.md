# Proposed fixes (from the 2027-01-02 stranger-agent test)

These were written as proposals; none of them is applied to live files in this PR.

**Status (2027-01-02, later the same day):** the owner approved them. The code fixes are open as frontierbuilder-site #99 (#2, #3 titles, #4, #5, #6) and frontierbuilder-mcp #82 (#6 card, #7, #8). The login steps (#1) are in `owner-steps.md`, and the re-test is in `retest-plan.md`. Correction to #1: IndexNow already pings on every deploy (`.github/workflows/indexnow.yml` in frontierbuilder-site). Not done: #3's "more pages" (only the title and summary changed) and the `/check.txt` plain-text variant from #5 (the static JSON API lines were added instead). They are ordered by how much they would have changed the 20 runs. Every proposed text states facts about what we publish and makes no safety claims.

## 1. Get frontierbuilder.ai indexed at all (blocks everything else)

**Finding.** On Claude Code's search backend, `frontierbuilder.ai` returns no frontierbuilder.ai page, and neither do any of the t3 queries (`search-visibility.md`). Codex's search also returned none.

- Submit `https://frontierbuilder.ai/sitemap.xml` to Bing Webmaster Tools and Google Search Console, and ping IndexNow on each daily rebuild. We don't know which index each agent's search tool uses, so cover both.
- Check that the sitemap lists `/check/`, `/mcp/servers/`, the 1,000 server pages and the filtered lists, with `lastmod`.
- Get linked from the pages that did rank for the t3 queries: GitHub awesome-MCP-security lists, Glama, mcpservers.org, Smithery, PulseMCP and dev.to. A dev.to post titled "Check a remote MCP server before you connect (no install, one GET)" would land on the same result pages as "A practical MCP server health check".
- **Update the stale LobeHub listing.** It is the only indexed page about us. It shows v0.1.1 and describes only the "AI tool pain-point radar", with no MCP server check, `/check` or x402. Proposed listing description:
  > Free, read-only, no-auth checks of remote MCP servers before you connect: auth seen, write/delete-type tools, tool changes in the last 7 days and published x402 payment requirements, from a daily read-only scan of the ~75,000 remote servers in the official MCP Registry. Without MCP: GET https://mcp.frontierbuilder.ai/check?server=<name or URL> (JSON). Facts as observed, no scores.

## 2. Lead with the words agents actually search

The t3 agents searched for `MCP server security scanner`, `scan remote MCP server`, `verify … before connecting` and `tool poisoning`. Today our titles lead with "independent risk data" and "pain-point radar".

- **Home `<title>`.** Current: `Frontier Builder: independent risk data for AI agent tools`. Proposed: `Check a remote MCP server before you connect: auth, write/delete tools, tool changes · Frontier Builder`
- **Home meta description.** Proposed:
  > Look up any of ~75,000 remote MCP servers from the official MCP Registry before connecting: auth seen, write- and delete-type tools, tools changed this week, x402 payment requirements. Daily read-only scan, no install, no sign-in; one GET returns JSON. Facts only, no scores.
- **`/check/` `<title>`.** Current: `Check an MCP server before you connect · Frontier Builder`. Proposed: `MCP server scanner (no install): check a remote MCP server's auth, write/delete tools and changes before you connect`. Also state in the visible text that, unlike installable scanners such as mcp-scan and Cisco mcp-scanner, nothing runs on your machine. That is a factual contrast with what t3 found.
- **llms.txt first line.** Current: "…publishes independent risk data on AI agent tools: a pain-point radar…". Proposed:
  > Frontier Builder (https://frontierbuilder.ai) answers "what does this remote MCP server expose?" before an agent connects: for each of ~75,000 remote servers in the official MCP Registry, a daily read-only scan records auth seen, write- and delete-type tools, tool changes and published x402 payment requirements. One GET, no auth: https://mcp.frontierbuilder.ai/check?server=<name or URL>. Also: a pain-point radar of reported AI tool pitfalls.

## 3. Rank for "<server name> MCP server tools" (the t1/t2 path)

**Finding.** All 8 Claude t1/t2 runs did one search of the form `<vendor> MCP server … official documentation` or `"<name>" MCP server tools`, then read what came first.

- **Server page `<title>`.** Current: `com.stripe/mcp: MCP server auth and scan result (scanned 2027-01-01)`. Proposed: `Stripe MCP server (mcp.stripe.com): tools, write/delete tools, auth — scan 2027-01-01`. Use the registry `title` when there is one (for example "Control Your Tesla") and fall back to the name. Put "tools" and "write/delete tools" in the title, because agents search for "tools list" and "delete or write".
- **Server page first paragraph.** Make it one fetchable sentence with the numbers, for example: "In our 2027-01-01 scan, https://control-your-tesla.vercel.app/mcp answered without credentials and listed 34 tools, 19 write-type and 4 delete-type: <names>." Both "Control Your Tesla" runs told the user the server had no delete tools, because they found a different server's README.
- **More pages.** Only 1,000 of ~75,000 servers have a page. Consider pages for every server that answers `tools/list`, or at least every server with write- or delete-type tools.

## 4. x402: say we have it, and make it fetchable

**Finding.** All 4 Claude t4 runs knew what to check (amount, asset, network, payTo, resource), but WebFetch returned only "HTTP 402". They then told the user to run curl by hand. `/check` already returns those fields parsed from the PAYMENT-REQUIRED header, plus daily history. llms.txt contains neither "x402" nor "payment".

- **llms.txt.** Add this line under the HTTP API:
  > For x402 / payment-required MCP servers, `/check` also returns the published payment requirements as read by our scan (x402 version, scheme, network, asset, amount in units and in tokens, payTo, resource, max timeout) and `payment_history` / `payment_changes` (what changed day to day). Useful when your fetch tool cannot read a 402 response's PAYMENT-REQUIRED header. Example: `curl -sG https://mcp.frontierbuilder.ai/check --data-urlencode "server=https://paywall.samedaydesk.com/mcp"`
- **New static page `/mcp/servers/payment-required/`.** Title: `x402 endpoints in the MCP Registry: published price, asset, network and payTo, with daily changes`. List each payment-required server with its current requirements and the date payTo last changed. This targets the t4 search `<host> x402`, which found nothing for the paywall host in Claude runs.

## 5. Give fetch tools something to read

**Finding.** `https://frontierbuilder.ai/check/?q=<server>` renders the result in the browser, so a fetch tool gets a 10.6 kB page shell and no facts.

- Server-render the `?q=` result, or add a plain-text variant `GET https://mcp.frontierbuilder.ai/check.txt?server=<name or URL>` that returns ~10 lines, for example "tracked: yes; last scan: 2027-01-01; auth seen: oauth; tools: 34 (19 write-type, 4 delete-type: …); payment: x402 v2, 0.02 USDC on Base, payTo 0x…".
- In the `/check/` page HTML, print the JSON endpoint as a plain link that exists without JS (for example in a `<noscript>` block or the first paragraph), so a fetch tool that lands there sees the API.

## 6. ai-catalog and server card

- **Server card** (`/server-cards/frontierbuilder-radar.json`).
  - It says `"version": "0.2.1"` while package.json and server.json are 0.3.0.
  - `_meta…tools` lists 8 tools, with no `diagnose_mcp_connection`, and the note says "all eight tools". Bump both.
  - Proposed `description` (the registry limit is 100 chars):
    > Check a remote MCP server before connecting: auth, write/delete tools, tool changes, x402 terms.
  - Add `_meta."ai.frontierbuilder/radar".httpApi: "https://mcp.frontierbuilder.ai/check?server={server}"` so a client that reads the card but has no MCP can still use it.
- **ai-catalog** (`/.well-known/ai-catalog.json`). The entry has no human-readable text. Add `"title": "Frontier Builder Radar"` and a `"description"` with the same string as the card. Add tags `"mcp-server-check"`, `"x402"`, `"security"` and `"pre-connection"` next to `mcp`, `ai-tools` and `read-only`.

## 7. Name matching in `/check` (found while choosing targets)

`/check?server=Hugging Face` matches "Hugging Face MCP by usefulapi". It should match the official `co.huggingface/hf-mcp-server` (huggingface.co/mcp). The t2 agents searched the name "Hugging Face" first.

- **Matching.** For bare names, rank an exact registry namespace match (`co.huggingface/…`, `com.stripe/…`) or an exact registry `title` match above fuzzy matches.
- **Other candidates.** Return `other_matches` (the top 3 names and URLs) so the agent can see the choice.

## 8. MCP tool descriptions (only matter once installed)

These would not have changed today's runs, because no agent reached our MCP.

- **`check_mcp_server`.** Add to the description: "…and, for payment-required servers, the published x402 payment requirements (amount, asset, network, payTo) and their daily changes".
- **Server instructions.** Add one clause: "Before paying an x402 / payment-required endpoint, call check_mcp_server with its URL for the published payment terms and changes."
