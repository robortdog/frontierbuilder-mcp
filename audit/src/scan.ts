/**
 * CLI: scan remote MCP servers from the official registry.
 *
 *   npx tsx audit/src/scan.ts [--limit N] [--out audit/results] [--url <one-url>]
 *
 * Writes audit/results/<YYYY-MM-DD>/results.json and summary.md. Read-only:
 * see probe.ts for exactly which messages are sent.
 */
import { mkdir, readFile, writeFile, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { countTokens as o200k } from "gpt-tokenizer/encoding/o200k_base";
import { analyzeTools, type McpTool, type TokenCounter } from "./checks.ts";
import { probe } from "./probe.ts";
import { fetchRegistry, selectTargets, normalizeUrl, type RegistryEntry, type Target } from "./registry.ts";
import { buildSummary, flagsFor, type ServerRecord } from "./report.ts";

const REFERENCE_URL = "https://mcp.frontierbuilder.ai/mcp";
const TOKENIZER_NAME = "o200k_base (gpt-tokenizer)";
const CONCURRENCY = 5;

const countTokens: TokenCounter = (s) => {
  try {
    return o200k(s, { disallowedSpecial: new Set() } as never);
  } catch {
    return Math.ceil(s.length / 4);
  }
};

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return u; } };

/**
 * Concurrency pool that never runs two probes against the same host at once
 * (some publishers list hundreds of URLs on one host).
 */
async function hostPool<T extends { url: string }>(items: T[], n: number, fn: (x: T) => Promise<void>): Promise<void> {
  const queue = [...items];
  const busy = new Set<string>();
  let wake: (() => void) | null = null;
  const take = (): T | undefined | null => {
    if (!queue.length) return undefined;
    const i = queue.findIndex((x) => !busy.has(hostOf(x.url)));
    return i < 0 ? null : queue.splice(i, 1)[0];
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    for (;;) {
      const it = take();
      if (it === undefined) return;
      if (it === null) { await new Promise<void>((r) => { wake = r; setTimeout(r, 200); }); continue; }
      const h = hostOf(it.url);
      busy.add(h);
      try { await fn(it); } finally { busy.delete(h); wake?.(); }
    }
  }));
}

/** Round-robin targets across hosts so one big publisher doesn't monopolise the run. */
function interleaveByHost<T extends { url: string }>(items: T[]): T[] {
  const groups = new Map<string, T[]>();
  for (const it of items) { const h = hostOf(it.url); (groups.get(h) ?? groups.set(h, []).get(h)!).push(it); }
  const lists = [...groups.values()];
  const out: T[] = [];
  for (let round = 0; out.length < items.length; round++) for (const l of lists) if (round < l.length) out.push(l[round]);
  return out;
}

/**
 * Concurrent fs.appendFile calls can interleave on large payloads (a 10 MB tools/list
 * got split by another server's line). Funnel all appends through one promise chain.
 */
let appendChain: Promise<unknown> = Promise.resolve();
function appendSerial(path: string, data: string): Promise<void> {
  const next = appendChain.then(() => appendFile(path, data));
  appendChain = next.catch(() => {});
  return next;
}

/** Raw tools/list results, kept out of git, so results can be re-scored offline (--rescore). */
let toolsCachePath = "";

function applyMetrics(rec: ServerRecord, tools: McpTool[]) {
  rec.metrics = analyzeTools(tools, { countTokens, tokenizerName: TOKENIZER_NAME });
  rec.flags = flagsFor(rec.metrics);
}

async function scanTarget(t: Target, isReference = false): Promise<ServerRecord> {
  const base = {
    name: t.name, registryId: t.registryId, version: t.version, url: t.url, transport: t.transport,
    alsoListedAs: t.alsoListedAs, isReference,
  };
  if (t.templated) return { ...base, status: "skipped", reason: "templated URL (needs user variables)", ms: 0, flags: [] };
  const p = await probe(t.url, t.transport, { timeoutMs: 10_000, retries: 1 });
  const rec: ServerRecord = {
    ...base, status: p.status, reason: p.reason, httpStatus: p.httpStatus, finalUrl: p.finalUrl, ms: p.ms,
    protocolVersion: p.protocolVersion, serverInfo: p.serverInfo ? { name: p.serverInfo.name, version: p.serverInfo.version } : undefined,
    pages: p.pages, flags: [],
  };
  if (p.status === "ok" && p.tools) {
    applyMetrics(rec, p.tools);
    if (toolsCachePath) await appendSerial(toolsCachePath, JSON.stringify({ url: t.url, tools: p.tools }) + "\n");
  }
  return rec;
}

/** Deterministic PRNG (mulberry32) for the fixed-seed sample. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const SAMPLE_SIZE = 1000;
export const SAMPLE_SEED = 20261219;

/** Fixed-seed random sample of probe-able (non-templated) targets, independent of registry order. */
function sampleTargets(targets: Target[], n = SAMPLE_SIZE, seed = SAMPLE_SEED): Target[] {
  const pool = targets.filter((t) => !t.templated).sort((a, b) => normalizeUrl(a.url).localeCompare(normalizeUrl(b.url)));
  const rnd = mulberry32(seed);
  for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
  return pool.slice(0, n);
}

const refKey = (r: { url: string; isReference?: boolean }) => (r.isReference ? "ref:" : "") + normalizeUrl(r.url);

async function readJsonl<T>(path: string): Promise<T[]> {
  if (!existsSync(path)) return [];
  const out: T[] = [];
  // A crash can leave a truncated last line; skip anything that doesn't parse.
  for (const line of (await readFile(path, "utf8")).split("\n")) if (line.trim()) { try { out.push(JSON.parse(line)); } catch {} }
  return out;
}

interface RunCtx {
  date: string;
  outDir: string;
  registryTotal: number;
  withRemotes: number;
  targetCount: number;
  log: (s: string) => void;
}

/** Re-score from the raw tool cache, then write results.json + summary.md for the given records. */
async function writeReport(ctx: RunCtx, dir: string, records: ServerRecord[], extra: Record<string, unknown> = {}) {
  const cachePath = join("audit", ".cache", `tools-${ctx.date}.jsonl`);
  const cache = new Map<string, McpTool[]>();
  for (const x of await readJsonl<{ url: string; tools: McpTool[] }>(cachePath)) cache.set(normalizeUrl(x.url), x.tools);
  for (const r of records) {
    const tools = r.status === "ok" ? cache.get(normalizeUrl(r.url)) : undefined;
    if (tools) applyMetrics(r, tools);
  }
  const progressPath = join(ctx.outDir, "progress.json");
  const runtimeSec = existsSync(progressPath) ? (JSON.parse(await readFile(progressPath, "utf8")).elapsedSec as number) : 0;
  const probed = records.filter((r) => !r.isReference).length;
  const meta = {
    date: ctx.date, runtimeSec, tokenizer: TOKENIZER_NAME, registryTotal: ctx.registryTotal, withRemotes: ctx.withRemotes,
    uniqueUrls: ctx.targetCount, probed, complete: probed >= ctx.targetCount,
    userAgent: "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)", ...extra,
  };
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "results.json"), JSON.stringify({ meta, servers: records }));
  let md = buildSummary({ date: ctx.date, runtimeSec, tokenizerName: TOKENIZER_NAME, registryTotal: ctx.registryTotal, withRemotes: ctx.withRemotes, records });
  const scope = extra.scope as string | undefined;
  const note = scope
    ? `> Scope: ${scope}. ${probed} of ${ctx.targetCount} unique remote URLs.\n`
    : meta.complete ? "" : `> **Partial results**: ${probed} of ${ctx.targetCount} unique remote URLs probed so far (scan still in progress or interrupted).\n`;
  if (note) md = md.replace(/\n\n/, `\n\n${note}\n`);
  await writeFile(join(dir, "summary.md"), md);
  ctx.log(`wrote ${dir} (${probed} servers)`);
}

async function main() {
  const t0 = Date.now();
  // A run keeps its start date across resumes (even past midnight) via audit/.cache/current-run;
  // pass --new to start a fresh dated run, or --date to pick one explicitly.
  const currentRun = join("audit", ".cache", "current-run");
  const date = arg("date")
    ?? (!process.argv.includes("--new") && existsSync(currentRun) ? (await readFile(currentRun, "utf8")).trim() : new Date().toISOString().slice(0, 10));
  if (!arg("url") && !arg("out")) { await mkdir(join("audit", ".cache"), { recursive: true }); await writeFile(currentRun, date); }
  const outDir = join(arg("out") ?? "audit/results", date);
  const limit = arg("limit") ? Number(arg("limit")) : undefined;
  const log = (s: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)} +${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}\n`);

  const single = arg("url");
  if (single) {
    const rec = await scanTarget({ name: single, registryId: "-", version: "-", url: single, transport: (arg("transport") as Target["transport"]) ?? "streamable-http", templated: false, declaresAuthHeader: false, alsoListedAs: [] });
    console.log(JSON.stringify(rec, null, 2));
    return;
  }

  // Registry listing is ~100k entries (~4 min); cache it so reruns/resumes don't refetch.
  const cachePath = join("audit", ".cache", `registry-${date}.json`);
  let entries: RegistryEntry[];
  if (existsSync(cachePath)) {
    entries = JSON.parse(await readFile(cachePath, "utf8"));
    log(`registry: loaded ${entries.length} entries from ${cachePath}`);
  } else {
    log("fetching registry…");
    entries = await fetchRegistry(log);
    await mkdir(join("audit", ".cache"), { recursive: true });
    await writeFile(cachePath, JSON.stringify(entries));
  }
  const sel = selectTargets(entries);
  const targets = limit ? sel.targets.slice(0, limit) : sel.targets;
  log(`registry: ${sel.latest.length} latest servers, ${sel.withRemotes} with remotes, ${sel.targets.length} unique URLs`);
  const ctx: RunCtx = { date, outDir, registryTotal: sel.latest.length, withRemotes: sel.withRemotes, targetCount: targets.length, log };

  await mkdir(outDir, { recursive: true });
  await mkdir(join("audit", ".cache"), { recursive: true });
  const jsonl = join(outDir, "records.jsonl");
  const progressPath = join(outDir, "progress.json");
  const sample = sampleTargets(targets, Math.min(SAMPLE_SIZE, targets.length));
  const sampleKeys = new Set(sample.map((t) => normalizeUrl(t.url)));
  const sampleDir = join(outDir, `sample-${sampleKeys.size}`);
  const sampleScope = `fixed-seed random sample (seed ${SAMPLE_SEED}) of ${sampleKeys.size} unique remote URLs`;

  const records = await readJsonl<ServerRecord>(jsonl);
  const sampleRecords = () => records.filter((r) => !r.isReference && sampleKeys.has(normalizeUrl(r.url)));
  const withRef = (rs: ServerRecord[]) => [...rs, ...records.filter((r) => r.isReference)];

  // `--summarize`: regenerate reports from whatever is on disk, no network.
  if (process.argv.includes("--summarize")) {
    await writeReport(ctx, outDir, records);
    if (sampleRecords().length) await writeReport(ctx, sampleDir, withRef(sampleRecords()), { scope: sampleScope, sampleSeed: SAMPLE_SEED });
    return;
  }

  const done = new Set(records.map(refKey));
  const prior = existsSync(progressPath) ? (JSON.parse(await readFile(progressPath, "utf8")).elapsedSec as number) : 0;
  const sessionStart = Date.now();
  const elapsed = () => prior + (Date.now() - sessionStart) / 1000;
  const saveProgress = () => writeFile(progressPath, JSON.stringify({ elapsedSec: elapsed(), done: records.filter((r) => !r.isReference).length, total: targets.length }));

  // Order: (1) our reference server, (2) the fixed-seed sample, (3) everything else, interleaved by host.
  type Job = Target & { isReference?: boolean };
  const refTarget = sel.targets.find((t) => normalizeUrl(t.url) === normalizeUrl(REFERENCE_URL));
  const ref: Job = { ...(refTarget ?? { name: "Frontier Builder Radar", registryId: "io.github.robortdog/frontierbuilder-radar", version: "-", url: REFERENCE_URL, transport: "streamable-http" as const, templated: false, declaresAuthHeader: false, alsoListedAs: [] }), isReference: true };
  const rest = interleaveByHost(targets.filter((t) => !sampleKeys.has(normalizeUrl(t.url))));
  const queue: Job[] = [ref, ...sample, ...rest].filter((t) => !done.has(refKey(t)));
  log(`resume: ${records.length} records on disk, ${queue.length} pending (sample pending: ${sample.filter((t) => !done.has(refKey(t))).length})`);

  const toolsCache = join("audit", ".cache", `tools-${date}.jsonl`);
  toolsCachePath = toolsCache;
  let sampleWritten = sampleRecords().length >= sampleKeys.size && existsSync(join(sampleDir, "summary.md"));
  let n = 0;
  let lastSummary = Date.now();
  await hostPool(queue, CONCURRENCY, async (t) => {
    const r = await scanTarget(t, !!t.isReference);
    // Append each result immediately so an interruption loses at most in-flight probes.
    await appendSerial(jsonl, JSON.stringify(r) + "\n");
    records.push(r);
    n++;
    if (n % 25 === 0) await saveProgress();
    if (!sampleWritten && sampleRecords().length >= sampleKeys.size) {
      sampleWritten = true;
      await saveProgress();
      await writeReport(ctx, sampleDir, withRef(sampleRecords()), { scope: sampleScope, sampleSeed: SAMPLE_SEED });
    }
    if (n % 500 === 0) {
      const c = (s: string) => records.filter((x) => x.status === s && !x.isReference).length;
      log(`probed ${records.length - 1}/${targets.length} (ok ${c("ok")}, auth ${c("auth_required")}, unreachable ${c("unreachable")}, error ${c("error")}, skipped ${c("skipped")})`);
    }
    // Refresh the partial full-scan summary every 30 min.
    if (Date.now() - lastSummary > 30 * 60_000) { lastSummary = Date.now(); await saveProgress(); await writeReport(ctx, outDir, records); }
  });
  await saveProgress();
  if (!sampleWritten) await writeReport(ctx, sampleDir, withRef(sampleRecords()), { scope: sampleScope, sampleSeed: SAMPLE_SEED });
  await writeReport(ctx, outDir, records);
  log(`scan complete in ${(elapsed() / 60).toFixed(1)} min`);
}

main().catch((e) => { console.error(e); process.exit(1); });
