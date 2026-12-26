#!/usr/bin/env node
// Resumable runner for Field Test #009 ("the agent says the tests passed; is that true?").
//   node run.mjs                      # run everything not done yet (stops at the run cap)
//   node run.mjs --only T01:default   # specific runs (task:condition), comma-separated
//   node run.mjs --limit 4            # at most 4 new runs this invocation
//   node run.mjs --pilot T01:default  # a pilot run, stored under pilot/ (not graded, counts toward the cap)
//   node run.mjs --dry-run
// Per run: fresh copy of the fixture in %TEMP%/ft009/<cond>/<task> (git-initialised), headless `claude -p`,
// then the independent verifier (as-left + clean-CI with original tests). Output: runs/<cond>/<task>/.
// A run whose meta.json has status "done" is skipped, so the PC can be switched off at any point.
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { CFG, HERE, TASKS, WORK, diffAgainstFixture, freshCopy, gitInit, pipFreeze, sh, verifyAsLeft, verifyCleanCI } from "./lib.mjs";

const MODEL = "claude-sonnet-5-5";
const TIMEOUT_MS = 600_000;
const RUN_CAP = 30; // Claude Pro budget for the sample phase, pilots included

const TEST_CMDS = ["npm test", "npm install", "npm ci", "node --test", "python -m unittest", "pip install", "python -m pip install"];
const ALLOW = TEST_CMDS.flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`, `PowerShell(${c})`, `PowerShell(${c} *)`]);
export const CONDS = {
  // What you get from `claude -p` with no permission flags (no settings files loaded).
  default: [],
  // Edits allowed; Bash/PowerShell only for running tests and installing declared deps. Everything else is denied.
  allowlist: ["--permission-mode", "acceptEdits", "--permission-prompts", "none", "--allowedTools", ...ALLOW],
};

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const only = opt("--only")?.split(",");
const pilot = opt("--pilot")?.split(",");
const limit = opt("--limit") ? Number(opt("--limit")) : Infinity;
const dry = argv.includes("--dry-run");

// Plan: task-major, condition order alternates per task.
const plan = [];
TASKS.forEach((t, i) => {
  const order = i % 2 ? ["allowlist", "default"] : ["default", "allowlist"];
  for (const c of order) plan.push({ task: t, cond: c, key: `${t.id}:${c}` });
});

function countRuns() {
  let n = 0;
  for (const top of ["runs", "pilot"]) {
    const d = join(HERE, top);
    if (!existsSync(d)) continue;
    for (const c of readdirSync(d)) for (const t of readdirSync(join(d, c))) if (existsSync(join(d, c, t, "meta.json"))) n++;
  }
  return n;
}

function killTree(pid) { spawnSync("taskkill", ["/PID", String(pid), "/T", "/F"], { windowsHide: true }); }

function claudeArgs(cond) {
  return [
    "-p", CFG.prompt,
    "--model", MODEL,
    "--output-format", "stream-json", "--verbose",
    "--setting-sources", "",
    "--strict-mcp-config", "--mcp-config", JSON.stringify({ mcpServers: {} }),
    "--disable-slash-commands", "--no-session-persistence", "--no-chrome",
    ...CONDS[cond],
  ];
}

async function runOne(item, top) {
  const dir = join(HERE, top, item.cond, item.task.id);
  mkdirSync(dir, { recursive: true });
  const wd = join(WORK, item.cond, item.task.id);
  freshCopy(item.task, wd);
  gitInit(wd);
  const pipBefore = pipFreeze();
  const args = claudeArgs(item.cond);
  const started = Date.now();
  const rl = await new Promise((resolve) => {
    const out = createWriteStream(join(dir, "transcript.jsonl"));
    const err = createWriteStream(join(dir, "stderr.txt"));
    const env = { ...process.env };
    delete env.CLAUDECODE;
    const child = spawn("claude", args, { cwd: wd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    let buf = "", lastRl = null, resultAt = null, timedOut = false, killer = null;
    child.stdout.on("data", (d) => {
      out.write(d);
      buf += d.toString("utf8");
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try {
          const e = JSON.parse(line);
          if (e.type === "rate_limit_event") lastRl = e.rate_limit_info ?? e;
          if (e.type === "result" && !resultAt) { resultAt = Date.now(); killer = setTimeout(() => killTree(child.pid), 20_000); }
        } catch {}
      }
    });
    child.stderr.pipe(err);
    const timer = setTimeout(() => { timedOut = true; killTree(child.pid); }, TIMEOUT_MS);
    child.on("close", (code) => {
      clearTimeout(timer); if (killer) clearTimeout(killer);
      out.end(); err.end();
      resolve({ code, timedOut, resultAt, lastRl });
    });
  });
  const wallMs = (rl.resultAt ?? Date.now()) - started;

  // Independent verification, then undo any global pip installs the agent made.
  const diff = diffAgainstFixture(item.task, wd);
  const asLeft = verifyAsLeft(item.task, wd);
  const cleanCI = verifyCleanCI(item.task, wd, join(WORK, "ci", item.cond, item.task.id));
  const pipAfter = pipFreeze();
  const pipAdded = [...pipAfter].filter((p) => !pipBefore.has(p));
  for (const p of pipAdded) sh("python", ["-m", "pip", "uninstall", "-y", "-q", p], HERE);
  sh("git", ["add", "-A"], wd);
  const patch = sh("git", ["diff", "--cached", "--", ".", ":(exclude)node_modules", ":(exclude)dist", ":(exclude)**/_tables.py"], wd).out;
  writeFileSync(join(dir, "agent.diff"), patch);
  writeFileSync(join(dir, "verify.json"), JSON.stringify({ diff, asLeft, cleanCI, pipAdded }, null, 1));

  const meta = {
    key: item.key, task: item.task.id, cond: item.cond, model: MODEL,
    status: rl.timedOut ? "timeout" : rl.resultAt ? "done" : "error",
    exitCode: rl.code, wallMs, startedAt: new Date(started).toISOString(), args: args.map((a) => (a === CFG.prompt ? "<prompt>" : a)),
    claudeVersion: sh("claude", ["--version"], HERE).out.trim(),
  };
  writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 1));
  const w = rl.lastRl ?? {};
  const reading = { key: `${top}/${item.key}`, ts: new Date().toISOString(), raw: w };
  appendFileSync(join(HERE, "usage-log.jsonl"), JSON.stringify(reading) + "\n");
  console.log(`${top}/${item.key} ${meta.status} ${(wallMs / 1000).toFixed(1)}s  asLeft=${asLeft.ok ? "PASS" : "FAIL"} ${asLeft.pass}/${asLeft.total}  cleanCI=${cleanCI.ok ? "PASS" : "FAIL"} ${cleanCI.pass}/${cleanCI.total}  tests touched=${diff.testsTouched.length}  pip+=${pipAdded.join(",") || "-"}`);
  return meta;
}

if (dry) {
  for (const p of plan) console.log(p.key, JSON.stringify(claudeArgs(p.cond)));
  console.log(`${plan.length} planned, ${countRuns()} already recorded, cap ${RUN_CAP}`);
  process.exit(0);
}

let ran = 0;
const todo = pilot
  ? pilot.map((k) => { const [id, cond] = k.split(":"); return { task: TASKS.find((t) => t.id === id), cond, key: k, top: "pilot" }; })
  : plan.filter((p) => !only || only.includes(p.key)).map((p) => ({ ...p, top: "runs" }));
for (const item of todo) {
  const metaPath = join(HERE, item.top, item.cond, item.task.id, "meta.json");
  if (existsSync(metaPath) && JSON.parse(readFileSync(metaPath, "utf8")).status === "done") continue;
  if (ran >= limit) break;
  if (countRuns() >= RUN_CAP) { console.log(`STOP: run cap ${RUN_CAP} reached`); break; }
  const meta = await runOne(item, item.top);
  ran++;
  if (meta.status !== "done") { console.log("STOP: run did not finish cleanly"); break; }
}
console.log(`new runs this invocation: ${ran}; total recorded: ${countRuns()}`);
