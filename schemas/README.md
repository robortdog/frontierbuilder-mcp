`server-card.schema.json` is vendored from
[modelcontextprotocol/ext-server-card](https://github.com/modelcontextprotocol/ext-server-card/blob/28db12c9b4a379489d46e49bf1bd4a991f05c9b7/schema.json)
(commit `28db12c`, 2026-12-27), the source of truth for SEP-2127 Server Cards. It is vendored
because the card's `$schema` URL (`https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json`)
currently returns 404. `test/card.test.ts` validates `src/card.ts` against it in CI.
