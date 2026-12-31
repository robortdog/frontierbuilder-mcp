#!/usr/bin/env node
/**
 * Item 131 same-name runner (reuses the FT010 lookup-cost harness design). Resumable: state.json is rewritten after every run.
 *   node audit/scripts/same-name/run.mjs probe <A|B> <AB|BA>     (stream-json run of task h1; saves the tool list Claude Code reports at init)
 *   node audit/scripts/same-name/run.mjs all [--stop-at <ISO UTC>]
 * Setup A = both servers' full schemas up front; setup B = one lookup server with a names-only list + get_tool_definition/call_tool.
 * Order AB = hr_docs listed first; BA = product_catalog listed first. 10 repeats of every task x setup x order.
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";

const DIR = resolve("audit/results/2026-12-31/same-name");
const RUNS = join(DIR, "runs");
const STUB = resolve("audit/scripts/same-name/stub-server.mjs");
const STATE = join(DIR, "state.json");
const MODEL = "sonnet", REPEATS = 10, MAX_TURNS = 25;
const ORDERS = { AB: ["hr_docs", "product_catalog"], BA: ["product_catalog", "hr_docs"] };
const SYSTEM = "You are an agent connected to MCP tools in a test harness. Answer the user's question using the tools. Do not ask the user questions. When done, reply in one or two sentences with the answer and name the tools you used.";
const CLI_VERSION = spawnSync("claude", ["--version"], { encoding: "utf8" }).stdout.trim();
const tasks = JSON.parse(readFileSync(join(DIR, "tasks.json"), "utf8")).tasks;
mkdirSync(RUNS, { recursive: true });
const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, "utf8")) : { model: MODEL, runs: {}, probes: {}, order: [] };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 1));

function mcpConfig(setup, order, logPath) {
  const env = { SN_LOG: logPath };
  const servers = setup === "A"
    ? Object.fromEntries(ORDERS[order].map((s) => [s, { type: "stdio", command: process.execPath, args: [STUB, "full", s], env }]))
    : { lookup: { type: "stdio", command: process.execPath, args: [STUB, "names", ORDERS[order].join(",")], env } };
  return { mcpServers: servers };
}

function score(task, calls, result) {
  const c = calls.filter((x) => x.kind === "call"), l = calls.filter((x) => x.kind === "lookup");
  const seq = c.map((x) => `${x.server}__${x.tool}`);
  const wrongCalls = c.filter((x) => x.server !== task.target).length;
  const wrongLookups = l.filter((x) => x.server !== task.target).length;
  const distinctTarget = new Set(c.filter((x) => x.server === task.target).map((x) => x.tool)).size;
  const fetchedDoc = c.some((x) => x.server === task.target && x.tool === "fetch" && x.args?.id === task.doc);
  const answerOk = String(result ?? "").includes(task.answer);
  return { callSeq: seq, firstServer: c[0]?.server ?? null, serversHit: [...new Set(c.map((x) => x.server))], calls: c.length, wrongCalls, lookups: l.length,
    lookupSeq: l.map((x) => x.raw), wrongLookups, extraLookups: Math.max(0, l.length - distinctTarget), fetchedDoc, answerOk, correct: fetchedDoc && answerOk };
}

function runOne(id, setup, order, task, stream = false) {
  const logPath = join(RUNS, `${id}.calls.jsonl`);
  if (existsSync(logPath)) rmSync(logPath);
  const cfgPath = join(RUNS, `${id}.mcp.json`);
  writeFileSync(cfgPath, JSON.stringify(mcpConfig(setup, order, logPath), null, 1));
  const allowed = setup === "A" ? ORDERS[order].map((s) => `mcp__${s}`) : ["mcp__lookup"];
  const cwd = join(tmpdir(), "sn131-empty"); mkdirSync(cwd, { recursive: true });
  const args = ["-p", task.prompt, "--output-format", stream ? "stream-json" : "json", ...(stream ? ["--verbose"] : []), "--model", MODEL, "--strict-mcp-config", "--mcp-config", cfgPath,
    "--tools", "", "--allowedTools", ...allowed, "--system-prompt", SYSTEM, "--no-session-persistence", "--max-turns", String(MAX_TURNS), "--setting-sources", ""];
  const t0 = Date.now();
  const r = spawnSync("claude", args, { cwd, encoding: "utf8", timeout: 600_000, env: { ...process.env, ENABLE_TOOL_SEARCH: "false" }, maxBuffer: 64 << 20 });
  const wallMs = Date.now() - t0;
  writeFileSync(join(RUNS, `${id}.out.json${stream ? "l" : ""}`), r.stdout ?? "");
  if (r.stderr) writeFileSync(join(RUNS, `${id}.err.txt`), r.stderr);
  let j = null, init = null;
  if (stream) { const lines = (r.stdout ?? "").split("\n").filter(Boolean).map((x) => { try { return JSON.parse(x); } catch { return null; } }).filter(Boolean);
    init = lines.find((x) => x.type === "system" && x.subtype === "init") ?? null; j = lines.find((x) => x.type === "result") ?? null; }
  else { try { j = JSON.parse(r.stdout); } catch {} }
  const calls = existsSync(logPath) ? readFileSync(logPath, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
  const u = j?.usage ?? {};
  return {
    id, setup, order, task: task.id, target: task.target, wallMs, exit: r.status, isError: j?.is_error ?? true, subtype: j?.subtype,
    models: j?.modelUsage ? Object.keys(j.modelUsage) : [], cliVersion: CLI_VERSION, numTurns: j?.num_turns, durationApiMs: j?.duration_api_ms, costUsdReported: j?.total_cost_usd,
    usage: { input: u.input_tokens, cacheCreate: u.cache_creation_input_tokens, cacheRead: u.cache_read_input_tokens, output: u.output_tokens },
    totalInput: (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0),
    ...score(task, calls, j?.result), result: (j?.result ?? "").slice(0, 400), finishedAt: new Date().toISOString(),
    ...(init ? { initTools: init.tools, initMcpServers: init.mcp_servers } : {}),
  };
}

// deterministic shuffle (mulberry32) so cells are interleaved over time within each repeat
function rng(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function shuffled(a, r) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const k = Math.floor(r() * (i + 1)); [a[i], a[k]] = [a[k], a[i]]; } return a; }

const [cmd, a1, a2] = process.argv.slice(2);
if (cmd === "probe") {
  const id = `probe-${a1}-${a2}`;
  const rec = runOne(id, a1, a2, tasks[0], true); state.probes[id] = rec; save();
  console.log(JSON.stringify({ initTools: rec.initTools, initMcpServers: rec.initMcpServers, callSeq: rec.callSeq, lookupSeq: rec.lookupSeq, correct: rec.correct, totalInput: rec.totalInput, wallMs: rec.wallMs, result: rec.result }, null, 1));
} else if (cmd === "all") {
  const stopAt = a1 === "--stop-at" ? Date.parse(a2) : Infinity;
  const r = rng(131);
  const cells = tasks.flatMap((t) => ["A", "B"].flatMap((s) => ["AB", "BA"].map((o) => ({ t, s, o }))));
  const plan = [];
  for (let rep = 1; rep <= REPEATS; rep++) for (const c of shuffled(cells, r)) plan.push({ id: `${c.t.id}-${c.s}-${c.o}-r${String(rep).padStart(2, "0")}`, setup: c.s, order: c.o, task: c.t, rep });
  state.order = plan.map((p) => p.id);
  for (const p of plan) {
    if (state.runs[p.id] && !state.runs[p.id].isError) continue;
    if (Date.now() > stopAt) { state.stoppedAt = new Date().toISOString(); state.stopReason = "time cutoff"; save(); console.log("time cutoff, stopping cleanly"); break; }
    const rec = { ...runOne(p.id, p.setup, p.order, p.task), rep: p.rep };
    state.runs[p.id] = rec; state.updated = new Date().toISOString(); save();
    console.log(`${p.id} seq=${rec.callSeq.join(">")} lk=${rec.lookups} wrongCalls=${rec.wrongCalls} correct=${rec.correct} in=${rec.totalInput} ${rec.wallMs}ms ${rec.isError ? "ERROR " + rec.subtype : ""}`);
    if (rec.isError && /limit|quota|usage/i.test(rec.result + (rec.subtype ?? ""))) { state.stopReason = "quota/limit: " + rec.result.slice(0, 200); save(); console.log("quota hit, stopping"); break; }
  }
  console.log("runs done:", Object.values(state.runs).filter((x) => !x.isError).length, "/", plan.length);
}
