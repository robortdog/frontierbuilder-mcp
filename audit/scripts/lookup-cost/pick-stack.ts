/**
 * Field Test #010 step 1: replay the #004 main simulation (1,000 draws, 10 distinct publishers, seed 20261226)
 * and pick the draw whose token sum is closest to the #004 median (31,094.5). Offline.
 *   npx tsx audit/scripts/lookup-cost/pick-stack.ts
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
type Server = { name: string; registryId: string; url: string; transport?: string; isReference: boolean; status: string; metrics?: { toolCount: number; tokens: { tokenizer: number } } };
const data = JSON.parse(readFileSync("audit/results/2026-12-19/sample-1000/results.json", "utf8")) as { servers: Server[] };
const pool = data.servers.filter((s) => s.status === "ok" && s.metrics && s.metrics.toolCount > 0 && !s.isReference);
const publisher = (s: Server) => s.registryId.split("/")[0];
function mulberry32(seed: number) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function draw(items: Server[], k: number, rnd: () => number): Server[] {
  const a = items.slice(); const out: Server[] = []; const pubs = new Set<string>();
  for (let i = 0; i < a.length && out.length < k; i++) {
    const j = i + Math.floor(rnd() * (a.length - i)); [a[i], a[j]] = [a[j], a[i]];
    if (pubs.has(publisher(a[i]))) continue; pubs.add(publisher(a[i])); out.push(a[i]);
  }
  return out;
}
const sp = pool.slice().sort((a, b) => a.registryId.localeCompare(b.registryId));
const rnd = mulberry32(20261226);
const draws = Array.from({ length: 1000 }, (_, i) => { const ss = draw(sp, 10, rnd); return { i, ss, tokens: ss.reduce((a, s) => a + s.metrics!.tokens.tokenizer, 0) }; });
const check = JSON.parse(readFileSync("audit/results/2026-12-19/stacks-10/stacks.json", "utf8")).simulations.distinct.tokensPerDraw as number[];
const mismatch = draws.filter((d, i) => d.tokens !== check[i]).length;
if (mismatch) throw new Error(`replay does not match #004 (${mismatch} draws differ)`);
const MEDIAN = 31094.5;
const ranked = draws.slice().sort((a, b) => Math.abs(a.tokens - MEDIAN) - Math.abs(b.tokens - MEDIAN));
const out = { note: "Replay of Field Test #004 main simulation; replay matches stacks.json tokensPerDraw for all 1,000 draws.", median: MEDIAN,
  candidates: ranked.slice(0, 8).map((d) => ({ draw: d.i, tokens: d.tokens, tools: d.ss.reduce((a, s) => a + s.metrics!.toolCount, 0), servers: d.ss.map((s) => ({ id: s.registryId, name: s.name, url: s.url, transport: s.transport, tools: s.metrics!.toolCount, tokens: s.metrics!.tokens.tokenizer })) })) };
mkdirSync("audit/results/2026-12-28/lookup-cost", { recursive: true });
writeFileSync("audit/results/2026-12-28/lookup-cost/stack-candidates.json", JSON.stringify(out, null, 1));
for (const c of out.candidates) console.log(c.draw, c.tokens, c.tools, c.servers.map((s) => `${s.id}(${s.tools})`).join(" "));
