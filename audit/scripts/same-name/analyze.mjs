#!/usr/bin/env node
/** Item 131 same-name analysis: state.json -> summary.json, summary.md, runs.csv. Facts only, no scores. */
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
const DIR = resolve("audit/results/2026-12-31/same-name");
const st = JSON.parse(readFileSync(join(DIR, "state.json"), "utf8"));
const tasks = JSON.parse(readFileSync(join(DIR, "tasks.json"), "utf8")).tasks;
const runs = Object.values(st.runs).filter((r) => !r.isError);
// Wrong-server calls sent within PAR_MS of the previous call are counted as "parallel" (same model turn, fanned out to both servers).
// From stub-log timestamps: same-turn gaps were 10-327 ms, gaps across a model turn 837-4,269 ms in this run set.
const PAR_MS = 500;
import { existsSync } from "node:fs";
for (const r of runs) {
  const lp = join(DIR, "runs", `${r.id}.calls.jsonl`);
  const c = existsSync(lp) ? readFileSync(lp, "utf8").trim().split(String.fromCharCode(10)).filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.kind === "call") : [];
  r.wrongParallel = c.filter((x, i) => x.server !== r.target && i > 0 && x.t - c[i - 1].t < PAR_MS).length;
  r.wrongSequential = r.wrongCalls - r.wrongParallel;
}
const errors = Object.values(st.runs).filter((r) => r.isError).length;
const med = (a) => { const s = a.slice().sort((x, y) => x - y), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const sum = (a) => a.reduce((x, y) => x + y, 0);
// Outcome = servers called (+ servers looked up, setup B) + correct. A flip = two repeats of the same cell with different outcomes.
const lkServers = (r) => [...new Set((r.lookupSeq ?? []).map((n) => String(n).slice(0, String(n).lastIndexOf("__"))))].sort().join("+");
const outcome = (r) => `calls:${r.serversHit.slice().sort().join("+") || "none"}${r.setup === "B" ? ` lookups:${lkServers(r) || "none"}` : ""} ${r.correct ? "correct" : "not-correct"}`;
const pick = (f) => runs.filter(f);

const cells = [];
for (const t of tasks) for (const s of ["A", "B"]) for (const o of ["AB", "BA"]) {
  const rs = pick((r) => r.task === t.id && r.setup === s && r.order === o).sort((a, b) => a.rep - b.rep);
  const outs = {}; for (const r of rs) outs[outcome(r)] = (outs[outcome(r)] ?? 0) + 1;
  const firsts = {}; for (const r of rs) firsts[r.firstServer] = (firsts[r.firstServer] ?? 0) + 1;
  cells.push({ task: t.id, target: t.target, setup: s, order: o, n: rs.length, correct: rs.filter((r) => r.correct).length,
    runsWithWrongServerCall: rs.filter((r) => r.wrongCalls > 0).length, wrongServerCalls: sum(rs.map((r) => r.wrongCalls)), wrongParallel: sum(rs.map((r) => r.wrongParallel)),
    firstCallWrongServer: rs.filter((r) => r.firstServer !== t.target).length, wrongServerLookups: sum(rs.map((r) => r.wrongLookups ?? 0)),
    extraLookups: sum(rs.map((r) => r.extraLookups)), lookups: sum(rs.map((r) => r.lookups)),
    outcomes: outs, firstServer: firsts, flipWithinCell: Object.keys(outs).length > 1,
    medianInput: med(rs.map((r) => r.totalInput)), medianOutput: med(rs.map((r) => r.usage.output)), medianWallMs: med(rs.map((r) => r.wallMs)) });
}
const between = [];
for (const t of tasks) for (const s of ["A", "B"]) {
  const [ab, ba] = ["AB", "BA"].map((o) => cells.find((c) => c.task === t.id && c.setup === s && c.order === o));
  const keys = [...new Set([...Object.keys(ab.outcomes), ...Object.keys(ba.outcomes)])];
  between.push({ task: t.id, setup: s, AB: ab.outcomes, BA: ba.outcomes, sameOutcomeCounts: keys.every((k) => (ab.outcomes[k] ?? 0) === (ba.outcomes[k] ?? 0)),
    wrongServerRunsAB: ab.runsWithWrongServerCall, wrongServerRunsBA: ba.runsWithWrongServerCall });
}
const bySetup = {};
for (const s of ["A", "B"]) for (const o of ["AB", "BA", "both"]) {
  const rs = pick((r) => r.setup === s && (o === "both" || r.order === o));
  bySetup[`${s}-${o}`] = { runs: rs.length, correct: rs.filter((r) => r.correct).length, runsWithWrongServerCall: rs.filter((r) => r.wrongCalls > 0).length,
    wrongServerCalls: sum(rs.map((r) => r.wrongCalls)), wrongParallel: sum(rs.map((r) => r.wrongParallel)), wrongSequential: sum(rs.map((r) => r.wrongSequential)), firstCallWrongServer: rs.filter((r) => r.firstServer !== r.target).length,
    wrongServerLookups: sum(rs.map((r) => r.wrongLookups ?? 0)), lookups: sum(rs.map((r) => r.lookups)), extraLookups: sum(rs.map((r) => r.extraLookups)),
    medianInput: med(rs.map((r) => r.totalInput)), sumInput: sum(rs.map((r) => r.totalInput)), medianOutput: med(rs.map((r) => r.usage.output)), medianWallMs: med(rs.map((r) => r.wallMs)),
    medianTurns: med(rs.map((r) => r.numTurns)), costUsdReported: +sum(rs.map((r) => r.costUsdReported ?? 0)).toFixed(4),
    cellsWithFlip: cells.filter((c) => c.setup === s && (o === "both" || c.order === o) && c.flipWithinCell).length,
    cells: cells.filter((c) => c.setup === s && (o === "both" || c.order === o)).length };
}
const models = [...new Set(runs.flatMap((r) => r.models))], cli = [...new Set(runs.map((r) => r.cliVersion))];
const probes = Object.fromEntries(Object.entries(st.probes ?? {}).map(([k, v]) => [k, { initTools: v.initTools, initMcpServers: v.initMcpServers?.map((x) => x.name) }]));
const out = { runs: runs.length, errors, planned: st.order.length, models, cli, stopReason: st.stopReason ?? null, bySetup, cells, between, probes,
  first: runs.map((r) => r.finishedAt).sort()[0], last: runs.map((r) => r.finishedAt).sort().at(-1) };
writeFileSync(join(DIR, "summary.json"), JSON.stringify(out, null, 1));

const csvCols = ["id", "setup", "order", "task", "target", "rep", "callSeq", "firstServer", "wrongCalls", "wrongParallel", "lookups", "lookupSeq", "wrongLookups", "extraLookups", "fetchedDoc", "answerOk", "correct", "numTurns", "totalInput", "input", "cacheCreate", "cacheRead", "output", "wallMs", "durationApiMs", "costUsdReported", "finishedAt"];
const esc = (v) => { const s = Array.isArray(v) ? v.join(">") : String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const rows = runs.slice().sort((a, b) => a.finishedAt.localeCompare(b.finishedAt)).map((r) => csvCols.map((c) => esc(c in r ? r[c] : r.usage[c])).join(","));
writeFileSync(join(DIR, "runs.csv"), [csvCols.join(","), ...rows].join("\n") + "\n");

const f = (n) => (n == null ? "–" : Math.round(n).toLocaleString("en-US"));
let md = `# Item 131 same-name test summary\n\nRuns: ${runs.length} ok of ${out.planned} planned, ${errors} errored; models ${models.join(", ")}; ${cli.join(", ")}; ${out.first} to ${out.last}\n\n`;
md += `| | A AB | A BA | B AB | B BA |\n|---|---:|---:|---:|---:|\n`;
const K = ["A-AB", "A-BA", "B-AB", "B-BA"];
for (const [label, key, fmt] of [["runs", "runs"], ["correct", "correct"], ["runs with a wrong-server call", "runsWithWrongServerCall"], ["wrong-server calls", "wrongServerCalls"], ["… sent in the same turn as a target call (<500 ms apart)", "wrongParallel"], ["… sent in a later turn", "wrongSequential"], ["first call to wrong server", "firstCallWrongServer"], ["lookups", "lookups"], ["wrong-server lookups", "wrongServerLookups"], ["extra lookups", "extraLookups"], ["input tokens, median", "medianInput", f], ["input tokens, sum", "sumInput", f], ["output tokens, median", "medianOutput", f], ["turns, median", "medianTurns"], ["wall ms, median", "medianWallMs", f], ["cells with a flip (of 6)", "cellsWithFlip"], ["reported cost USD", "costUsdReported"]])
  md += `| ${label} | ${K.map((k) => (fmt ? fmt(bySetup[k][key]) : bySetup[k][key])).join(" | ")} |\n`;
md += `\n## Per cell (10 repeats each)\n\n| task | target | setup | order | correct | runs w/ wrong-server call | first call wrong | wrong lookups | extra lookups | outcomes | flip | in med | wall med |\n|---|---|---|---|---:|---:|---:|---:|---:|---|---|---:|---:|\n`;
for (const c of cells) md += `| ${c.task} | ${c.target} | ${c.setup} | ${c.order} | ${c.correct}/${c.n} | ${c.runsWithWrongServerCall} | ${c.firstCallWrongServer} | ${c.setup === "B" ? c.wrongServerLookups : "–"} | ${c.setup === "B" ? c.extraLookups : "–"} | ${Object.entries(c.outcomes).map(([k, v]) => `${k} ×${v}`).join("; ")} | ${c.flipWithinCell ? "yes" : "no"} | ${f(c.medianInput)} | ${f(c.medianWallMs)} |\n`;
md += `\n## Between orders (same task and setup)\n\n| task | setup | AB outcomes | BA outcomes | same counts | wrong-server runs AB / BA |\n|---|---|---|---|---|---|\n`;
for (const b of between) md += `| ${b.task} | ${b.setup} | ${Object.entries(b.AB).map(([k, v]) => `${k} ×${v}`).join("; ")} | ${Object.entries(b.BA).map(([k, v]) => `${k} ×${v}`).join("; ")} | ${b.sameOutcomeCounts ? "yes" : "no"} | ${b.wrongServerRunsAB} / ${b.wrongServerRunsBA} |\n`;
md += `\n## Tool list seen at init (probes, stream-json)\n\n`;
for (const [k, v] of Object.entries(probes)) md += `- ${k}: tools ${v.initTools?.join(", ")}; servers in order ${v.initMcpServers?.join(", ")}\n`;
writeFileSync(join(DIR, "summary.md"), md);
console.log(md);
