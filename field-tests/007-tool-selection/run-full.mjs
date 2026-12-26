#!/usr/bin/env node
// Resumable runner for the Field Test #007 full run (owner-approved 2026-12-26).
//   node field-tests/007-tool-selection/run-full.mjs              # run what is not done yet, in priority order
//   node field-tests/007-tool-selection/run-full.mjs --limit 5    # at most 5 new runs
//   node field-tests/007-tool-selection/run-full.mjs --dry-run    # print the plan
// Each run: runs-full/<variant>/<set>/<task>/r<rep>/{transcript.jsonl, stub-calls.jsonl, stderr.txt, meta.json, mcp-config.json}.
// Runs with meta.json status "done" are skipped, so stopping (or switching the PC off) loses at most the run in flight.
//
// Usage guard (Claude Pro plan limits, read from each run's rate_limit_event):
//   stop when the 5-hour window is >= +14 points above its first reading in that window,
//   or the 7-day window is >= +3 points above the first reading of this whole full run, or a run fails.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, createWriteStream, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "runs-full");
const MODEL = "claude-sonnet-5-5";
const TIMEOUT_MS = 300_000;
const REPS = 3;
const LIMIT_5H = 0.14;
const LIMIT_7D = 0.03;

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const limit = opt("--limit") ? Number(opt("--limit")) : Infinity;
const dry = argv.includes("--dry-run");

const tools = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8")).tools;
const tasks = JSON.parse(readFileSync(join(HERE, "tasks.json"), "utf8")).tasks;
const byFam = (f) => tasks.filter((t) => t.id[0] === f);

// Priority order. Within each phase, rep-major so a stop leaves balanced cells.
const phases = [
  // 1. price ablation on the domain tasks, with its base controls, plus the 100-tool base cell
  { tasks: byFam("C"), cells: [["base", 3], ["base", 10], ["base", 30], ["noprice", 3], ["noprice", 10], ["noprice", 30], ["swapped", 10], ["swapped", 30], ["base", 100]] },
  // 2. the 100-tool set for the other task families
  { tasks: [...byFam("A"), ...byFam("B")], cells: [["base", 100]] },
  // 3. 3 reps of 3/10/30 for the other families (realistic search results this time)
  { tasks: [...byFam("A"), ...byFam("B")], cells: [["base", 3], ["base", 10], ["base", 30]] },
];
const plan = [];
for (const ph of phases) for (let rep = 1; rep <= REPS; rep++) for (const t of ph.tasks) for (const [variant, set] of ph.cells) {
  plan.push({ task: t, variant, set, rep, key: `${variant}:${set}:${t.id}:r${rep}` });
}

function mcpConfig(set, variant, logFile) {
  const servers = {};
  for (const t of tools.filter((x) => x.firstSet <= set)) {
    servers[t.server] = { type: "stdio", command: process.execPath, args: [join(HERE, "stub-server.mjs"), t.server, String(set), logFile, variant] };
  }
  return { mcpServers: servers };
}

function lastRateLimit(transcriptPath) {
  let info = null;
  for (const l of readFileSync(transcriptPath, "utf8").split("\n")) {
    if (!l.includes("rate_limit_event")) continue;
    try { const e = JSON.parse(l); if (e.type === "rate_limit_event") info = e.rate_limit_info; } catch {}
  }
  return info;
}

function runOne(item) {
  const dir = join(OUT, item.variant, String(item.set), item.task.id, `r${item.rep}`);
  mkdirSync(dir, { recursive: true });
  const logFile = join(dir, "stub-calls.jsonl");
  const transcript = join(dir, "transcript.jsonl");
  for (const f of [logFile, transcript, join(dir, "stderr.txt")]) if (existsSync(f)) rmSync(f);
  const cfgPath = join(dir, "mcp-config.json");
  const cfg = mcpConfig(item.set, item.variant, logFile);
  writeFileSync(cfgPath, JSON.stringify(cfg, null, 1));
  const servers = Object.keys(cfg.mcpServers);
  const args = [
    "-p", item.task.prompt,
    "--model", MODEL,
    "--output-format", "stream-json", "--verbose",
    "--mcp-config", cfgPath, "--strict-mcp-config",
    "--setting-sources", "",
    "--tools", "",
    "--allowedTools", servers.map((s) => `mcp__${s}`).join(","),
    "--permission-prompts", "none",
    "--disable-slash-commands",
    "--no-session-persistence",
    "--no-chrome",
  ];
  const cwd = join(tmpdir(), "ft007-cwd");
  mkdirSync(cwd, { recursive: true });
  return new Promise((resolve) => {
    const started = Date.now();
    const out = createWriteStream(transcript);
    const err = createWriteStream(join(dir, "stderr.txt"));
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.pipe(out);
    child.stderr.pipe(err);
    let timedOut = false;
    let resultAt = null;
    let hungAfterResult = false;
    // On Windows, child.kill() does not reliably end claude.exe plus its stdio MCP children: kill the whole tree.
    const killTree = () => { try { spawn("taskkill", ["/PID", String(child.pid), "/T", "/F"], { windowsHide: true }); } catch {} };
    let buf = "";
    child.stdout.on("data", (d) => {
      if (resultAt) return;
      buf += d.toString();
      if (/"type":"result"/.test(buf)) {
        resultAt = Date.now();
        // the answer is complete; give the CLI 20 s to shut its MCP servers down, then end it
        setTimeout(() => { if (child.exitCode === null) { hungAfterResult = true; killTree(); } }, 20_000);
      } else if (buf.length > 1e6) buf = buf.slice(-2000);
    });
    const timer = setTimeout(() => { if (!resultAt) { timedOut = true; killTree(); } }, TIMEOUT_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      out.end(() => {
        const meta = {
          key: item.key, task: item.task.id, variant: item.variant, set: item.set, rep: item.rep, model: MODEL,
          status: timedOut ? "timeout" : resultAt ? "done" : code === 0 ? "done" : "error",
          exitCode: code, wallMs: Date.now() - started, wallMsToResult: resultAt ? resultAt - started : null,
          hungAfterResult, startedAt: new Date(started).toISOString(), args,
        };
        writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 1));
        resolve({ meta, rl: existsSync(transcript) ? lastRateLimit(transcript) : null });
      });
    });
  });
}

if (dry) { plan.forEach((p) => console.log(p.key)); console.log(plan.length, "runs planned"); process.exit(0); }

const usageLog = join(HERE, "usage-log.jsonl");
const readings = existsSync(usageLog) ? readFileSync(usageLog, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
let ran = 0;
for (const item of plan) {
  const metaPath = join(OUT, item.variant, String(item.set), item.task.id, `r${item.rep}`, "meta.json");
  if (existsSync(metaPath) && JSON.parse(readFileSync(metaPath, "utf8")).status === "done") continue;
  if (ran >= limit) break;
  const { meta, rl } = await runOne(item);
  ran++;
  const w = rl?.unifiedWindows || {};
  const r = { key: item.key, ts: new Date().toISOString(), status: rl?.status ?? null,
    five_hour: w.five_hour?.utilization ?? null, five_hour_resetsAt: w.five_hour?.resetsAt ?? null,
    seven_day: w.seven_day?.utilization ?? null, seven_day_resetsAt: w.seven_day?.resetsAt ?? null };
  appendFileSync(usageLog, JSON.stringify(r) + "\n");
  readings.push(r);
  const first7 = readings.find((x) => x.seven_day != null);
  const first5 = readings.find((x) => x.five_hour != null && x.five_hour_resetsAt === r.five_hour_resetsAt);
  const d5 = r.five_hour != null && first5 ? r.five_hour - first5.five_hour : 0;
  const d7 = r.seven_day != null && first7 ? r.seven_day - first7.seven_day : 0;
  console.log(`${item.key} ${meta.status} ${(meta.wallMs / 1000).toFixed(1)}s  5h=${r.five_hour} (+${d5.toFixed(2)})  7d=${r.seven_day} (+${d7.toFixed(2)})`);
  if (meta.status !== "done") { console.log("STOP: run did not finish cleanly"); break; }
  if (d5 >= LIMIT_5H - 1e-9) { console.log("STOP: 5-hour window budget reached"); break; }
  if (d7 >= LIMIT_7D - 1e-9) { console.log("STOP: 7-day window budget reached"); break; }
}
console.log(`new runs this invocation: ${ran}`);
