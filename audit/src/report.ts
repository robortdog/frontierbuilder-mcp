/** Builds per-server flags and the summary.md report. Pure (no I/O). */
import { GRADE_RUBRIC, FRIENDLINESS_WEIGHTS, type AuditMetrics } from "./checks.ts";
import type { ProbeStatus } from "./probe.ts";

export interface ServerRecord {
  name: string;
  registryId: string;
  version: string;
  url: string;
  transport: string;
  alsoListedAs: string[];
  isReference?: boolean;
  status: ProbeStatus;
  reason?: string;
  httpStatus?: number;
  finalUrl?: string;
  ms: number;
  protocolVersion?: string;
  serverInfo?: { name?: string; version?: string };
  pages?: number;
  metrics?: AuditMetrics;
  flags: string[];
  initializeMs?: number;
  toolsListMs?: number;
  /** Tries initializeMs / toolsListMs are the median of (cohort re-scan: up to 3; absent = 1). */
  latencyTries?: number;
  auth?: import("./probe.ts").AuthAdvertised;
  /** payment_required only (added 2027-01-01). */
  payment?: import("./probe.ts").PaymentAdvertised;
  /** Transport that answered when the listed one answered 404/405 (added 2027-01-01). */
  answeredTransport?: string;
  /** Tool-description safety rule hits in the initialize instructions (added 2026-12-29; set when tools/list answered). */
  instructionsHits?: import("./descsafety.ts").InstructionsHit[];
  /** CDN / edge providers proven by documented response headers (probe.ts edgeProviders; added 2027-01-01). */
  edge?: string[];
}

export function flagsFor(m: AuditMetrics): string[] {
  const f: string[] = [];
  if (m.toolCount === 0) f.push("no_tools");
  if (m.toolCount > 40) f.push("many_tools");
  const t = m.tokens.tokenizer ?? m.tokens.charsDiv4;
  if (t > 10_000) f.push("heavy_tools_payload");
  if (m.blastRadius.annotationCoverage.anyAnnotation === 0 && m.toolCount) f.push("no_annotations");
  const ro = m.blastRadius.flaggedWriteTools.filter((x) => x.problem === "readOnlyHint_true").length;
  const nd = m.blastRadius.flaggedWriteTools.filter((x) => x.problem === "no_destructiveHint").length;
  if (nd) f.push(`write_tools_without_destructiveHint:${nd}`);
  if (ro) f.push(`write_tools_marked_readOnly:${ro}`);
  if (m.toolCount && m.friendliness.score < 50) f.push("low_llm_friendliness");
  for (const rule of new Set(m.suspicious.hits.filter((h) => h.severity !== "low").map((h) => h.rule))) f.push(`suspicious:${rule}`);
  return f;
}

const quant = (xs: number[], q: number) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(q * (s.length - 1) + 0.5))];
};
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const r1 = (x: number) => Math.round(x * 10) / 10;
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export interface SummaryInput {
  date: string;
  runtimeSec: number;
  tokenizerName: string;
  registryTotal: number;
  withRemotes: number;
  records: ServerRecord[];
}

export function buildSummary(inp: SummaryInput): string {
  const recs = inp.records.filter((r) => !r.isReference);
  const ref = inp.records.find((r) => r.isReference);
  const by = (s: ProbeStatus) => recs.filter((r) => r.status === s);
  const ok = by("ok");
  const okM = ok.map((r) => r.metrics!).filter(Boolean);
  const tok = (m: AuditMetrics) => m.tokens.tokenizer ?? m.tokens.charsDiv4;
  const L: string[] = [];

  L.push(`# MCP Registry remote-server audit — ${inp.date}`, "");
  L.push(`Read-only scan: each server received only \`initialize\`, \`notifications/initialized\` and \`tools/list\`. User-Agent \`frontierbuilder-mcp-audit/0.1\`, 10 s timeout, concurrency 5, at most 1 retry. Runtime: ${r1(inp.runtimeSec / 60)} min.`, "");
  L.push(`Token method: \`${inp.tokenizerName}\` over the JSON of \`[{name, description, inputSchema}]\` (what a client injects); \`chars/4\` is also stored in results.json.`, "");

  L.push("## Totals", "");
  L.push("| | count |", "|---|---:|");
  L.push(`| Servers in registry (latest versions) | ${inp.registryTotal} |`);
  L.push(`| With a remote endpoint (streamable-http/sse) | ${inp.withRemotes} |`);
  L.push(`| Unique remote URLs probed (after dedupe) | ${recs.length} |`);
  L.push(`| Reachable without auth (tools/list OK) | ${ok.length} |`);
  L.push(`| auth_required (401/403/OAuth) | ${by("auth_required").length} |`);
  L.push(`| payment_required (HTTP 402 with a payment offer) | ${by("payment_required").length} |`);
  L.push(`| unreachable (DNS/timeout/connection) | ${by("unreachable").length} |`);
  L.push(`| error (HTTP/protocol) | ${by("error").length} |`);
  L.push(`| skipped (templated URL / private host) | ${by("skipped").length} |`);
  L.push(`| Transport of probed URLs | streamable-http ${recs.filter((r) => r.transport === "streamable-http").length}, sse ${recs.filter((r) => r.transport === "sse").length} |`, "");

  if (ref) {
    L.push("## Reference: our own server", "");
    L.push(refRow(ref), "");
  }

  L.push("## Distributions (reachable servers)", "");
  const grades = ["A", "B", "C", "D", "F"].map((g) => `${g}: ${okM.filter((m) => m.grade?.letter === g).length}`);
  L.push(`- Grades: ${grades.join(" · ")} · ungraded (0 tools): ${okM.filter((m) => !m.grade).length}`);
  const buckets: [string, (n: number) => boolean][] = [["0", (n) => n === 0], ["1-5", (n) => n >= 1 && n <= 5], ["6-10", (n) => n > 5 && n <= 10], ["11-20", (n) => n > 10 && n <= 20], ["21-50", (n) => n > 20 && n <= 50], ["51+", (n) => n > 50]];
  L.push(`- Tool count: ${buckets.map(([k, f]) => `${k}: ${okM.filter((m) => f(m.toolCount)).length}`).join(" · ")} (median ${quant(okM.map((m) => m.toolCount), 0.5)}, total tools ${okM.reduce((s, m) => s + m.toolCount, 0)})`);
  const toks = okM.map(tok);
  L.push(`- Tokens per server: p50 ${quant(toks, 0.5)} · p90 ${quant(toks, 0.9)} · max ${Math.max(0, ...toks)} · total ${toks.reduce((a, b) => a + b, 0)}`);
  const fs = okM.filter((m) => m.toolCount).map((m) => m.friendliness.score);
  L.push(`- LLM-friendliness score: p10 ${quant(fs, 0.1)} · p50 ${quant(fs, 0.5)} · p90 ${quant(fs, 0.9)} · mean ${r1(mean(fs))}`);
  const pts = okM.filter((m) => m.grade).map((m) => m.grade!.points);
  L.push(`- Grade points: p50 ${quant(pts, 0.5)} · mean ${r1(mean(pts))}`, "");

  L.push("## Top 10 heaviest by tool-list tokens", "");
  L.push("| # | server | tools | tokens | chars/4 | heaviest tool | grade |", "|---:|---|---:|---:|---:|---|---|");
  [...ok].sort((a, b) => tok(b.metrics!) - tok(a.metrics!)).slice(0, 10).forEach((r, i) => {
    const m = r.metrics!;
    L.push(`| ${i + 1} | ${esc(r.name)} (\`${r.registryId}\`) | ${m.toolCount} | ${tok(m)} | ${m.tokens.charsDiv4} | ${esc(m.tokens.heaviestTool?.name ?? "")} (${m.tokens.heaviestTool?.tokens ?? 0}) | ${m.grade?.letter ?? "-"} |`);
  });
  L.push("");

  L.push("## Annotation coverage", "");
  const withTools = okM.filter((m) => m.toolCount);
  const allTools = withTools.reduce((s, m) => s + m.toolCount, 0);
  const toolsWith = (k: "readOnlyHint" | "destructiveHint" | "openWorldHint" | "anyAnnotation") =>
    Math.round(withTools.reduce((s, m) => s + (m.blastRadius.annotationCoverage[k] / 100) * m.toolCount, 0));
  const big = [...withTools].sort((a, b) => b.toolCount - a.toolCount)[0];
  const others = withTools.filter((m) => m !== big);
  const otherTools = others.reduce((s, m) => s + m.toolCount, 0);
  const toolsWithR = (k: "readOnlyHint" | "destructiveHint" | "openWorldHint" | "anyAnnotation") =>
    Math.round(others.reduce((s, m) => s + (m.blastRadius.annotationCoverage[k] / 100) * m.toolCount, 0));
  L.push("| hint | servers with ≥1 tool annotated | tools annotated (of " + allTools + ") | tools annotated, excl. largest server (of " + otherTools + ") |", "|---|---:|---:|---:|");
  for (const k of ["readOnlyHint", "destructiveHint", "openWorldHint", "anyAnnotation"] as const) {
    const sv = withTools.filter((m) => m.blastRadius.annotationCoverage[k] > 0).length;
    L.push(`| ${k} | ${sv} (${r1((sv / (withTools.length || 1)) * 100)}%) | ${toolsWith(k)} (${r1((toolsWith(k) / (allTools || 1)) * 100)}%) | ${toolsWithR(k)} (${r1((toolsWithR(k) / (otherTools || 1)) * 100)}%) |`);
  }
  // One catalog server can hold most of the sample's tools, so tool-level shares are also
  // reported without the largest server, and as a per-server median.
  const largest = [...withTools].sort((a, b) => b.toolCount - a.toolCount)[0];
  const largestId = ok.find((r) => r.metrics === largest)?.registryId ?? "";
  const rest = withTools.filter((m) => m !== largest);
  const restTools = rest.reduce((s, m) => s + m.toolCount, 0);
  const share = (n: number, d: number) => `${r1((n / (d || 1)) * 100)}%`;
  L.push("", `Largest server \`${largestId}\` has ${largest?.toolCount ?? 0} of ${allTools} tools (${share(largest?.toolCount ?? 0, allTools)}); figures marked "excl. largest" leave it out.`);
  const wt = withTools.reduce((s, m) => s + m.blastRadius.writeTools, 0);
  const dt = withTools.reduce((s, m) => s + m.blastRadius.destructiveTools, 0);
  const fl = withTools.reduce((s, m) => s + m.blastRadius.flaggedWriteTools.length, 0);
  const flRo = withTools.reduce((s, m) => s + m.blastRadius.flaggedWriteTools.filter((x) => x.problem === "readOnlyHint_true").length, 0);
  const et = withTools.reduce((s, m) => s + m.blastRadius.execTools, 0);
  const wtR = rest.reduce((s, m) => s + m.blastRadius.writeTools, 0);
  const flR = rest.reduce((s, m) => s + m.blastRadius.flaggedWriteTools.filter((x) => x.problem === "no_destructiveHint").length, 0);
  L.push("", `- Write-looking tools: ${wt} of ${allTools} (${share(wt, allTools)}), of which destructive-looking ${dt}, exec-style (run/execute/eval) ${et}. Excl. largest: ${wtR} of ${restTools} (${share(wtR, restTools)}).`);
  L.push(`- Write-looking tools without \`destructiveHint\` (and not marked read-only): ${fl - flRo} on ${withTools.filter((m) => m.blastRadius.flaggedWriteTools.some((x) => x.problem === "no_destructiveHint")).length} servers; excl. largest ${flR} (${share(flR, wtR)} of write-looking).`);
  L.push(`- Write-looking names marked \`readOnlyHint: true\`: ${flRo}. Reported for review only: a 30-tool spot check found the server's hint right in nearly all cases (link builders, drafts, unsigned transactions).`);
  L.push(`- Servers exposing ≥1 write-looking tool: ${withTools.filter((m) => m.blastRadius.writeTools).length} of ${withTools.length}.`, "");

  L.push("## Most common issues", "");
  const flagCount: Record<string, number> = {};
  for (const r of ok) for (const f of r.flags) { const k = f.replace(/:\d+$/, ""); flagCount[k] = (flagCount[k] ?? 0) + 1; }
  L.push("Server-level flags (servers affected):", "");
  for (const [k, v] of Object.entries(flagCount).sort((a, b) => b[1] - a[1])) L.push(`- \`${k}\`: ${v}`);
  const issue: Record<string, number> = {};
  for (const m of okM) for (const [k, v] of Object.entries(m.friendliness.issueCounts)) issue[k] = (issue[k] ?? 0) + v;
  L.push("", `Tool-level friendliness issues (all ${allTools} tools · excl. largest server · median share per server):`, "");
  const issueR: Record<string, number> = {};
  for (const m of rest) for (const [k, v] of Object.entries(m.friendliness.issueCounts)) issueR[k] = (issueR[k] ?? 0) + v;
  for (const [k, v] of Object.entries(issue).sort((a, b) => b[1] - a[1])) {
    const med = quant(withTools.map((m) => ((m.friendliness.issueCounts[k] ?? 0) / m.toolCount) * 100), 0.5);
    L.push(`- \`${k}\`: ${v} (${share(v, allTools)}) · ${issueR[k] ?? 0} (${share(issueR[k] ?? 0, restTools)}) · median ${r1(med)}%`);
  }
  L.push("");

  L.push("## Suspicious patterns (signals for human review, not verdicts)", "");
  const rule: Record<string, { sev: string; servers: Set<string>; hits: number }> = {};
  for (const r of ok) for (const h of r.metrics!.suspicious.hits) {
    rule[h.rule] ??= { sev: h.severity, servers: new Set(), hits: 0 };
    rule[h.rule].servers.add(r.registryId);
    rule[h.rule].hits++;
  }
  L.push("| pattern | severity | servers | hits |", "|---|---|---:|---:|");
  for (const [k, v] of Object.entries(rule).sort((a, b) => b[1].servers.size - a[1].servers.size)) L.push(`| ${k} | ${v.sev} | ${v.servers.size} | ${v.hits} |`);
  L.push("", "High/medium hits (first 40):", "");
  let shown = 0;
  for (const r of ok) for (const h of r.metrics!.suspicious.hits) {
    if (h.severity === "low" || shown >= 40) continue;
    shown++;
    L.push(`- **${h.rule}** (${h.severity}) — \`${r.registryId}\` / \`${h.tool}\` [${h.where}]: “${esc(h.excerpt.slice(0, 160))}”`);
  }
  L.push("");

  L.push("## Failure reasons (top 15)", "");
  const reasons: Record<string, number> = {};
  for (const r of recs.filter((x) => x.status !== "ok")) {
    const k = `${r.status}: ${(r.reason ?? "").replace(/https?:\/\/\S+/g, "<url>").replace(/\d{4,}/g, "N").slice(0, 70)}`;
    reasons[k] = (reasons[k] ?? 0) + 1;
  }
  for (const [k, v] of Object.entries(reasons).sort((a, b) => b[1] - a[1]).slice(0, 15)) L.push(`- ${v} × ${esc(k)}`);
  L.push("");

  L.push("## Rubrics", "");
  L.push("LLM-friendliness (per tool, 0-100; server = mean): " + Object.entries(FRIENDLINESS_WEIGHTS).map(([k, v]) => `${k} ${v}`).join(", ") + ". See `audit/src/checks.ts` for exact definitions.", "");
  L.push("Overall grade (100 pts): " + Object.entries(GRADE_RUBRIC.weights).map(([k, v]) => `${k} ${v}`).join(", ") +
    `. Token bands: ${GRADE_RUBRIC.tokenBands.map(([t, p]) => `≤${t}→${p}`).join(", ")}, else 0. Suspicious: none(med/high)→15, medium only→7, any high→0 and grade capped at D. Tool list over ${GRADE_RUBRIC.hugePayloadTokens} tokens caps the grade at C. Letters: A≥85, B≥70, C≥55, D≥40, else F.`, "");
  L.push("Write-looking detection is a name/description verb heuristic (leading verb after an optional namespace token; read verbs like get/list/search win). It over-counts nouns that are also verbs (e.g. `book_summary`) and misses tools with generic names.", "");
  return L.join("\n");
}

function refRow(r: ServerRecord): string {
  if (r.status !== "ok" || !r.metrics) return `\`${r.url}\` — status **${r.status}** ${r.reason ?? ""}`;
  const m = r.metrics;
  return [
    "| server | tools | tokens | friendliness | annotations (ro/destr/openWorld) | write-looking | suspicious (h/m/l) | grade |",
    "|---|---:|---:|---:|---|---:|---|---|",
    `| ${r.url} | ${m.toolCount} | ${m.tokens.tokenizer ?? m.tokens.charsDiv4} | ${m.friendliness.score} | ${m.blastRadius.annotationCoverage.readOnlyHint}% / ${m.blastRadius.annotationCoverage.destructiveHint}% / ${m.blastRadius.annotationCoverage.openWorldHint}% | ${m.blastRadius.writeTools} | ${m.suspicious.high}/${m.suspicious.medium}/${m.suspicious.low} | ${m.grade?.letter} (${m.grade?.points}) |`,
  ].join("\n");
}
