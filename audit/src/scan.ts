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
    if (toolsCachePath) await appendFile(toolsCachePath, JSON.stringify({ url: t.url, tools: p.tools }) + "\n");
  }
  return rec;
}

async function main() {
  const t0 = Date.now();
  const date = arg("date") ?? new Date().toISOString().slice(0, 10);
  const outDir = join(arg("out") ?? "audit/results", date);
  const limit = arg("limit") ? Number(arg("limit")) : undefined;
  const log = (s: string) => process.stderr.write(`[${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}\n`);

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
  const { withRemotes, targets, latest } = selectTargets(entries);
  log(`registry: ${latest.length} latest servers, ${withRemotes} with remotes, ${targets.length} unique URLs`);
  const todo = interleaveByHost(limit ? targets.slice(0, limit) : targets);
  log(`unique hosts: ${new Set(todo.map((t) => hostOf(t.url))).size}`);

  // Checkpointing: each record is appended to records.jsonl; a rerun skips done URLs.
  await mkdir(outDir, { recursive: true });
  const jsonl = join(outDir, "records.jsonl");
  toolsCachePath = join("audit", ".cache", `tools-${date}.jsonl`);
  const progressPath = join(outDir, "progress.json");
  const records: ServerRecord[] = [];
  if (existsSync(jsonl)) {
    for (const line of (await readFile(jsonl, "utf8")).split("\n")) if (line.trim()) { try { records.push(JSON.parse(line)); } catch {} }
  }
  const prior = existsSync(progressPath) ? (JSON.parse(await readFile(progressPath, "utf8")).elapsedSec as number) : 0;
  const doneUrls = new Set(records.map((r) => normalizeUrl(r.url)));
  const pending = todo.filter((t) => !doneUrls.has(normalizeUrl(t.url)));
  log(`resume: ${records.length} done, ${pending.length} pending`);
  const sessionStart = Date.now();
  const elapsed = () => prior + (Date.now() - sessionStart) / 1000;

  let done = 0;
  let buf: string[] = [];
  const flush = async () => {
    if (buf.length) { const b = buf; buf = []; await appendFile(jsonl, b.join("")); }
    await writeFile(progressPath, JSON.stringify({ elapsedSec: elapsed(), done: records.length, total: todo.length }));
  };
  const rescore = process.argv.includes("--rescore");
  if (!rescore) await hostPool(pending, CONCURRENCY, async (t) => {
    const r = await scanTarget(t);
    records.push(r);
    buf.push(JSON.stringify(r) + "\n");
    done++;
    if (done % 100 === 0 || done === pending.length) {
      await flush();
      const c = (s: string) => records.filter((x) => x.status === s).length;
      log(`probed ${records.length}/${todo.length} (ok ${c("ok")}, auth ${c("auth_required")}, unreachable ${c("unreachable")}, error ${c("error")})`);
    }
  });
  if (!rescore) await flush();

  // Re-score every reachable server from the raw tool cache so the final output
  // always reflects the current rules in checks.ts.
  if (existsSync(toolsCachePath)) {
    const cache = new Map<string, McpTool[]>();
    for (const line of (await readFile(toolsCachePath, "utf8")).split("\n")) {
      if (!line.trim()) continue;
      try { const x = JSON.parse(line); cache.set(normalizeUrl(x.url), x.tools); } catch {}
    }
    let n = 0;
    for (const r of records) {
      const tools = r.status === "ok" ? cache.get(normalizeUrl(r.url)) : undefined;
      if (tools) { applyMetrics(r, tools); n++; }
    }
    log(`re-scored ${n} reachable servers from ${toolsCachePath}`);
  }

  const refTarget = targets.find((t) => normalizeUrl(t.url) === normalizeUrl(REFERENCE_URL));
  const ref = await scanTarget(
    refTarget ? { ...refTarget } : { name: "Frontier Builder Radar", registryId: "io.github.robortdog/frontierbuilder-radar", version: "-", url: REFERENCE_URL, transport: "streamable-http", templated: false, declaresAuthHeader: false, alsoListedAs: [] },
    true,
  );
  toolsCachePath = "";
  records.push(ref);

  const runtimeSec = elapsed();
  const meta = {
    date, runtimeSec, tokenizer: TOKENIZER_NAME, registryTotal: latest.length, withRemotes, probed: todo.length,
    limit: limit ?? null, userAgent: "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)",
  };
  await writeFile(join(outDir, "results.json"), JSON.stringify({ meta, servers: records }));
  await writeFile(join(outDir, "summary.md"), buildSummary({ date, runtimeSec, tokenizerName: TOKENIZER_NAME, registryTotal: latest.length, withRemotes, records }));
  log(`wrote ${outDir} in ${(runtimeSec / 60).toFixed(1)} min`);
}

main().catch((e) => { console.error(e); process.exit(1); });
