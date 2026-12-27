# Registry survey and daily totals — 2026-12-28 SGT

Live recount started at 06:48 SGT. The supplied Dec 27 comparison was 108,009 latest names, 78,481 remote, 35,448 package and 6,726 both. The fresh survey finished at 06:52 SGT after 1,086 pages (about 4.5 minutes) from https://registry.modelcontextprotocol.io/v0/servers?version=latest&limit=100 using metadata.nextCursor. It found 108,513 rows and 108,513 unique names (+504). Nonempty remotes and packages arrays gave 78,858 remote (+377) and 35,526 package (+78).

| Latest category | Registry | Current cohort |
| --- | ---: | ---: |
| Remote only | 72,122 | 520 |
| Package only | 28,790 | 0 |
| Both | 6,736 | 69 |
| Neither | 865 | 0 |

The cohort covers 589 of 78,858 remote names (0.747%). 78,269 remote names are outside the cohort. These are listing counts, not distinct URLs or verified reachable endpoints.

**Automatic discovery today? No.** The 02:00 UTC workflow passes the 2026-12-19 sample to rescan.ts. Only successful non-reference rows qualify. There are 589 unique registry IDs and 589 rows in origin/drift-data index/latest.json (2026-12-27.0757). The survey matches exact primary registry names, not aliases or historical URL matches.

This branch adds aggregate directory counts only. The existing scanner, servers.json schema and site inputs remain unchanged. No live MCP endpoint requests were made. Registry-wide active probing and auth profiling of third-party endpoints are outside this change.

## Runtime and verification

The registry job runs after the existing drift job, even if drift failed, unless cancelled. It has a separate 40-minute timeout. Each of the two listings follows one cursor at a time with 100 rows per request, retries and a 20-second request timeout. Only complete results are published to drift-data at registry/YYYY-MM-DD.json (UTC). allEntries counts unfiltered version rows. Other totals count distinct latest names. The API does not guarantee a point-in-time snapshot across pages. Both jobs report elapsed seconds to the Actions summary.

Run locally with Node 24 using `node audit/scripts/registryStats.ts audit/.cache/stats`. Verified npm run typecheck, npm run test:audit (52 tests), and a mock CLI file write. No production workflow was dispatched.

The unfiltered live count returned 406,775 version entries in approximately 17 minutes (06:49–07:06 SGT). With both directory walks concurrent, budget roughly 17 minutes for aggregate collection at measured local speeds. Runner timing may differ. This is not a projection for endpoint probing. Draft PR https://github.com/robortdog/frontierbuilder-mcp/pull/21 passed CI on b1c242d. Leave unmerged.
