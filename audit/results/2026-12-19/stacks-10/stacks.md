# 10 MCP servers at once — stack analysis (scan 2026-12-19)

Source: `audit/results/2026-12-19/sample-1000/results.json` (no re-scan). Pool: 589 servers that answered `tools/list` with ≥1 tool (reference server excluded). Tokens: o200k_base (gpt-tokenizer), sum of per-server counts.

## Stacks

| stack | tools | tokens | % of 200k | % of 1M | heaviest server share | names-only tokens | no "when to use" | exact name collisions | near-dup | cross-publisher |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Developer / ops stack | 73 | 18,594 | 9.3% | 1.86% | 30.2% | 331 | 39.7% | 0 | 0 | 0 |
| Productivity / assistant stack | 70 | 35,850 | 17.9% | 3.58% | 52.7% | 330 | 41.4% | 0 | 0 | 0 |
| Data / research stack | 104 | 63,943 | 32.0% | 6.39% | 35.8% | 541 | 51.0% | 2 | 4 | 3 |
| Random 10 (seed 20261225) | 75 | 30,322 | 15.2% | 3.03% | 24.5% | 342 | 54.7% | 0 | 0 | 0 |
| Worst case: 10 heaviest | 18390 | 2,785,497 | 1392.7% | 278.55% | 87.7% | 164,633 | 97.6% | 2 | 7 | 9 |
| Worst case without the 2.4M-token catalog | 1298 | 367,788 | 183.9% | 36.78% | 13.5% | 6,769 | 63.9% | 1 | 7 | 8 |

### Developer / ops stack

Read web pages and docs, look at GitHub, lint agent configs, deploy, check CVEs, convert docs, UI components, status pages, a throwaway inbox for sign-up tests.

| server | tools | tokens |
|---|---:|---:|
| `io.github.strale-io/web-reader` | 5 | 682 |
| `art.maddegen.agent/synapse-web` | 15 | 3,362 |
| `com.gitshine/gitshine` | 7 | 1,517 |
| `io.github.0xmariowu/agentlint` | 3 | 377 |
| `page.aft/mcp` | 6 | 1,341 |
| `io.github.cyanheads/cisa-cybersecurity-mcp-server` | 7 | 5,619 |
| `io.github.Anon2052/doc-convert-mcp` | 5 | 1,529 |
| `io.github.BlueStarSystem/aura-ui` | 5 | 539 |
| `io.usefulapi/instatus` | 14 | 3,219 |
| `io.github.x1ds/tempm` | 6 | 409 |

### Productivity / assistant stack

Meeting notes, spreadsheet diff, URL summaries and digests, webinars, web reading, weather, travel search, agent memory, address lookup, invoice reading.

| server | tools | tokens |
|---|---:|---:|
| `io.github.theluckystrike/meeting-notes-transcript-summary` | 14 | 3,574 |
| `io.github.theluckystrike/sheet-compare` | 2 | 2,442 |
| `io.github.wzltmp/mcp-automations` | 4 | 313 |
| `io.usefulapi/livewebinar` | 12 | 2,069 |
| `site.chatgpt.army20160422.agentread-json-api/agentread` | 3 | 384 |
| `io.github.cyanheads/open-meteo-mcp-server` | 11 | 18,895 |
| `com.breckenwander/travel-connector` | 4 | 1,602 |
| `io.github.SynapseLayer/synapse-layer` | 13 | 3,462 |
| `io.github.Qaida-io/qaida-mcp` | 5 | 2,126 |
| `io.github.theluckystrike/invoice-reader` | 2 | 983 |

### Data / research stack

Public statistics, weather, biodiversity, museum collections, SEC filings, open datasets, Korean and Romanian public data, UK postcodes, health datasets.

| server | tools | tokens |
|---|---:|---:|
| `io.github.cyanheads/eurostat-mcp-server` | 8 | 4,045 |
| `io.github.cyanheads/open-meteo-mcp-server` | 11 | 18,895 |
| `io.github.cyanheads/gbif-biodiversity-mcp-server` | 13 | 22,872 |
| `io.github.cyanheads/art-institute-chicago-mcp-server` | 6 | 4,064 |
| `com.datakoot/sec-edgar-filings` | 5 | 601 |
| `io.github.tradinglookup/data` | 21 | 4,261 |
| `dev.datagokr/datagokr` | 6 | 1,655 |
| `ro.carteamare/mcp` | 11 | 2,054 |
| `uk.postcodecontext/mcp` | 10 | 2,779 |
| `io.github.sigaihealth/ocean` | 13 | 2,717 |

Collisions:

- exact `search` (cross-publisher): `search` @ io.github.tradinglookup/data, `search` @ dev.datagokr/datagokr
- exact `list_datasets` (cross-publisher): `list_datasets` @ io.github.tradinglookup/data, `list_datasets` @ io.github.sigaihealth/ocean
- near `search_datasets` (same publisher): `eurostat_search_datasets` @ io.github.cyanheads/eurostat-mcp-server, `gbif_search_datasets` @ io.github.cyanheads/gbif-biodiversity-mcp-server
- near `dataframe_describe` (same publisher): `eurostat_dataframe_describe` @ io.github.cyanheads/eurostat-mcp-server, `openmeteo_dataframe_describe` @ io.github.cyanheads/open-meteo-mcp-server
- near `dataframe_query` (same publisher): `eurostat_dataframe_query` @ io.github.cyanheads/eurostat-mcp-server, `openmeteo_dataframe_query` @ io.github.cyanheads/open-meteo-mcp-server
- near `get_dataset` (cross-publisher): `gbif_get_dataset` @ io.github.cyanheads/gbif-biodiversity-mcp-server, `get_dataset` @ io.github.tradinglookup/data

### Random 10 (seed 20261225)

First draw of 10 servers from 10 different publishers in the open pool, mulberry32 partial Fisher-Yates over the pool sorted by registryId.

| server | tools | tokens |
|---|---:|---:|
| `io.github.pottech/hospital-search` | 6 | 6,879 |
| `io.github.Vladyslav-webDev/roundwatch` | 4 | 714 |
| `io.github.sadri-dridi/path-seg` | 31 | 7,426 |
| `com.dropwatchhq/found-money` | 2 | 318 |
| `io.github.pipeworx-io/arcgis-washingtoncomn` | 9 | 6,016 |
| `co.youraitools/tokenverdict` | 1 | 196 |
| `com.frenyap/passo` | 4 | 943 |
| `app.doubletaxation/doubletaxation` | 11 | 6,469 |
| `com.joinlunchmoney/guide` | 4 | 232 |
| `com.vtc-paris/chauffeur` | 3 | 1,129 |

### Worst case: 10 heaviest

The heaviest server of each of the 10 heaviest publishers (includes the 17,116-tool catalog).

| server | tools | tokens |
|---|---:|---:|
| `com.qonav/catalog` | 17116 | 2,442,404 |
| `pro.aicut/aicut` | 118 | 49,626 |
| `app.kellian/kellian` | 126 | 44,748 |
| `io.github.amerged-org/ohmyhost-mcp` | 219 | 43,765 |
| `com.itsha/mcp` | 89 | 43,432 |
| `uk.firstmention.api/automaton` | 274 | 38,570 |
| `ai.tineo/tineo` | 114 | 34,388 |
| `io.github.snowbikemike/tascan-mcp` | 142 | 32,361 |
| `io.github.PascalSun/talk2geo` | 134 | 29,486 |
| `com.a2awire/benchmark-claim-review-2026-09-10-4cd7d405` | 58 | 26,717 |

Collisions:

- exact `discover` (cross-publisher): `discover` @ com.qonav/catalog, `discover` @ ai.tineo/tineo
- exact `get_image` (cross-publisher): `get_image` @ pro.aicut/aicut, `get_image` @ io.github.PascalSun/talk2geo
- near `get_balance` (cross-publisher): `get_balance` @ pro.aicut/aicut, `kellian_get_balance` @ app.kellian/kellian
- near `create_invoice` (cross-publisher): `create_invoice` @ com.itsha/mcp, `tascan_create_invoice` @ io.github.snowbikemike/tascan-mcp
- near `list_projects` (cross-publisher): `tascan_list_projects` @ io.github.snowbikemike/tascan-mcp, `list_projects` @ io.github.PascalSun/talk2geo
- near `create_project` (cross-publisher): `tascan_create_project` @ io.github.snowbikemike/tascan-mcp, `create_project` @ io.github.PascalSun/talk2geo
- near `get_project` (cross-publisher): `tascan_get_project` @ io.github.snowbikemike/tascan-mcp, `get_project` @ io.github.PascalSun/talk2geo
- near `update_project` (cross-publisher): `tascan_update_project` @ io.github.snowbikemike/tascan-mcp, `update_project` @ io.github.PascalSun/talk2geo
- near `list_sites` (cross-publisher): `tascan_list_sites` @ io.github.snowbikemike/tascan-mcp, `list_sites` @ io.github.PascalSun/talk2geo

### Worst case without the 2.4M-token catalog

Same rule, publishers ranked 2-11.

| server | tools | tokens |
|---|---:|---:|
| `pro.aicut/aicut` | 118 | 49,626 |
| `app.kellian/kellian` | 126 | 44,748 |
| `io.github.amerged-org/ohmyhost-mcp` | 219 | 43,765 |
| `com.itsha/mcp` | 89 | 43,432 |
| `uk.firstmention.api/automaton` | 274 | 38,570 |
| `ai.tineo/tineo` | 114 | 34,388 |
| `io.github.snowbikemike/tascan-mcp` | 142 | 32,361 |
| `io.github.PascalSun/talk2geo` | 134 | 29,486 |
| `com.a2awire/benchmark-claim-review-2026-09-10-4cd7d405` | 58 | 26,717 |
| `de.viafrei/mcp` | 24 | 24,695 |

Collisions:

- exact `get_image` (cross-publisher): `get_image` @ pro.aicut/aicut, `get_image` @ io.github.PascalSun/talk2geo
- near `get_balance` (cross-publisher): `get_balance` @ pro.aicut/aicut, `kellian_get_balance` @ app.kellian/kellian
- near `create_invoice` (cross-publisher): `create_invoice` @ com.itsha/mcp, `tascan_create_invoice` @ io.github.snowbikemike/tascan-mcp
- near `list_projects` (cross-publisher): `tascan_list_projects` @ io.github.snowbikemike/tascan-mcp, `list_projects` @ io.github.PascalSun/talk2geo
- near `create_project` (cross-publisher): `tascan_create_project` @ io.github.snowbikemike/tascan-mcp, `create_project` @ io.github.PascalSun/talk2geo
- near `get_project` (cross-publisher): `tascan_get_project` @ io.github.snowbikemike/tascan-mcp, `get_project` @ io.github.PascalSun/talk2geo
- near `update_project` (cross-publisher): `tascan_update_project` @ io.github.snowbikemike/tascan-mcp, `update_project` @ io.github.PascalSun/talk2geo
- near `list_sites` (cross-publisher): `tascan_list_sites` @ io.github.snowbikemike/tascan-mcp, `list_sites` @ io.github.PascalSun/talk2geo

## 1000 random 10-server draws — 10 different publishers (main) (pool 589, seed 20261226)

| | min | p10 | median | p90 | p99 | max |
|---|---:|---:|---:|---:|---:|---:|
| tokens | 5,246 | 17,822 | 31,095 | 64,123 | 2,455,497 | 2,507,879 |
| tools | 37 | 71 | 116 | 229 | 17,193 | 17,477 |
| names-only tokens | 159 | 313 | 527 | 1,149 | 158,331 | 159,964 |
| no "when to use" share | 12.4% | 37.8% | 57.5% | 71.4% | 99.6% | 99.8% |
| heaviest server's share of stack tokens | 16.1% | 25.0% | 36.1% | 60.0% | 97.4% | 99.5% |

- Draws over 10k / 20k / 50k / 100k / 200k / 1M tokens: 99.1% / 83.9% / 20.7% / 1.7% / 1.0% / 1.0%
- Draws with ≥1 exact tool-name collision: 22.4%; with ≥1 exact or near-duplicate: 32.0%
- Draws with ≥1 collision across *different publishers*: 32.0% (exact: 22.4%)
- Colliding names per draw: median 0, p90 2, max 10; cross-publisher only: median 0, p90 2, max 10
- Draws with ≥1 collision between *different software* (different publishers and not identical tool lists): 30.9% (exact: 21.1%); per draw median 0, p90 2, max 10
- Most frequent different-software colliding names: `search` (63), `fetch` (21), `get_product` (20), `enquiry_describe` (19), `enquiry_fields` (19), `submit_enquiry` (19), `list_categories` (18), `search_products` (15), `get_quote` (14), `get_account` (10), `get_project` (10), `register` (10), `get_pricing` (8), `connect` (8), `search_guides` (8)
- Draws with two servers from the same publisher: 0.0%
- Most frequent cross-publisher colliding names: `search` (63), `enquiry_describe` (29), `enquiry_fields` (29), `submit_enquiry` (29), `get_product` (23), `fetch` (21), `list_categories` (18), `search_products` (15), `get_quote` (14), `get_account` (10), `get_project` (10), `register` (10), `get_pricing` (8), `connect` (8), `search_guides` (8)

## 1000 random 10-server draws — 10 different publishers, excluding com.qonav/catalog (pool 588, seed 20261226)

| | min | p10 | median | p90 | p99 | max |
|---|---:|---:|---:|---:|---:|---:|
| tokens | 7,352 | 17,619 | 30,649 | 62,580 | 92,621 | 118,390 |
| tools | 39 | 73 | 116 | 227 | 392 | 556 |
| names-only tokens | 165 | 322 | 524 | 1,136 | 2,156 | 2,730 |
| no "when to use" share | 6.8% | 37.8% | 57.3% | 71.1% | 88.0% | 92.2% |
| heaviest server's share of stack tokens | 17.0% | 24.7% | 35.2% | 58.4% | 75.1% | 84.2% |

- Draws over 10k / 20k / 50k / 100k / 200k / 1M tokens: 99.0% / 83.9% / 19.8% / 0.5% / 0.0% / 0.0%
- Draws with ≥1 exact tool-name collision: 20.8%; with ≥1 exact or near-duplicate: 28.9%
- Draws with ≥1 collision across *different publishers*: 28.9% (exact: 20.8%)
- Colliding names per draw: median 0, p90 2, max 8; cross-publisher only: median 0, p90 2, max 8
- Draws with ≥1 collision between *different software* (different publishers and not identical tool lists): 28.0% (exact: 19.9%); per draw median 0, p90 2, max 8
- Most frequent different-software colliding names: `search` (63), `fetch` (22), `get_product` (18), `enquiry_describe` (18), `enquiry_fields` (18), `submit_enquiry` (18), `get_account` (14), `list_categories` (12), `connect` (11), `register` (11), `get_project` (10), `search_tools` (8), `authenticate` (8), `list_services` (8), `get_quote` (8)
- Draws with two servers from the same publisher: 0.0%
- Most frequent cross-publisher colliding names: `search` (63), `enquiry_describe` (27), `enquiry_fields` (27), `submit_enquiry` (27), `fetch` (22), `get_product` (18), `get_account` (14), `list_categories` (13), `connect` (11), `register` (11), `get_project` (10), `search_tools` (8), `authenticate` (8), `list_services` (8), `get_quote` (8)

## 1000 random 10-server draws — Any 10 servers (clones from one publisher allowed) (pool 589, seed 20261226)

| | min | p10 | median | p90 | p99 | max |
|---|---:|---:|---:|---:|---:|---:|
| tokens | 6,459 | 17,834 | 32,993 | 66,947 | 2,462,682 | 2,505,581 |
| tools | 39 | 72 | 121 | 240 | 17,183 | 17,398 |
| names-only tokens | 155 | 323 | 537 | 1,220 | 158,304 | 159,191 |
| no "when to use" share | 14.7% | 38.7% | 57.5% | 72.8% | 99.6% | 99.8% |
| heaviest server's share of stack tokens | 15.9% | 23.5% | 34.9% | 59.2% | 97.6% | 99.5% |

- Draws over 10k / 20k / 50k / 100k / 200k / 1M tokens: 99.1% / 84.5% / 22.9% / 1.8% / 1.2% / 1.2%
- Draws with ≥1 exact tool-name collision: 39.1%; with ≥1 exact or near-duplicate: 48.8%
- Draws with ≥1 collision across *different publishers*: 29.4% (exact: 17.9%)
- Colliding names per draw: median 0, p90 30, max 41; cross-publisher only: median 0, p90 1, max 4
- Draws with ≥1 collision between *different software* (different publishers and not identical tool lists): 28.9% (exact: 17.4%); per draw median 0, p90 1, max 4
- Most frequent different-software colliding names: `search` (62), `get_product` (19), `fetch` (16), `get_quote` (12), `list_categories` (12), `get_account` (10), `get_project` (9), `enquiry_describe` (9), `enquiry_fields` (9), `submit_enquiry` (9), `search_products` (9), `register` (8), `authenticate` (7), `list_services` (7), `validate_json` (6)
- Draws with two servers from the same publisher: 31.4%
- Most frequent cross-publisher colliding names: `search` (62), `get_product` (19), `fetch` (16), `enquiry_describe` (14), `enquiry_fields` (14), `submit_enquiry` (14), `get_quote` (12), `list_categories` (12), `get_account` (10), `get_project` (9), `search_products` (9), `register` (8), `authenticate` (7), `list_services` (7), `validate_json` (6)

## Names shared by the most publishers (normalized, namespace prefix stripped)

| name | publishers | servers |
|---|---:|---:|
| `search` | 24 | 24 |
| `fetch` | 13 | 13 |
| `enquiry_describe` | 13 | 13 |
| `enquiry_fields` | 13 | 13 |
| `submit_enquiry` | 13 | 13 |
| `list_categories` | 12 | 12 |
| `get_product` | 10 | 12 |
| `search_products` | 9 | 9 |
| `get_quote` | 8 | 8 |
| `list_services` | 8 | 8 |
| `get_pricing` | 7 | 7 |
| `estimate_cost` | 7 | 7 |
| `get_job` | 7 | 7 |
| `get_project` | 7 | 8 |
| `get_account` | 7 | 10 |
| `register` | 6 | 9 |
| `search_tools` | 6 | 6 |
| `search_guides` | 6 | 6 |
| `register_agent` | 6 | 6 |
| `list_models` | 5 | 5 |

## Definitions

- **Exact collision**: the same tool name string on ≥2 servers in the stack.
- **Near-duplicate**: names equal after lowercasing, splitting camelCase, treating any non-alphanumeric as `_`, and stripping a server-wide namespace prefix (a first token shared by every tool of that server, e.g. `callhub_`). Example: `search-docs` ≈ `search_docs` ≈ `acme_search_docs`.
- **Cross-publisher**: the colliding servers have different registry namespaces (text before `/` in the registry id).
- **No "when to use"**: the #003 rubric's `no_when_to_use` issue (phrase regex; ~10% misses in a 30-tool spot check).
- **Names-only tokens**: o200k_base count of a JSON array of just the tool names — a lower bound for a client that lists names and loads full definitions on demand.
