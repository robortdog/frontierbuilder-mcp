#!/usr/bin/env node
/** Field Test #010: summarize state.json -> summary.json + summary.md. Only measured runs; partial runs are labelled. */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { countTokens } from "gpt-tokenizer/encoding/o200k_base";
const DIR = "audit/results/2026-12-28/lookup-cost";
const st = JSON.parse(readFileSync(join(DIR, "state.json"), "utf8"));
const defs = JSON.parse(readFileSync(join(DIR, "definitions.json"), "utf8"));
const tasks = JSON.parse(readFileSync(join(DIR, "tasks.json"), "utf8")).tasks;
const runs = Object.values(st.runs).filter((r) => !r.isError);
const MAIN = "claude-sonnet-5-5";
const main = (r) => r.modelUsage?.[MAIN] ?? null;
const inTok = (r) => { const m = main(r); return m ? m.input + m.cacheRead + m.cacheCreate : r.totalInput; };
// Cache-adjusted input, in base-input-token equivalents. Sonnet 5.5 list prices: input $2/MTok, cache read $0.10 (0.05x),
// 1-hour cache write $4 (2x; Claude Code wrote 1h-TTL cache entries in these runs). Checked against Claude Code's own total_cost_usd.
const READ_X = 0.05, WRITE_X = 2;
const adj = (r) => { const m = main(r); return m ? m.input + WRITE_X * m.cacheCreate + READ_X * m.cacheRead : null; };
const sorted = (xs) => xs.slice().sort((a, b) => a - b);
const pct = (xs, p) => { const s = sorted(xs); return s.length ? s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)] : null; }; // nearest-rank
const med = (xs) => { const s = sorted(xs), n = s.length; return !n ? null : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const bySetup = (s) => runs.filter((r) => r.setup === s);
const pairs = tasks.map((t) => ({ t, A: st.runs[`${t.id}-A`], B: st.runs[`${t.id}-B`] })).filter((p) => p.A && p.B && !p.A.isError && !p.B.isError);
const distinctTools = (r) => new Set(r.picks).size;
// Model round trips, inferred from the stub servers' call log: Claude Code runs the tool_use blocks of one model reply
// back to back (gaps 14-470 ms in these logs); a new model request shows as a gap of ~1 s or more. Requests = rounds + 1 (final answer).
const GAP_MS = 800;
function requests(id) {
  const p = join(DIR, "runs", `${id}.calls.jsonl`);
  let l = []; try { l = readFileSync(p, "utf8").trim().split(/\r?\n/).filter(Boolean).map((x) => JSON.parse(x)); } catch {}
  let rounds = 0, prev = -Infinity; for (const x of l) { if (x.t - prev > GAP_MS) rounds++; prev = x.t; }
  return rounds + 1;
}
for (const r of runs) r.requests = requests(r.id);
function side(s) {
  const rs = bySetup(s);
  return {
    runs: rs.length,
    inputTokens: { median: med(rs.map(inTok)), p90: pct(rs.map(inTok), 0.9), min: Math.min(...rs.map(inTok)), max: Math.max(...rs.map(inTok)), sum: rs.reduce((a, r) => a + inTok(r), 0) },
    adjInput: { median: med(rs.map(adj)), p90: pct(rs.map(adj), 0.9), sum: rs.reduce((a, r) => a + adj(r), 0) },
    outputTokens: { median: med(rs.map((r) => main(r)?.output ?? r.usage.output)), sum: rs.reduce((a, r) => a + (main(r)?.output ?? r.usage.output), 0) },
    turns: { median: med(rs.map((r) => r.numTurns)), mean: rs.reduce((a, r) => a + r.numTurns, 0) / rs.length },
    requests: { median: med(rs.map((r) => r.requests)), mean: rs.reduce((a, r) => a + r.requests, 0) / rs.length, max: Math.max(...rs.map((r) => r.requests)) },
    inputPerRequest: { median: med(rs.map((r) => inTok(r) / r.requests)) },
    uncachedInput: { sum: rs.reduce((a, r) => a + (main(r)?.input ?? 0) + (main(r)?.cacheCreate ?? 0), 0) },
    lookups: { median: med(rs.map((r) => r.lookups)), mean: rs.reduce((a, r) => a + r.lookups, 0) / rs.length, max: Math.max(...rs.map((r) => r.lookups)) },
    wallMs: { median: med(rs.map((r) => r.wallMs)), p90: pct(rs.map((r) => r.wallMs), 0.9) },
    correct: rs.filter((r) => r.correct).length, withWrongPick: rs.filter((r) => r.wrongPicks.length).length,
    wrongPickCalls: rs.reduce((a, r) => a + r.wrongPicks.length, 0), calls: rs.reduce((a, r) => a + r.picks.length, 0),
    costUsdReported: rs.reduce((a, r) => a + (r.costUsdReported ?? 0), 0),
  };
}
const perTask = pairs.map(({ t, A, B }) => ({ task: t.id, kind: t.kind, toolsUsedA: distinctTools(A), toolsUsedB: distinctTools(B), inA: inTok(A), inB: inTok(B), adjA: adj(A), adjB: adj(B), costA: A.costUsdReported, costB: B.costUsdReported, ratio: inTok(B) / inTok(A), turnsA: A.numTurns, turnsB: B.numTurns, reqA: A.requests, reqB: B.requests, extraRequests: B.requests - A.requests, extraTurns: B.numTurns - A.numTurns, lookups: B.lookups, correctA: A.correct, correctB: B.correct, wrongA: A.wrongPicks, wrongB: B.wrongPicks, picksA: A.picks, picksB: B.picks, wallA: A.wallMs, wallB: B.wallMs }));
// Least squares fit of input tokens vs distinct tools used, per setup (measured range only).
function fit(xs, ys) { const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n; let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; } const b = sxx ? sxy / sxx : 0; return { intercept: my - b * mx, slope: b, n }; }
const fitA = fit(perTask.map((p) => p.toolsUsedA), perTask.map((p) => p.inA));
const fitB = fit(perTask.map((p) => p.toolsUsedB), perTask.map((p) => p.inB));
const fitAadj = fit(perTask.map((p) => p.toolsUsedA), perTask.map((p) => p.adjA));
const fitBadj = fit(perTask.map((p) => p.toolsUsedB), perTask.map((p) => p.adjB));
const cross = (a, b) => (b.slope > a.slope ? (a.intercept - b.intercept) / (b.slope - a.slope) : null);
// Flat-A view: A's cost does not depend on how many tools a task uses if the calls go out in parallel (single-step A runs), so compare B's line to A's median single-tool task.
const aFlatRaw = med(perTask.filter((p) => p.toolsUsedA === 1).map((p) => p.inA)), aFlatAdj = med(perTask.filter((p) => p.toolsUsedA === 1).map((p) => p.adjA));
const breakEvenFlat = { raw: (aFlatRaw - fitB.intercept) / fitB.slope, adj: (aFlatAdj - fitBadj.intercept) / fitBadj.slope, aFlatRaw, aFlatAdj };
const breakEvenFit = fitB.slope > fitA.slope ? (fitA.intercept - fitB.intercept) / (fitB.slope - fitA.slope) : null;
// Ashan's simple estimate and the same estimate for this stack.
const allTools = defs.servers.flatMap((s) => s.tools);
const o200kFull = countTokens(JSON.stringify(allTools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }))));
const o200kNames = countTokens(JSON.stringify(allTools.map((t) => t.name)));
const ashan = { tools: 44, full: 7389, namesOnly: 587, perDef: 7389 / 44, breakEvenLookups: (7389 - 587) / (7389 / 44) };
const simpleThisStack = { tools: allTools.length, o200kFull, o200kNames, perDef: o200kFull / allTools.length, breakEvenLookups: (o200kFull - o200kNames) / (o200kFull / allTools.length) };
const out = { generated: new Date().toISOString(), partial: runs.length < 40, runsDone: Object.keys(st.runs).length, okRuns: runs.length, dryRuns: Object.keys(st.dry ?? {}).length, model: MAIN, cli: runs[0]?.cliVersion,
  A: side("A"), B: side("B"), perTask, pairs: pairs.length,
  ratio: { median: med(perTask.map((p) => p.ratio)), max: Math.max(...perTask.map((p) => p.ratio)) },
  extraRequests: { median: med(perTask.map((p) => p.extraRequests)), mean: perTask.reduce((a, p) => a + p.extraRequests, 0) / perTask.length, max: Math.max(...perTask.map((p) => p.extraRequests)), dist: perTask.reduce((m, p) => ((m[p.extraRequests] = (m[p.extraRequests] ?? 0) + 1), m), {}) },
  baselineDry: Object.values(st.dry ?? {}).find((r) => r.setup === "N")?.totalInput ?? null,
  extraTurns: { median: med(perTask.map((p) => p.extraTurns)), mean: perTask.reduce((a, p) => a + p.extraTurns, 0) / perTask.length, max: Math.max(...perTask.map((p) => p.extraTurns)) },
  fitA, fitB, fitAadj, fitBadj, breakEvenFitTools: breakEvenFit, breakEvenFitAdj: cross(fitAadj, fitBadj), breakEvenFlat, cachePrices: { readX: READ_X, writeX: WRITE_X, source: 'claude-sonnet-5-5 list: input $2/MTok, cache read $0.10, 1h cache write $4; matches Claude Code total_cost_usd' }, measuredToolsRange: [Math.min(...perTask.map((p) => p.toolsUsedB)), Math.max(...perTask.map((p) => p.toolsUsedB))],
  bWorseThanA: perTask.filter((p) => p.inB > p.inA).map((p) => p.task),
  ashan, simpleThisStack };
writeFileSync(join(DIR, "summary.json"), JSON.stringify(out, null, 1));
const f = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
let md = `# Field Test #010 summary${out.partial ? " (PARTIAL)" : ""}\n\nRuns: ${out.runsDone} (ok ${out.okRuns}), dry runs ${out.dryRuns}; model ${MAIN}; ${out.cli}\n\n`;
md += `| | A full list | B names + lookup |\n|---|---:|---:|\n`;
for (const [k, g] of [["input tokens, median", (s) => f(s.inputTokens.median)], ["input tokens, p90", (s) => f(s.inputTokens.p90)], ["input tokens, sum", (s) => f(s.inputTokens.sum)], ["cache-adjusted input, median", (s) => f(s.adjInput.median)], ["cache-adjusted input, p90", (s) => f(s.adjInput.p90)], ["cache-adjusted input, sum", (s) => f(s.adjInput.sum)], ["output tokens, median", (s) => f(s.outputTokens.median)], ["turns (num_turns), median", (s) => s.turns.median], ["model requests (inferred), median", (s) => s.requests.median], ["input per request, median", (s) => f(s.inputPerRequest.median)], ["lookups/task, mean", (s) => s.lookups.mean.toFixed(2)], ["wall ms, median", (s) => f(s.wallMs.median)], ["correct runs", (s) => `${s.correct}/${s.runs}`], ["runs with a wrong pick", (s) => `${s.withWrongPick}/${s.runs}`], ["reported cost USD (list)", (s) => s.costUsdReported.toFixed(2)]]) md += `| ${k} | ${g(out.A)} | ${g(out.B)} |\n`;
md += `\n| task | kind | tools A/B | in A | in B | B/A | adj A | adj B | requests A/B | lookups | correct A/B | wrong A / B |\n|---|---|---|---:|---:|---:|---:|---:|---|---:|---|---|\n`;
for (const p of perTask) md += `| ${p.task} | ${p.kind} | ${p.toolsUsedA}/${p.toolsUsedB} | ${f(p.inA)} | ${f(p.inB)} | ${p.ratio.toFixed(3)} | ${f(p.adjA)} | ${f(p.adjB)} | ${p.reqA}/${p.reqB} | ${p.lookups} | ${p.correctA ? "y" : "n"}/${p.correctB ? "y" : "n"} | ${p.wrongA.join(" ") || "–"} / ${p.wrongB.join(" ") || "–"} |\n`;
md += `\nFit (input tokens = a + b x distinct tools used): A a=${f(fitA.intercept)} b=${f(fitA.slope)}; B a=${f(fitB.intercept)} b=${f(fitB.slope)}; lines cross at ${breakEvenFit == null ? "never (B slope <= A slope)" : breakEvenFit.toFixed(1) + " tools"} (measured range ${out.measuredToolsRange.join("-")})\n`;
md += `\nSimple estimate: Ashan ${ashan.perDef.toFixed(1)} tok/def, break-even ${ashan.breakEvenLookups.toFixed(1)} lookups; this stack (o200k) ${simpleThisStack.perDef.toFixed(1)} tok/def, full ${f(o200kFull)}, names ${f(o200kNames)}, break-even ${simpleThisStack.breakEvenLookups.toFixed(1)} lookups\n`;
writeFileSync(join(DIR, "summary.md"), md);
console.log(md);
