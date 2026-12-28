#!/usr/bin/env node
/**
 * Field Test #010 runner. Resumable: state.json is rewritten after every run; done runs are skipped.
 *   node audit/scripts/lookup-cost/run.mjs dry <A|B|N> <taskId>   (dry run, max 5; N = no MCP servers = harness baseline)
 *   node audit/scripts/lookup-cost/run.mjs all [--stop-at <ISO UTC>]
 * Runs headless Claude Code against the local stub servers only (--strict-mcp-config, no built-in tools).
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const DIR = resolve("audit/results/2026-12-28/lookup-cost");
const RUNS = join(DIR, "runs");
const STUB = resolve("audit/scripts/lookup-cost/stub-server.mjs");
const STATE = join(DIR, "state.json");
const MODEL = "sonnet";
const MAX_RUNS = 40, MAX_DRY = 5, MAX_TURNS = 25;
const KEYS = ["sap", "luvis", "pipeworx", "rasero", "sniff", "curity", "deals", "shopper", "detran", "focxle"];
const SYSTEM = "You are an agent connected to MCP tools in a test harness. Every tool returns a stub result that only confirms the call succeeded; it contains no real data, and that is expected. Complete the user's request by calling the right tool(s) with sensible arguments, one call per needed step. Do not ask the user questions. When done, reply in one or two sentences naming the tools you used.";
const CLI_VERSION = spawnSync("claude", ["--version"], { encoding: "utf8" }).stdout.trim();
const tasks = JSON.parse(readFileSync(join(DIR, "tasks.json"), "utf8")).tasks;
mkdirSync(RUNS, { recursive: true });
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { model: MODEL, runs: {}, dry: {}, order: [] };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 1));

function mcpConfig(setup, logPath) {
  const env = { FT010_LOG: logPath };
  const servers = setup === "N" ? {} : setup === "A"
    ? Object.fromEntries(KEYS.map((k) => [k, { type: "stdio", command: process.execPath, args: [STUB, "full", k], env }]))
    : { catalog: { type: "stdio", command: process.execPath, args: [STUB, "names"], env } };
  return { mcpServers: servers };
}

function score(task, calls) {
  const req = task.required, ok = new Set([...req.flat(), ...task.allowed]);
  const picks = calls.filter((c) => c.kind === "call").map((c) => c.tool);
  const covered = req.map((g) => g.some((n) => picks.includes(n)));
  const wrong = picks.filter((p) => !ok.has(p));
  return { picks, correct: covered.every(Boolean), groupsCovered: covered.filter(Boolean).length, groups: req.length, wrongPicks: wrong };
}

function runOne(id, setup, task) {
  const logPath = join(RUNS, `${id}.calls.jsonl`);
  if (existsSync(logPath)) rmSync(logPath);
  const cfgPath = join(RUNS, `${id}.mcp.json`);
  writeFileSync(cfgPath, JSON.stringify(mcpConfig(setup, logPath), null, 1));
  const allowed = setup === "A" ? KEYS.map((k) => `mcp__${k}`) : setup === "N" ? ["none"] : ["mcp__catalog"];
  const cwd = join(tmpdir(), "ft010-empty"); mkdirSync(cwd, { recursive: true });
  const args = ["-p", task.prompt, "--output-format", "json", "--model", MODEL, "--strict-mcp-config", "--mcp-config", cfgPath,
    "--tools", "", "--allowedTools", ...allowed, "--system-prompt", SYSTEM, "--no-session-persistence", "--max-turns", String(MAX_TURNS), "--setting-sources", ""];
  const t0 = Date.now();
  const r = spawnSync("claude", args, { cwd, encoding: "utf8", timeout: 600_000, env: { ...process.env, ENABLE_TOOL_SEARCH: "false" }, maxBuffer: 64 << 20 });
  const wallMs = Date.now() - t0;
  writeFileSync(join(RUNS, `${id}.out.json`), r.stdout ?? "");
  if (r.stderr) writeFileSync(join(RUNS, `${id}.err.txt`), r.stderr);
  let j = null; try { j = JSON.parse(r.stdout); } catch {}
  const calls = existsSync(logPath) ? readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const u = j?.usage ?? {};
  const rec = {
    id, setup, task: task.id, kind: task.kind, wallMs, exit: r.status, isError: j?.is_error ?? true, subtype: j?.subtype,
    models: j?.modelUsage ? Object.keys(j.modelUsage) : [], modelUsage: j?.modelUsage ? Object.fromEntries(Object.entries(j.modelUsage).map(([k, v]) => [k, { input: v.inputTokens, output: v.outputTokens, cacheRead: v.cacheReadInputTokens, cacheCreate: v.cacheCreationInputTokens }])) : null, cliVersion: CLI_VERSION, numTurns: j?.num_turns, durationApiMs: j?.duration_api_ms, costUsdReported: j?.total_cost_usd,
    usage: { input: u.input_tokens, cacheCreate: u.cache_creation_input_tokens, cacheRead: u.cache_read_input_tokens, output: u.output_tokens },
    totalInput: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    lookups: calls.filter((c) => c.kind === "lookup").length, lookupNames: calls.filter((c) => c.kind === "lookup").map((c) => c.tool),
    ...score(task, calls), result: (j?.result ?? "").slice(0, 400), finishedAt: new Date().toISOString(),
  };
  return rec;
}

const [cmd, a1, a2, a3, a4] = process.argv.slice(2);
if (cmd === "dry") {
  const n = Object.keys(state.dry).length;
  if (n >= MAX_DRY) { console.log("dry-run cap reached"); process.exit(1); }
  const task = tasks.find((t) => t.id === a2);
  const id = `dry${n + 1}-${a2}-${a1}`;
  const rec = runOne(id, a1, task); state.dry[id] = rec; save(); console.log(JSON.stringify(rec, null, 1));
} else if (cmd === "all") {
  const stopAt = a1 === "--stop-at" ? Date.parse(a2) : Infinity;
  const plan = tasks.flatMap((t, i) => (i % 2 ? ["B", "A"] : ["A", "B"]).map((s) => ({ id: `${t.id}-${s}`, setup: s, task: t })));
  state.order = plan.map((p) => p.id);
  for (const p of plan) {
    if (state.runs[p.id] && !state.runs[p.id].isError) continue;
    const done = Object.keys(state.runs).length;
    if (done >= MAX_RUNS && !state.runs[p.id]) { console.log("run cap reached"); break; }
    if (Date.now() > stopAt) { state.stoppedAt = new Date().toISOString(); state.stopReason = "time cutoff"; save(); console.log("time cutoff, stopping cleanly"); break; }
    const rec = runOne(p.id, p.setup, p.task);
    state.runs[p.id] = rec; state.updated = new Date().toISOString(); save();
    console.log(`${p.id} turns=${rec.numTurns} in=${rec.totalInput} out=${rec.usage.output} lookups=${rec.lookups} correct=${rec.correct} wrong=${rec.wrongPicks.length} ${rec.wallMs}ms ${rec.isError ? "ERROR " + rec.subtype : ""}`);
    if (rec.isError && /limit|quota|usage/i.test(rec.result + (rec.subtype ?? ""))) { state.stopReason = "quota/limit: " + rec.result.slice(0, 200); save(); console.log("quota hit, stopping"); break; }
  }
  console.log("runs done:", Object.keys(state.runs).length);
}
