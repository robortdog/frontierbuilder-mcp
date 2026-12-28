/**
 * Field Test #010 step 1b: re-fetch tools/list (read-only: initialize + tools/list only, no auth, no tools/call)
 * for the chosen stack and save the full definitions to disk.
 *   npx tsx audit/scripts/lookup-cost/fetch-defs.ts [draw]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { countTokens } from "gpt-tokenizer/encoding/o200k_base";
import { probe, USER_AGENT } from "../../src/probe.ts";
const dir = "audit/results/2026-12-28/lookup-cost";
const cand = JSON.parse(readFileSync(`${dir}/stack-candidates.json`, "utf8"));
const drawNo = Number(process.argv[2] ?? cand.candidates[0].draw);
const c = cand.candidates.find((x: { draw: number }) => x.draw === drawNo);
const servers = [];
for (const s of c.servers) {
  const r = await probe(s.url, s.transport === "sse" ? "sse" : "streamable-http", { timeoutMs: 20_000, retries: 1 });
  const tools = (r.tools ?? []).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
  const tokens = tools.length ? countTokens(JSON.stringify(tools)) : 0;
  console.log(s.id, r.status, r.reason ?? "", `${tools.length} tools (was ${s.tools})`, `${tokens} tok (was ${s.tokens})`);
  servers.push({ id: s.id, name: s.name, url: s.url, status: r.status, reason: r.reason, toolsThen: s.tools, tokensThen: s.tokens, tokensNow: tokens, tools });
}
const total = servers.reduce((a, s) => a + s.tokensNow, 0);
writeFileSync(`${dir}/definitions.json`, JSON.stringify({ fetched: new Date().toISOString(), userAgent: USER_AGENT, method: "initialize + tools/list only; no auth; no tools/call", draw: drawNo, tokensThen: c.tokens, tokensNow: total, servers }, null, 1));
console.log("total now", total, "then", c.tokens);
