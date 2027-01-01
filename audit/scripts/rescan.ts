/**
 * Drift re-scan: probe again every server that answered tools/list in a saved baseline
 * results.json, and save full raw snapshots so later diffs are complete.
 *
 *   npx tsx audit/scripts/rescan.ts [baseline results.json] [--date YYYY-MM-DD]
 *
 * Read-only, same etiquette as scan.ts: initialize + notifications/initialized + tools/list only,
 * 10 s timeout, 1 retry, concurrency 5, at most one in-flight probe per host.
 * Latency (2026-12-29): a server that answers gets 2 more back-to-back probes (no retry, 1 s apart, same host slot,
 * stopped on HTTP 429/503 or no answer); initializeMs / toolsListMs are the median of the tries
 * (--latency-tries N, default 3; 1 = single probe as before).
 *
 * Output (audit/results/<date>/drift-scan/):
 *   records.jsonl    one ServerRecord per server (status + metrics, same shape as results.json)
 *   snapshots.jsonl  one { url, ts, serverInfo, protocolVersion, tools } per ok server, tools reduced to
 *                    name/title/description/inputSchema/outputSchema/annotations
 *   snapshots.jsonl.gz  gzip of the above, written when the run is complete (this is what gets committed)
 * Resumable: rerun the same command; URLs already in records.jsonl are skipped. The date is kept in
 * audit/.cache/drift-current-run until --new.
 */
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { countTokens as o200k } from "gpt-tokenizer/encoding/o200k_base";
import { analyzeTools, type McpTool, type TokenCounter } from "../src/checks.ts";
import { latencySample, probe } from "../src/probe.ts";
import { authCheckCounts, authCheckLine, checkAuth, type AsFacts } from "../src/authcheck.ts";
import { normalizeUrl } from "../src/registry.ts";
import { flagsFor, type ServerRecord } from "../src/report.ts";
import { appendSerial, hostOf, hostPool, readJsonl } from "../src/pool.ts";
import { snapshotTool } from "../src/drift.ts";
import { scanInstructionsText } from "../src/descsafety.ts";
import { edgeCounts, edgeLine } from "../src/expand.ts";

const TOKENIZER_NAME = "o200k_base (gpt-tokenizer)";
const countTokens: TokenCounter = (s) => {
  try { return o200k(s, { disallowedSpecial: new Set() } as never); } catch { return Math.ceil(s.length / 4); }
};
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const positional = process.argv.slice(2).filter((a) => !a.startsWith("--") && a !== arg("date") && a !== arg("label") && a !== arg("latency-tries"));


async function main() {
  const baselinePath = positional[0] ?? "audit/results/2026-12-19/sample-1000/results.json";
  const runFile = join("audit", ".cache", "drift-current-run");
  const date = arg("date") ?? (!process.argv.includes("--new") && existsSync(runFile) ? (await readFile(runFile, "utf8")).trim() : new Date().toISOString().slice(0, 10));
  await mkdir(join("audit", ".cache"), { recursive: true });
  if (!arg("label")) await writeFile(runFile, date);
  // --label <name>: extra pass into audit/results/<date>/<name>/ (e.g. a same-day repeat to measure noise).
  const outDir = join("audit", "results", date, arg("label") ?? "drift-scan");
  await mkdir(outDir, { recursive: true });
  const t0 = Date.now();
  const log = (s: string) => process.stderr.write(`[${new Date().toISOString().slice(11, 19)} +${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}\n`);

  const base = JSON.parse(await readFile(baselinePath, "utf8")) as { meta: { date: string }; servers: ServerRecord[] };
  const targets = base.servers.filter((s) => s.status === "ok" && !s.isReference);
  const recPath = join(outDir, "records.jsonl");
  const snapPath = join(outDir, "snapshots.jsonl");
  const done = new Set((await readJsonl<ServerRecord>(recPath)).map((r) => normalizeUrl(r.url)));
  const queue = targets.filter((t) => !done.has(normalizeUrl(t.url)));
  log(`baseline ${base.meta.date}: ${targets.length} servers answered tools/list; ${done.size} already re-scanned, ${queue.length} pending -> ${outDir}`);
  await writeFile(join(outDir, "meta.json"), JSON.stringify({ date, baseline: baselinePath, baselineDate: base.meta.date, targets: targets.length, tokenizer: TOKENIZER_NAME }, null, 2));

  let n = done.size;
  const counts: Record<string, number> = {};
  const asCache = new Map<string, Promise<AsFacts>>();
  await hostPool(queue, 5, async (t) => {
    const p = await probe(t.url, t.transport as "streamable-http" | "sse", { timeoutMs: 10_000, retries: 1 });
    // Refused: OAuth discovery check (read-only metadata GETs, no login; audit/src/authcheck.ts), same host slot. Not after a 429/503.
    if (!process.argv.includes("--no-auth-check") && p.status === "auth_required" && p.httpStatus !== 429 && p.httpStatus !== 503) {
      p.auth = { ...(p.auth ?? { schemes: [] }), check: await checkAuth(t.url, p.auth, { timeoutMs: 10_000, siteOf: hostOf, heldSite: hostOf(t.url), asCache }) };
    }
    // Latency: median of 3 tries (2 more back-to-back probes, no retry, inside this site's slot; stops on 429/503 or no answer).
    const lat = arg("latency-tries") === "1" ? null
      : await latencySample(p, () => probe(t.url, t.transport as "streamable-http" | "sse", { timeoutMs: 10_000, retries: 0 }), Number(arg("latency-tries") ?? 3) - 1);
    const rec: ServerRecord = {
      name: t.name, registryId: t.registryId, version: t.version, url: t.url, transport: t.transport, alsoListedAs: t.alsoListedAs,
      status: p.status, reason: p.reason, httpStatus: p.httpStatus, finalUrl: p.finalUrl, ms: p.ms, protocolVersion: p.protocolVersion,
      serverInfo: p.serverInfo ? { name: p.serverInfo.name, version: p.serverInfo.version } : undefined, pages: p.pages, flags: [],
      initializeMs: lat ? lat.initializeMs : p.initializeMs, toolsListMs: lat ? lat.toolsListMs : p.toolsListMs,
      latencyTries: lat ? lat.tries : 1, auth: p.auth, payment: p.payment,
      ...(p.fallbackFrom ? { answeredTransport: p.transport } : {}),
      ...(p.edge ? { edge: p.edge } : {}),
    };
    if (p.status === "ok" && p.tools) {
      rec.metrics = analyzeTools(p.tools, { countTokens, tokenizerName: TOKENIZER_NAME });
      rec.flags = flagsFor(rec.metrics);
      // Tool-description safety scan of the initialize instructions this probe already read (hits only, not the text).
      rec.instructionsHits = scanInstructionsText(p.instructions);
      // Snapshot first, record second: a record on disk implies its snapshot is on disk.
      await appendSerial(snapPath, JSON.stringify({ url: t.url, ts: new Date().toISOString(), serverInfo: rec.serverInfo, protocolVersion: p.protocolVersion, tools: p.tools.map(snapshotTool) }) + "\n");
    }
    await appendSerial(recPath, JSON.stringify(rec) + "\n");
    counts[p.status] = (counts[p.status] ?? 0) + 1;
    if (++n % 50 === 0) log(`${n}/${targets.length} ${JSON.stringify(counts)}`);
  });
  log(`done: ${n}/${targets.length} this session ${JSON.stringify(counts)}`);
  const all = await readJsonl<ServerRecord>(recPath);
  log(authCheckLine(authCheckCounts(all)));
  const edge = edgeLine(edgeCounts(all));
  log(edge);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `Daily cohort re-scan: ${edge}
`);
  // Raw snapshots are ~35 MB per run; commit the gzip (snapshots.jsonl itself is gitignored).
  if (n >= targets.length) {
    await writeFile(snapPath + ".gz", gzipSync(await readFile(snapPath), { level: 9 }));
    log(`wrote ${snapPath}.gz`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
