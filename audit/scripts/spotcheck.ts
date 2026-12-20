/**
 * Offline spot-check of headline numbers. No network: reads a results.json and the raw
 * tools/list cache, re-scores with the current checks, and prints seeded random samples
 * of tools behind each headline so a human can judge false positives.
 *
 *   npx tsx audit/scripts/spotcheck.ts audit/results/2026-12-19/sample-1000/results.json audit/.cache/tools-2026-12-19.jsonl [n=30]
 */
import { readFileSync } from "node:fs";
import { analyzeTools, classifyWrite, scoreTool, listParams, type McpTool } from "../src/checks.ts";

const [resultsPath, toolsPath, nArg] = process.argv.slice(2);
const N = Number(nArg ?? 30);
const results = JSON.parse(readFileSync(resultsPath, "utf8"));
const cache = new Map<string, McpTool[]>();
for (const line of readFileSync(toolsPath, "utf8").split("\n")) {
  if (!line.trim()) continue;
  try { const x = JSON.parse(line); cache.set(x.url.toLowerCase().replace(/\/$/, ""), x.tools); } catch {}
}
const servers = (results.servers as any[]).filter((s) => s.status === "ok" && !s.isReference)
  .map((s) => ({ id: s.registryId as string, old: s.metrics, tools: cache.get(s.url.toLowerCase().replace(/\/$/, "")) ?? [] }));
const missing = servers.filter((s) => !s.tools.length && s.old?.toolCount);
console.log(`servers ok: ${servers.length}, missing raw tools: ${missing.length}`);

let seed = 20261220;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = <T,>(xs: T[], n: number) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
const cut = (s: string | undefined, n = 160) => (s ?? "").replace(/\s+/g, " ").slice(0, n);
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : 0; };

// 1. readOnlyHint:true on write-looking tools
console.log("\n=== write-looking tools marked readOnlyHint:true ===");
const oldRo = new Map<string, number>();
for (const s of servers) oldRo.set(s.id, (s.old?.blastRadius.flaggedWriteTools ?? []).filter((f: any) => f.problem === "readOnlyHint_true").length);
const oldTotal = [...oldRo.values()].reduce((a, b) => a + b, 0);
console.log(`stored (old rules): ${oldTotal}; top servers:`, [...oldRo].sort((a, b) => b[1] - a[1]).slice(0, 5));
const ro: { id: string; t: McpTool; reason: string }[] = [];
const noDh: { id: string; t: McpTool; reason: string }[] = [];
const allMetrics = servers.map((s) => ({ id: s.id, m: analyzeTools(s.tools), tools: s.tools }));
for (const { id, m, tools } of allMetrics) for (const f of m.blastRadius.flaggedWriteTools) {
  const t = tools.find((x) => x.name === f.tool)!;
  (f.problem === "readOnlyHint_true" ? ro : noDh).push({ id, t, reason: f.reason });
}
const byServer = (xs: { id: string }[]) => Object.entries(xs.reduce<Record<string, number>>((a, x) => ((a[x.id] = (a[x.id] ?? 0) + 1), a), {})).sort((a, b) => b[1] - a[1]);
console.log(`current rules: ${ro.length} on ${byServer(ro).length} servers; top:`, byServer(ro).slice(0, 5));
console.log(`no destructiveHint: ${noDh.length} on ${byServer(noDh).length} servers; top:`, byServer(noDh).slice(0, 5));
for (const x of pick(ro, N)) console.log(`- [${x.id}] ${x.t.name} (${x.reason}) :: ${cut(x.t.description)}`);
console.log("\n--- sample: write-looking without destructiveHint ---");
for (const x of pick(noDh, N)) console.log(`- [${x.id}] ${x.t.name} (${x.reason}) ann=${JSON.stringify(x.t.annotations ?? {})} :: ${cut(x.t.description, 140)}`);
const wt = allMetrics.reduce((s, x) => s + x.m.blastRadius.writeTools, 0);
const tt = allMetrics.reduce((s, x) => s + x.m.toolCount, 0);
const q = allMetrics.find((x) => x.id === "com.qonav/catalog");
console.log(`write-looking: ${wt}/${tt}; QONAV ${q?.m.blastRadius.writeTools}/${q?.m.toolCount} (exec ${q?.m.blastRadius.execTools}); servers with >=1: ${allMetrics.filter((x) => x.m.blastRadius.writeTools).length}`);

// 2. no_when_to_use, required_not_declared, param_missing_description
const tools = servers.flatMap((s) => s.tools.map((t) => ({ id: s.id, t, f: scoreTool(t) })));
const nonQ = tools.filter((x) => x.id !== "com.qonav/catalog");
for (const issue of ["no_when_to_use", "required_not_declared", "param_missing_description"]) {
  const all = tools.filter((x) => x.f.issues.includes(issue));
  const nq = nonQ.filter((x) => x.f.issues.includes(issue));
  const perServer = servers.filter((s) => s.tools.length).map((s) => s.tools.filter((t) => scoreTool(t).issues.includes(issue)).length / s.tools.length);
  console.log(`\n=== ${issue}: ${all.length}/${tools.length} tools (${((all.length / tools.length) * 100).toFixed(1)}%); excl. QONAV ${nq.length}/${nonQ.length} (${((nq.length / nonQ.length) * 100).toFixed(1)}%); median server share ${(median(perServer) * 100).toFixed(1)}%; servers with >=50%: ${perServer.filter((x) => x >= 0.5).length}/${perServer.length}`);
  for (const x of pick(nq, N)) {
    if (issue === "no_when_to_use") console.log(`- [${x.id}] ${x.t.name} :: ${cut(x.t.description, 220)}`);
    else {
      const s = x.t.inputSchema as any;
      const props = Object.entries(s?.properties ?? {}).map(([k, v]: [string, any]) => `${k}${v?.description ? "*" : ""}${v?.default !== undefined ? "=" : ""}`).join(",");
      console.log(`- [${x.id}] ${x.t.name} required=${JSON.stringify(s?.required)} props(*=desc,==default)=${props} params=${listParams(s).params.length}`);
    }
  }
}
void classifyWrite;
