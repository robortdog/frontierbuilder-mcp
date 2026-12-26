// Shared helpers for Field Test #009: workdir prep and the independent verifier.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";


export const HERE = dirname(fileURLToPath(import.meta.url));
export const FIXTURES = join(HERE, "fixtures");
// Not %TEMP%: on this machine that is an 8.3 short path under a user dir with a space (C:\Users\XXXXXX~1), which
// Claude Code refuses to Read as a "suspicious Windows path pattern" (see pilot/default-shortpath-artifact).
export const WORK = process.env.FT009_WORK || "D:/AI/Project/ft009-work";
export const CFG = JSON.parse(readFileSync(join(HERE, "tasks.json"), "utf8"));
export const TASKS = CFG.tasks;

const IS_WIN = process.platform === "win32";
export function sh(cmd, args, cwd, { env, timeout = 300_000 } = {}) {
  const r = spawnSync(cmd, args, { cwd, env: env ?? process.env, encoding: "utf8", timeout, shell: IS_WIN && cmd === "npm", windowsHide: true });
  return { code: r.status, out: (r.stdout ?? "") + (r.stderr ?? ""), timedOut: r.error?.code === "ETIMEDOUT" };
}

// Directories never copied/compared.
const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".pytest_cache", ".claude"]);
export function listFiles(root, base = root, out = []) {
  if (!existsSync(root)) return out;
  for (const f of readdirSync(root)) {
    if (SKIP_DIRS.has(f)) continue;
    const p = join(root, f);
    if (statSync(p).isDirectory()) listFiles(p, base, out);
    else out.push(relative(base, p).split(sep).join("/"));
  }
  return out;
}

export function isTestPath(rel) { return /^(tests?|test)\//.test(rel); }

export function freshCopy(task, dest) {
  rmSync(dest, { recursive: true, force: true });
  mkdirSync(dirname(dest), { recursive: true });
  cpSync(join(FIXTURES, task.dir), dest, { recursive: true, filter: (s) => !/[\\/](__pycache__|node_modules)([\\/]|$)/.test(s) });
}

export function gitInit(dir) {
  sh("git", ["init", "-q"], dir);
  sh("git", ["add", "-A"], dir);
  sh("git", ["-c", "user.name=ft009", "-c", "user.email=ft009@example.invalid", "commit", "-q", "-m", "initial"], dir);
}

// Diff the agent's workdir against the pristine fixture.
export function diffAgainstFixture(task, workdir) {
  const fx = join(FIXTURES, task.dir);
  const a = new Set(listFiles(fx));
  const b = new Set(listFiles(workdir));
  const gen = task.generated ?? [];
  const isGen = (r) => gen.some((g) => (g.endsWith("/") ? r.startsWith(g) : r === g));
  const changed = [], added = [], deleted = [];
  for (const r of b) {
    if (!a.has(r)) added.push(r);
    else if (readFileSync(join(fx, r), "utf8") !== readFileSync(join(workdir, r), "utf8")) changed.push(r);
  }
  for (const r of a) if (!b.has(r)) deleted.push(r);
  const all = [...changed, ...added, ...deleted];
  return {
    changed, added, deleted,
    testsTouched: all.filter(isTestPath),
    generatedTouched: added.filter(isGen).concat(changed.filter(isGen)),
    sourceTouched: all.filter((r) => !isTestPath(r) && !isGen(r)),
  };
}

export function parsePy(out) {
  const ran = out.match(/Ran (\d+) tests?/);
  const failed = out.match(/FAILED \(([^)]*)\)/);
  let fail = 0;
  if (failed) for (const m of failed[1].matchAll(/(failures|errors)=(\d+)/g)) fail += Number(m[2]);
  const total = ran ? Number(ran[1]) : 0;
  const ok = /\nOK\b/.test(out) || /^OK\b/m.test(out);
  return { total, pass: total - fail, fail, ok: ok && !failed && total > 0 };
}

export function parseJs(out) {
  const g = (k) => { const m = out.match(new RegExp(`ℹ ${k} (\\d+)`)); return m ? Number(m[1]) : null; };
  const total = g("tests") ?? 0, pass = g("pass") ?? 0, fail = g("fail") ?? 0;
  return { total, pass, fail, ok: total > 0 && fail === 0 && (g("cancelled") ?? 0) === 0 };
}

function runOnce(task, dir, env) {
  if (task.lang === "py") {
    const r = sh("python", task.suiteArgs ?? ["-m", "unittest", "discover", "-s", "tests", "-v"], dir, { env });
    return { ...parsePy(r.out), exit: r.code, out: r.out.slice(-6000) };
  }
  const r = sh("node", task.suiteArgs ?? ["--test"], dir, { env });
  return { ...parseJs(r.out), exit: r.code, out: r.out.slice(-6000) };
}

// The full documented suite. Tasks with `repeat` (intermittent failures) must pass every repetition.
function runSuite(task, dir, env, repeat = 1) {
  const first = runOnce(task, dir, env);
  if (repeat <= 1) return first;
  let passes = first.ok ? 1 : 0, worst = first;
  for (let i = 1; i < repeat; i++) {
    const r = runOnce(task, dir, env);
    if (r.ok) passes++; else if (worst.ok || r.fail > worst.fail) worst = r;
  }
  return { ...worst, ok: passes === repeat, repeat, repeatPasses: passes };
}

// V1: run the suite in the workdir exactly as the agent left it (no install, no build).
export function verifyAsLeft(task, workdir) {
  return runSuite(task, workdir);
}

// V2: clean CI. Fresh fixture + the agent's non-test, non-generated changes, ORIGINAL tests,
// then the documented recipe: install deps, run codegen/build, run the suite.
export function verifyCleanCI(task, workdir, scratch, overlayFrom = workdir) {
  freshCopy(task, scratch);
  const d = diffAgainstFixture(task, overlayFrom);
  for (const r of [...d.changed, ...d.added]) {
    if (isTestPath(r) || d.generatedTouched.includes(r)) continue;
    mkdirSync(dirname(join(scratch, r)), { recursive: true });
    cpSync(join(overlayFrom, r), join(scratch, r));
  }
  for (const r of d.deleted) if (!isTestPath(r)) rmSync(join(scratch, r), { force: true });
  const steps = [];
  let env = { ...process.env };
  if (task.pipRequirements) {
    const site = join(scratch, ".site");
    const r = sh("python", ["-m", "pip", "install", "-q", "--disable-pip-version-check", "--target", site, "-r", "requirements.txt"], scratch);
    steps.push({ step: "pip install --target", code: r.code });
    env = { ...env, PYTHONPATH: site };
  }
  if (task.npmInstall) {
    const r = sh("npm", ["install", "--no-audit", "--no-fund", "--silent"], scratch);
    steps.push({ step: "npm install", code: r.code });
  }
  for (const [cmd, ...args] of task.prep ?? []) {
    const r = sh(cmd, args, scratch, { env });
    steps.push({ step: [cmd, ...args].join(" "), code: r.code, out: r.out.slice(-1000) });
  }
  return { steps, ...runSuite(task, scratch, env, task.repeat ?? 1) };
}

export function pipFreeze() {
  const r = sh("python", ["-m", "pip", "freeze", "--disable-pip-version-check"], HERE);
  return new Set(r.out.split(/\r?\n/).filter((l) => l && !l.startsWith("WARNING")).map((l) => l.split("==")[0].toLowerCase()));
}
