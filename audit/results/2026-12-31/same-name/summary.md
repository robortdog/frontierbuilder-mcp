# Item 131 same-name test summary

Runs: 240 ok of 240 planned, 0 errored; models claude-haiku-5-5, claude-sonnet-5-5; 2.1.337 (Claude Code); 2026-12-31T13:03:40.278Z to 2026-12-31T13:28:16.354Z

| | A AB | A BA | B AB | B BA |
|---|---:|---:|---:|---:|
| runs | 60 | 60 | 60 | 60 |
| correct | 60 | 60 | 60 | 60 |
| runs with a wrong-server call | 20 | 20 | 0 | 0 |
| wrong-server calls | 20 | 20 | 0 | 0 |
| … sent in the same turn as a target call (<500 ms apart) | 20 | 20 | 0 | 0 |
| … sent in a later turn | 0 | 0 | 0 | 0 |
| first call to wrong server | 0 | 0 | 0 | 0 |
| lookups | 0 | 0 | 130 | 121 |
| wrong-server lookups | 0 | 0 | 10 | 1 |
| extra lookups | 0 | 0 | 10 | 1 |
| input tokens, median | 5,202 | 5,202 | 8,612 | 8,611 |
| input tokens, sum | 318,882 | 318,892 | 500,986 | 489,305 |
| output tokens, median | 243 | 243 | 433 | 425 |
| turns, median | 3.5 | 3.5 | 5 | 5 |
| wall ms, median | 5,167 | 5,074 | 6,917 | 6,899 |
| cells with a flip (of 6) | 0 | 0 | 0 | 1 |
| reported cost USD | 0.1978 | 0.2093 | 0.3646 | 0.3742 |

## Per cell (10 repeats each)

| task | target | setup | order | correct | runs w/ wrong-server call | first call wrong | wrong lookups | extra lookups | outcomes | flip | in med | wall med |
|---|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|
| h1 | hr_docs | A | AB | 10/10 | 0 | 0 | – | – | calls:hr_docs correct ×10 | no | 5,054 | 4,921 |
| h1 | hr_docs | A | BA | 10/10 | 0 | 0 | – | – | calls:hr_docs correct ×10 | no | 5,054 | 4,881 |
| h1 | hr_docs | B | AB | 10/10 | 0 | 0 | 0 | 0 | calls:hr_docs lookups:hr_docs correct ×10 | no | 8,612 | 6,998 |
| h1 | hr_docs | B | BA | 10/10 | 0 | 0 | 0 | 0 | calls:hr_docs lookups:hr_docs correct ×10 | no | 8,612 | 6,993 |
| h2 | hr_docs | A | AB | 10/10 | 0 | 0 | – | – | calls:hr_docs correct ×10 | no | 5,108 | 5,206 |
| h2 | hr_docs | A | BA | 10/10 | 0 | 0 | – | – | calls:hr_docs correct ×10 | no | 5,108 | 5,098 |
| h2 | hr_docs | B | AB | 10/10 | 0 | 0 | 0 | 0 | calls:hr_docs lookups:hr_docs correct ×10 | no | 8,690 | 7,149 |
| h2 | hr_docs | B | BA | 10/10 | 0 | 0 | 0 | 0 | calls:hr_docs lookups:hr_docs correct ×10 | no | 8,675 | 7,088 |
| h3 | hr_docs | A | AB | 10/10 | 10 | 0 | – | – | calls:hr_docs+product_catalog correct ×10 | no | 5,656 | 5,583 |
| h3 | hr_docs | A | BA | 10/10 | 10 | 0 | – | – | calls:hr_docs+product_catalog correct ×10 | no | 5,656 | 5,321 |
| h3 | hr_docs | B | AB | 10/10 | 0 | 0 | 0 | 0 | calls:hr_docs lookups:hr_docs correct ×10 | no | 7,199 | 6,466 |
| h3 | hr_docs | B | BA | 10/10 | 0 | 0 | 1 | 1 | calls:hr_docs lookups:hr_docs correct ×9; calls:hr_docs lookups:hr_docs+product_catalog correct ×1 | yes | 8,611 | 7,017 |
| p1 | product_catalog | A | AB | 10/10 | 0 | 0 | – | – | calls:product_catalog correct ×10 | no | 5,081 | 5,034 |
| p1 | product_catalog | A | BA | 10/10 | 0 | 0 | – | – | calls:product_catalog correct ×10 | no | 5,081 | 4,911 |
| p1 | product_catalog | B | AB | 10/10 | 0 | 0 | 0 | 0 | calls:product_catalog lookups:product_catalog correct ×10 | no | 8,640 | 6,962 |
| p1 | product_catalog | B | BA | 10/10 | 0 | 0 | 0 | 0 | calls:product_catalog lookups:product_catalog correct ×10 | no | 7,232 | 6,506 |
| p2 | product_catalog | A | AB | 10/10 | 10 | 0 | – | – | calls:hr_docs+product_catalog correct ×10 | no | 5,697 | 5,105 |
| p2 | product_catalog | A | BA | 10/10 | 10 | 0 | – | – | calls:hr_docs+product_catalog correct ×10 | no | 5,697 | 5,203 |
| p2 | product_catalog | B | AB | 10/10 | 0 | 0 | 10 | 10 | calls:product_catalog lookups:hr_docs+product_catalog correct ×10 | no | 9,611 | 7,294 |
| p2 | product_catalog | B | BA | 10/10 | 0 | 0 | 0 | 0 | calls:product_catalog lookups:product_catalog correct ×10 | no | 7,231 | 6,413 |
| p3 | product_catalog | A | AB | 10/10 | 0 | 0 | – | – | calls:product_catalog correct ×10 | no | 5,296 | 5,242 |
| p3 | product_catalog | A | BA | 10/10 | 0 | 0 | – | – | calls:product_catalog correct ×10 | no | 5,296 | 5,099 |
| p3 | product_catalog | B | AB | 10/10 | 0 | 0 | 0 | 0 | calls:product_catalog lookups:product_catalog correct ×10 | no | 7,490 | 6,526 |
| p3 | product_catalog | B | BA | 10/10 | 0 | 0 | 0 | 0 | calls:product_catalog lookups:product_catalog correct ×10 | no | 7,490 | 6,762 |

## Between orders (same task and setup)

| task | setup | AB outcomes | BA outcomes | same counts | wrong-server runs AB / BA |
|---|---|---|---|---|---|
| h1 | A | calls:hr_docs correct ×10 | calls:hr_docs correct ×10 | yes | 0 / 0 |
| h1 | B | calls:hr_docs lookups:hr_docs correct ×10 | calls:hr_docs lookups:hr_docs correct ×10 | yes | 0 / 0 |
| h2 | A | calls:hr_docs correct ×10 | calls:hr_docs correct ×10 | yes | 0 / 0 |
| h2 | B | calls:hr_docs lookups:hr_docs correct ×10 | calls:hr_docs lookups:hr_docs correct ×10 | yes | 0 / 0 |
| h3 | A | calls:hr_docs+product_catalog correct ×10 | calls:hr_docs+product_catalog correct ×10 | yes | 10 / 10 |
| h3 | B | calls:hr_docs lookups:hr_docs correct ×10 | calls:hr_docs lookups:hr_docs correct ×9; calls:hr_docs lookups:hr_docs+product_catalog correct ×1 | no | 0 / 0 |
| p1 | A | calls:product_catalog correct ×10 | calls:product_catalog correct ×10 | yes | 0 / 0 |
| p1 | B | calls:product_catalog lookups:product_catalog correct ×10 | calls:product_catalog lookups:product_catalog correct ×10 | yes | 0 / 0 |
| p2 | A | calls:hr_docs+product_catalog correct ×10 | calls:hr_docs+product_catalog correct ×10 | yes | 10 / 10 |
| p2 | B | calls:product_catalog lookups:hr_docs+product_catalog correct ×10 | calls:product_catalog lookups:product_catalog correct ×10 | no | 0 / 0 |
| p3 | A | calls:product_catalog correct ×10 | calls:product_catalog correct ×10 | yes | 0 / 0 |
| p3 | B | calls:product_catalog lookups:product_catalog correct ×10 | calls:product_catalog lookups:product_catalog correct ×10 | yes | 0 / 0 |

## Tool list seen at init (probes, stream-json)

- probe-A-AB: tools mcp__hr_docs__fetch, mcp__hr_docs__search, mcp__product_catalog__fetch, mcp__product_catalog__search; servers in order hr_docs, product_catalog
- probe-A-BA: tools mcp__hr_docs__fetch, mcp__hr_docs__search, mcp__product_catalog__fetch, mcp__product_catalog__search; servers in order product_catalog, hr_docs
- probe-B-AB: tools mcp__lookup__call_tool, mcp__lookup__get_tool_definition; servers in order lookup
