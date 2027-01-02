# Owner steps (need your login; not done by the agent)

These follow fixes #1 and #2 in `fixes.md`. The code fixes are in frontierbuilder-site #99 and frontierbuilder-mcp #82. IndexNow already pings Bing / Yandex / Seznam after each deploy (`.github/workflows/indexnow.yml`), so it is not on this list.

1. **Bing Webmaster Tools** (https://www.bing.com/webmasters):
   - Sign in and add `https://frontierbuilder.ai`. The fastest way to verify is "Import from Google Search Console", or use a DNS TXT record in Cloudflare.
   - Under Sitemaps, submit `https://frontierbuilder.ai/sitemap.xml`.
   - Under URL Inspection, request indexing for `/`, `/check/`, `/check/x402/`, `/mcp/servers/` and `/llms.txt`.
   - Under Site Explorer, check whether any page is indexed at all. On 2027-01-02 a search for `frontierbuilder.ai` returned no page from the site.
2. **Google Search Console** (https://search.google.com/search-console):
   - Add a Domain property for `frontierbuilder.ai`, verified by DNS TXT in Cloudflare.
   - Under Sitemaps, submit `https://frontierbuilder.ai/sitemap.xml`.
   - Use URL Inspection → Request indexing for the same 5 URLs.
   - Under Pages, note the "Crawled / Discovered – currently not indexed" counts before and after.
3. **LobeHub listing** (https://lobehub.com/mcp/robortdog-frontierbuilder-mcp). This is the only indexed page about us. It shows v0.1.1 and describes only the "pain-point radar".
   - Sign in as the repo owner and trigger a re-sync or edit the listing.
   - Description, from fixes.md #1:
     > Free, read-only, no-auth checks of remote MCP servers before you connect: auth seen, write/delete-type tools, tool changes in the last 7 days and published x402 payment requirements, from a daily read-only scan of the ~75,000 remote servers in the official MCP Registry. Without MCP: GET https://mcp.frontierbuilder.ai/check?server=<name or URL> (JSON). Facts as observed, no scores.
4. **Republish to the official MCP Registry** after #82 merges and deploys (`mcp-publisher login github`, then `mcp-publisher publish`), so the registry description becomes the new one: "Check a remote MCP server before connecting: auth, write/delete tools, tool changes, x402 terms."
5. **Optional, needs your accounts:** a dev.to post, and PRs to the awesome-MCP-security lists that rank for "MCP server security scanner" (fixes.md #1). These are outward-facing, so they are left for you to write or approve.
