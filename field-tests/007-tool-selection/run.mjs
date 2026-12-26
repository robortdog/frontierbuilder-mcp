#!/usr/bin/env node
// Resumable runner for Field Test #007.
//   node field-tests/007-tool-selection/run.mjs                 # run everything not done yet
//   node field-tests/007-tool-selection/run.mjs --only A1:3     # one run (task:set), repeatable, comma-separated
//   node field-tests/007-tool-selection/run.mjs --limit 5       # at most 5 new runs this time
//   node field-tests/007-tool-selection/run.mjs --dry-run       # print plan + command, run nothing
// Each run writes runs/<set>/<task>/{transcript.jsonl, stub-calls.jsonl, stderr.txt, meta.json}.
// A run with meta.json status "done" is skipped, so it is safe to stop and restart at any time.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, createWriteStream } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const MODEL = "claude-sonnet-5-5";
const TIMEOUT_MS = 240_000;
const SETS = [3, 10, 30];

const argv = process.argv.slice(2);
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const only = opt("--only")?.split(",");
const limit = opt("--limit") ? Number(opt("--limit")) : Infinity;
const dry = argv.includes("--dry-run");

const tools = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8")).tools;
const tasks = JSON.parse(readFileSync(join(HERE, "tasks.json"), "utf8")).tasks;

// Plan: task-major; within a task the set order rotates so no size always runs first (cache warmth).
const plan = [];
tasks.forEach((t, i) => {
  const order = [...SETS.slice(i % 3), ...SETS.slice(0, i % 3)];
  for (const s of order) plan.push({ task: t, set: s, key: `${t.id}:${s}` });
});

function mcpConfig(set, logFile) {
  const servers = {};
  for (const t of tools.filter((x) => x.firstSet <= set)) {
    servers[t.server] = { type: "stdio", command: process.execPath, args: [join(HERE, "stub-server.mjs"), t.server, String(set), logFile] };
  }
  return { mcpServers: servers };
}

function runOne(item) {
  const dir = join(HERE, "runs", String(item.set), item.task.id);
  mkdirSync(dir, { recursive: true });
  const logFile = join(dir, "stub-calls.jsonl");
  const transcript = join(dir, "transcript.jsonl");
  for (const f of [logFile, transcript, join(dir, "stderr.txt")]) if (existsSync(f)) rmSync(f);
  const cfgPath = join(dir, "mcp-config.json");
  const cfg = mcpConfig(item.set, logFile);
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
  if (dry) { console.log(item.key, JSON.stringify(args)); return Promise.resolve(); }

  return new Promise((resolve) => {
    const started = Date.now();
    const out = createWriteStream(transcript);
    const err = createWriteStream(join(dir, "stderr.txt"));
    const env = { ...process.env };
    delete env.CLAUDECODE; // we are launched from inside a Claude Code session; the child must not think it is nested
    const child = spawn("claude", args, { cwd, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    child.stdout.pipe(out);
    child.stderr.pipe(err);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, TIMEOUT_MS);
    child.on("close", (code) => {
      clearTimeout(timer);
      const wallMs = Date.now() - started;
      const meta = {
        key: item.key, task: item.task.id, set: item.set, model: MODEL,
        status: timedOut ? "timeout" : code === 0 ? "done" : "error",
        exitCode: code, wallMs, startedAt: new Date(started).toISOString(), args,
        claudeVersion: process.env.FT007_CLAUDE_VERSION || null,
      };
      writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 1));
      console.log(`${item.key} ${meta.status} ${(wallMs / 1000).toFixed(1)}s`);
      resolve(meta);
    });
  });
}

let ran = 0;
for (const item of plan) {
  if (only && !only.includes(item.key)) continue;
  const metaPath = join(HERE, "runs", String(item.set), item.task.id, "meta.json");
  if (existsSync(metaPath) && JSON.parse(readFileSync(metaPath, "utf8")).status === "done") continue;
  if (ran >= limit) break;
  await runOne(item);
  ran++;
}
console.log(`new runs this invocation: ${ran}`);
