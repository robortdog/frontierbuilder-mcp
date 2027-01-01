/**
 * Daily MCP drift radar: glue between rescan.ts, drift.ts and the `drift-data` branch.
 * Used by .github/workflows/mcp-drift.yml; every subcommand can also run locally.
 *
 * Data branch layout (checked out at --data):
 *   objects/<sha256>.json.gz      one per distinct tool list: canonical JSON (tools sorted by name, snapshot fields only)
 *   index/<run>.json              hash index: url -> status, sha, lastOkSha, serverInfo version, tool count
 *   index/latest.json             copy of the newest index
 *   reports/<run>/drift.json      full report vs the previous run (+ drift-summary.md, alerts.json)
 *   latest/drift.json             newest report (stable public URL), latest/drift-summary.md, latest/timeline.json, latest/meta.json
 *
 * Subcommands:
 *   bootstrap --data D --scan <drift-scan dir> --report <dir with drift.json>   seed the branch from an existing run
 *   prepare   --data D --out <dir>      rebuild the previous run as a drift-scan dir (meta.json, records.jsonl, snapshots.jsonl)
 *   confirm   --data D --scan S --out <unstable.json>   re-probe servers whose hash changed; list ones that disagree
 *   publish   --data D --scan S --report R [--unstable U] [--run-url URL]   write objects/index/reports/latest, alerts
 *   servers   --data D --baseline <2026-12-19 results.json> [--out F] [--single]   write latest/servers.json (+ servers/part-NNN.json, servers/lookup.json, export/servers.{json,csv}; --single: one file) (per-server facts for
 *             check_mcp_server and the /mcp/servers/ pages), built from index/*.json + objects + the baseline sample
 */
import { mkdir, readFile, writeFile, copyFile, readdir } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import type { McpTool } from "../src/checks.ts";
import { canonicalTools } from "../src/drift.ts";
import { probe } from "../src/probe.ts";
import { hostPool, readJsonl } from "../src/pool.ts";
import { normalizeUrl } from "../src/registry.ts";
import type { ServerRecord } from "../src/report.ts";
import { buildServerIndex, splitIndex, type DailyIndex } from "../src/serverindex.ts";
import { buildExport, exportCsv } from "../../src/export.ts";
import { safetyMarkdown, safetyTotals, withSafetySection } from "../src/descsafety.ts";
import { PAYMENTS_SECTION, paymentsMarkdown, paymentsReport, withSection } from "../src/payments.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const need = (n: string) => { const v = arg(n); if (!v) throw new Error(`--${n} is required`); return v; };
const log = (s: string) => process.stderr.write(`[daily] ${s}\n`);
const REPO_URL = "https://github.com/robortdog/frontierbuilder-mcp";
const DATA_BRANCH = "drift-data";

interface Snap { url: string; ts?: string; serverInfo?: { name?: string; version?: string }; protocolVersion?: string; tools: McpTool[] }
interface IndexEntry {
  url: string; name: string; registryId: string; transport: string; status: string; reason?: string;
  sha?: string; toolCount?: number; serverVersion?: string; protocolVersion?: string;
  /** Last tool list seen while the server answered (carried forward through outages). */
  lastOkSha?: string; lastOkRun?: string; lastOkServerVersion?: string;
  /** Latest-scan transport facts (added 2026-12-28; not used by the diff). */
  httpStatus?: number; initializeMs?: number; toolsListMs?: number; auth?: ServerRecord["auth"];
  payment?: ServerRecord["payment"]; answeredTransport?: string;
  /** Tries the latencies are the median of (added 2026-12-29). */
  latencyTries?: number;
  /** Tool-description safety hits in the initialize instructions (added 2026-12-29; status ok only). */
  instructionsHits?: ServerRecord["instructionsHits"];
  /** CDN / edge providers proven by documented response headers (added 2027-01-01). */
  edge?: string[];
}
interface Index { run: string; prev: string | null; generated: string; servers: Record<string, IndexEntry> }

const sha = (canon: string) => createHash("sha256").update(canon).digest("hex");

async function loadSnaps(scan: string): Promise<Map<string, Snap>> {
  const plain = join(scan, "snapshots.jsonl");
  const rows = existsSync(plain) ? await readJsonl<Snap>(plain)
    : gunzipSync(await readFile(plain + ".gz")).toString("utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Snap);
  return new Map(rows.map((s) => [normalizeUrl(s.url), s]));
}
async function loadRecords(scan: string) {
  return new Map((await readJsonl<ServerRecord>(join(scan, "records.jsonl"))).map((r) => [normalizeUrl(r.url), r]));
}
async function readIndex(data: string): Promise<Index | null> {
  const p = join(data, "index", "latest.json");
  return existsSync(p) ? JSON.parse(await readFile(p, "utf8")) : null;
}
async function readObject(data: string, h: string): Promise<McpTool[]> {
  return JSON.parse(gunzipSync(await readFile(join(data, "objects", `${h}.json.gz`))).toString("utf8"));
}

/** Write objects for new tool lists and return today's index. */
async function writeIndex(data: string, run: string, scan: string, prev: Index | null): Promise<Index> {
  const recs = await loadRecords(scan), snaps = await loadSnaps(scan);
  await mkdir(join(data, "objects"), { recursive: true });
  await mkdir(join(data, "index"), { recursive: true });
  const servers: Record<string, IndexEntry> = {};
  let newObjects = 0;
  for (const [k, r] of recs) {
    const p = prev?.servers[k];
    const e: IndexEntry = { url: r.url, name: r.name, registryId: r.registryId, transport: r.transport, status: r.status, reason: r.reason, lastOkSha: p?.lastOkSha, lastOkRun: p?.lastOkRun, lastOkServerVersion: p?.lastOkServerVersion, httpStatus: r.httpStatus, initializeMs: r.initializeMs, toolsListMs: r.toolsListMs, latencyTries: r.latencyTries, auth: r.auth, ...(r.payment ? { payment: r.payment } : {}), ...(r.answeredTransport ? { answeredTransport: r.answeredTransport } : {}), ...(r.instructionsHits ? { instructionsHits: r.instructionsHits } : {}), ...(r.edge ? { edge: r.edge } : {}) };
    const s = snaps.get(k);
    if (r.status === "ok" && s) {
      const canon = canonicalTools(s.tools);
      const h = sha(canon);
      const obj = join(data, "objects", `${h}.json.gz`);
      if (!existsSync(obj)) { await writeFile(obj, gzipSync(canon, { level: 9 })); newObjects++; }
      Object.assign(e, { sha: h, toolCount: s.tools.length, serverVersion: r.serverInfo?.version, protocolVersion: r.protocolVersion, lastOkSha: h, lastOkRun: run, lastOkServerVersion: r.serverInfo?.version });
    }
    servers[k] = e;
  }
  const idx: Index = { run, prev: prev?.run ?? null, generated: new Date().toISOString(), servers };
  await writeFile(join(data, "index", `${run}.json`), JSON.stringify(idx, null, 1));
  await writeFile(join(data, "index", "latest.json"), JSON.stringify(idx, null, 1));
  log(`index ${run}: ${Object.keys(servers).length} servers, ${newObjects} new objects`);
  return idx;
}

// ---------------------------------------------------------------------------
// Report normalisation (metrics-only week 1 and full daily reports)
// ---------------------------------------------------------------------------

interface Ev {
  run: string; prev: string; url: string; name: string; status: string; prevStatus?: string; unstable?: boolean;
  added: number; removed: number; breaking: number; newWrite: number; newDestructive: number; suspiciousNew: number; instructionNew: number; edits: number;
  kinds: Record<string, number>;
  examples: { added?: string[]; removed?: string[]; newWrite?: string[]; breaking?: string[]; suspicious?: string[] };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Rep = { meta: { mode: string; baselineDate: string; currentDate: string }; totals: any; servers: any[] };

function events(rep: Rep, prevStatus: (url: string) => string | undefined, unstable: Set<string>): Ev[] {
  const out: Ev[] = [];
  for (const e of rep.servers) {
    const ps = prevStatus(e.url);
    const ev: Ev = { run: rep.meta.currentDate, prev: rep.meta.baselineDate, url: e.url, name: e.name, status: e.status, added: 0, removed: 0, breaking: e.breaking ?? 0, newWrite: 0, newDestructive: 0, suspiciousNew: 0, instructionNew: 0, edits: 0, kinds: {}, examples: {} };
    if (ps && ps !== e.status) ev.prevStatus = ps;
    if (unstable.has(normalizeUrl(e.url))) ev.unstable = true;
    const nw: { tool: string; destructive: boolean }[] = e.metrics?.newWriteTools ?? e.full?.newWriteTools ?? [];
    ev.newWrite = nw.length; ev.newDestructive = nw.filter((w) => w.destructive).length;
    if (nw.length) ev.examples.newWrite = nw.slice(0, 10).map((w) => w.tool);
    if (e.metrics) {
      const m = e.metrics;
      ev.added = m.added.length; ev.removed = m.removed.length;
      ev.suspiciousNew = m.suspicious.new.length;
      ev.edits = m.payloadChars[0] !== m.payloadChars[1] ? Math.max(1, m.toolsWithFriendlinessChange.length) : 0;
      if (m.added.length) ev.kinds.tool_added = m.added.length;
      if (m.removed.length) ev.kinds.tool_removed = m.removed.length;
      if (!m.added.length && !m.removed.length && m.payloadChars[0] !== m.payloadChars[1]) ev.kinds.text_or_schema_edited = 1;
      if (m.annotationCoverage.changed) ev.kinds.annotation_coverage_changed = 1;
      if (m.added.length) ev.examples.added = m.added.slice(0, 10);
      if (m.removed.length) ev.examples.removed = m.removed.slice(0, 10);
      if (m.suspicious.new.length) ev.examples.suspicious = m.suspicious.new.slice(0, 5).map((h: { tool: string; rule: string }) => `${h.tool}: ${h.rule}`);
    } else if (e.full) {
      const f = e.full;
      ev.added = f.added.length; ev.removed = f.removed.length;
      ev.suspiciousNew = f.suspiciousNew.length; ev.instructionNew = f.instructionNew.length;
      for (const c of f.changes) ev.kinds[c.kind] = (ev.kinds[c.kind] ?? 0) + 1;
      ev.edits = f.changes.filter((c: { kind: string }) => !["tool_added", "tool_removed"].includes(c.kind)).length;
      if (f.added.length) ev.examples.added = f.added.slice(0, 10);
      if (f.removed.length) ev.examples.removed = f.removed.slice(0, 10);
      const br = f.changes.filter((c: { breaking: boolean }) => c.breaking);
      if (br.length) ev.examples.breaking = br.slice(0, 10).map((c: { kind: string; tool: string; param?: string }) => `${c.kind} ${c.tool}${c.param ? "." + c.param : ""}`);
      const sus = [...f.suspiciousNew.map((h: { tool: string; rule: string }) => `${h.tool}: ${h.rule}`), ...f.instructionNew.map((h: { tool: string; rule: string }) => `${h.tool}: ${h.rule} (instruction-like)`)];
      if (sus.length) ev.examples.suspicious = sus.slice(0, 5);
    }
    if (e.changed || ev.prevStatus || e.status !== "ok") out.push(ev);
  }
  return out;
}

interface Timeline { generated: string; runs: { run: string; prev: string; mode: string; headline: Record<string, number>; report: string }[]; events: Ev[] }

function headline(rep: Rep, evs: Ev[]): Record<string, number> {
  const t = rep.totals;
  const stable = evs.filter((e) => !e.unstable);
  return {
    tracked: t.baselineAnswered, stillAnswer: t.stillAnswer, changed: t.changedAnything,
    breakingServers: stable.filter((e) => e.breaking).length, breakingChanges: stable.reduce((a, e) => a + e.breaking, 0),
    toolsAdded: evs.reduce((a, e) => a + e.added, 0), toolsRemoved: evs.reduce((a, e) => a + e.removed, 0),
    newWriteTools: evs.reduce((a, e) => a + e.newWrite, 0), newDestructiveTools: stable.reduce((a, e) => a + e.newDestructive, 0),
    suspiciousNewServers: stable.filter((e) => e.suspiciousNew).length, instructionNewServers: stable.filter((e) => e.instructionNew).length,
    unstableServers: evs.filter((e) => e.unstable).length,
  };
}

async function writeLatest(data: string, run: string, report: string, rep: Rep, evs: Ev[], extra: Record<string, unknown>) {
  const rdir = join(data, "reports", run);
  await mkdir(rdir, { recursive: true });
  await mkdir(join(data, "latest"), { recursive: true });
  for (const f of ["drift.json", "drift-summary.md"]) {
    await copyFile(join(report, f), join(rdir, f));
    await copyFile(join(report, f), join(data, "latest", f));
  }
  const tlPath = join(data, "latest", "timeline.json");
  const tl: Timeline = existsSync(tlPath) ? JSON.parse(await readFile(tlPath, "utf8")) : { generated: "", runs: [], events: [] };
  tl.runs = tl.runs.filter((r) => r.run !== run);
  tl.events = tl.events.filter((e) => e.run !== run);
  const h = headline(rep, evs);
  tl.runs.push({ run, prev: rep.meta.baselineDate, mode: rep.meta.mode, headline: h, report: `reports/${run}/drift-summary.md` });
  tl.events.push(...evs);
  tl.generated = new Date().toISOString();
  await writeFile(tlPath, JSON.stringify(tl));
  const meta = {
    run, prev: rep.meta.baselineDate, mode: rep.meta.mode, generated: tl.generated, headline: h,
    urls: {
      drift: `https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/${DATA_BRANCH}/latest/drift.json`,
      timeline: `https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/${DATA_BRANCH}/latest/timeline.json`,
      summary: `${REPO_URL}/blob/${DATA_BRANCH}/reports/${run}/drift-summary.md`,
    },
    ...extra,
  };
  await writeFile(join(data, "latest", "meta.json"), JSON.stringify(meta, null, 1));
  return h;
}

// ---------------------------------------------------------------------------
// Subcommands
// ---------------------------------------------------------------------------

async function bootstrap() {
  const data = need("data"), scan = need("scan"), report = need("report");
  const run = JSON.parse(await readFile(join(scan, "meta.json"), "utf8")).date as string;
  await writeIndex(data, run, scan, null);
  const rep: Rep = JSON.parse(await readFile(join(report, "drift.json"), "utf8"));
  const evs = events(rep, () => "ok", new Set());
  const h = await writeLatest(data, run, report, rep, evs, { note: "Bootstrapped from the week-1 report (metrics-only baseline 2026-12-19)." });
  log(`bootstrap ${run}: ${JSON.stringify(h)}`);
}

async function prepare() {
  const data = need("data"), out = need("out");
  const idx = await readIndex(data);
  if (!idx) throw new Error(`no index/latest.json in ${data}; run bootstrap first`);
  await mkdir(out, { recursive: true });
  const recs: string[] = [], snaps: string[] = [];
  for (const e of Object.values(idx.servers)) {
    if (!e.lastOkSha) continue;
    // Carry the last answering state forward, so an outage followed by recovery diffs against what we last saw.
    recs.push(JSON.stringify({ url: e.url, name: e.name, registryId: e.registryId, version: "-", transport: e.transport, alsoListedAs: [], status: "ok", ms: 0, flags: [], serverInfo: { version: e.lastOkServerVersion } }));
    snaps.push(JSON.stringify({ url: e.url, tools: await readObject(data, e.lastOkSha) }));
  }
  await writeFile(join(out, "meta.json"), JSON.stringify({ date: idx.run }));
  await writeFile(join(out, "records.jsonl"), recs.join("\n") + "\n");
  await writeFile(join(out, "snapshots.jsonl"), snaps.join("\n") + "\n");
  log(`prepared previous run ${idx.run}: ${recs.length} servers`);
}

async function confirm() {
  const data = need("data"), scan = need("scan"), out = need("out");
  const idx = await readIndex(data);
  const recs = await loadRecords(scan), snaps = await loadSnaps(scan);
  const changed: { k: string; url: string; transport: string; h: string }[] = [];
  for (const [k, r] of recs) {
    const s = snaps.get(k), prev = idx?.servers[k]?.lastOkSha;
    if (r.status !== "ok" || !s || !prev) continue;
    const h = sha(canonicalTools(s.tools));
    if (h !== prev) changed.push({ k, url: r.url, transport: r.transport, h });
  }
  const unstable: { url: string; reason: string }[] = [];
  // Same etiquette as the scan: initialize + tools/list only, one probe per host, concurrency 5.
  await hostPool(changed, 5, async (c) => {
    const p = await probe(c.url, c.transport as "streamable-http" | "sse", { timeoutMs: 10_000, retries: 1 });
    if (p.status !== "ok" || !p.tools) unstable.push({ url: c.url, reason: `confirm probe: ${p.status}` });
    else if (sha(canonicalTools(p.tools)) !== c.h) unstable.push({ url: c.url, reason: "tool list differs between two back-to-back calls" });
  });
  await writeFile(out, JSON.stringify({ checked: changed.length, unstable }, null, 1));
  log(`confirm: ${changed.length} changed servers re-probed, ${unstable.length} unstable`);
}

async function publish() {
  const data = need("data"), scan = need("scan"), report = need("report");
  const run = JSON.parse(await readFile(join(scan, "meta.json"), "utf8")).date as string;
  const uPath = arg("unstable");
  const uns = uPath && existsSync(uPath) ? (JSON.parse(await readFile(uPath, "utf8")) as { unstable: { url: string; reason: string }[] }).unstable : [];
  const unstable = new Set(uns.map((u) => normalizeUrl(u.url)));
  const prev = await readIndex(data);
  await writeIndex(data, run, scan, prev);
  const rep: Rep = JSON.parse(await readFile(join(report, "drift.json"), "utf8"));
  const evs = events(rep, (u) => prev?.servers[normalizeUrl(u)]?.status, unstable);
  const h = await writeLatest(data, run, report, rep, evs, { runUrl: arg("run-url"), unstable: uns });

  // Alerts: breaking, new destructive-looking tools, new suspicious/instruction-like text. Unstable servers excluded.
  const alerts = evs.filter((e) => !e.unstable && (e.breaking || e.newDestructive || e.suspiciousNew || e.instructionNew));
  await writeFile(join(data, "reports", run, "alerts.json"), JSON.stringify({ run, alerts, unstable: uns }, null, 1));
  const summaryUrl = `${REPO_URL}/blob/${DATA_BRANCH}/reports/${run}/drift-summary.md`;
  const esc = (s: unknown) => String(s ?? "").replace(/\|/g, "\\|").replace(/@/g, "@\u200b").replace(/\s+/g, " ").slice(0, 200);
  const body = [
    `Daily MCP drift radar, run \`${run}\` vs \`${rep.meta.baselineDate}\`. These are **signals, not accusations**: a removed tool or a new delete tool is often a normal release. Servers whose tool list changed between two back-to-back calls are excluded.`,
    "",
    `Tracked ${h.tracked}, answering ${h.stillAnswer}, changed ${h.changed}. Breaking: ${h.breakingChanges} on ${h.breakingServers} servers. New destructive-looking tools: ${h.newDestructiveTools}. New suspicious: ${h.suspiciousNewServers} servers. New instruction-like: ${h.instructionNewServers} servers.`,
    "",
    "| server | URL | breaking | new destructive | new suspicious | examples |", "|---|---|---:|---:|---:|---|",
    ...alerts.slice(0, 40).map((e) => `| ${esc(e.name)} | ${e.url} | ${e.breaking} | ${e.newDestructive} | ${e.suspiciousNew + e.instructionNew} | ${esc([...(e.examples.breaking ?? []), ...(e.examples.newWrite ?? []), ...(e.examples.suspicious ?? [])].slice(0, 6).join("; "))} |`),
    "",
    `Full report: ${summaryUrl}`,
    arg("run-url") ? `Workflow run: ${arg("run-url")}` : "",
  ].join("\n");
  await writeFile(join(report, "issue.md"), body);
  const title = `MCP drift ${run}: ${h.breakingChanges} breaking, ${h.newDestructiveTools} new destructive, ${h.suspiciousNewServers + h.instructionNewServers} new suspicious`;
  if (process.env.GITHUB_OUTPUT) {
    const { appendFile } = await import("node:fs/promises");
    await appendFile(process.env.GITHUB_OUTPUT, `alert=${alerts.length ? "true" : "false"}\ntitle=${title}\nrun=${run}\n`);
  }
  log(`publish ${run}: ${JSON.stringify(h)}; alerts=${alerts.length}`);
}

async function servers() {
  const data = need("data"), baselinePath = need("baseline");
  const out = arg("out") ?? join(data, "latest", "servers.json");
  const base = JSON.parse(await readFile(baselinePath, "utf8")) as { meta: { date: string }; servers: ServerRecord[] };
  const runs: DailyIndex[] = [];
  for (const f of (await readdir(join(data, "index"))).sort()) {
    if (f === "latest.json" || !f.endsWith(".json")) continue;
    runs.push(JSON.parse(await readFile(join(data, "index", f), "utf8")));
  }
  const metaPath = join(data, "latest", "meta.json");
  const meta = existsSync(metaPath) ? JSON.parse(await readFile(metaPath, "utf8")) as { run?: string; unstable?: { url: string }[] } : {};
  const latestRun = runs.map((r) => r.run).sort().pop();
  const unstable = new Set(meta.run === latestRun ? (meta.unstable ?? []).map((u) => normalizeUrl(u.url)) : []);
  // Registry-wide scan list (written by audit/scripts/expand.ts merge), if present.
  const expPath = join(data, "expand", "state.json.gz");
  const expanded = existsSync(expPath) ? JSON.parse(gunzipSync(readFileSync(expPath)).toString("utf8")) : null;
  const idx = buildServerIndex({
    baselineDate: base.meta.date,
    baseline: base.servers,
    runs,
    tools: (h) => JSON.parse(gunzipSync(readFileSync(join(data, "objects", `${h}.json.gz`))).toString("utf8")) as McpTool[],
    unstable,
    expanded,
  });
  await mkdir(join(out, ".."), { recursive: true });
  if (process.argv.includes("--single")) {
    await writeFile(out, JSON.stringify(idx));
  } else if (process.argv.includes("--index-only")) {
    // Bundled Worker fallback (src/servers-snapshot.json): the small index without part files.
    await writeFile(out, JSON.stringify(splitIndex(idx).index));
  } else {
    // Split layout: small servers.json (cohort + manifest) + servers/part-NNN.json + servers/lookup.json.
    const split = splitIndex(idx);
    const dir = join(out, "..", "servers");
    await mkdir(dir, { recursive: true });
    for (const p of split.parts) await writeFile(join(dir, `part-${String(p.part).padStart(3, "0")}.json`), JSON.stringify(p));
    await writeFile(join(dir, "lookup.json"), JSON.stringify(split.lookup));
    for (const [n, l] of split.lookupParts.entries()) await writeFile(join(dir, `lookup-${String(n).padStart(2, "0")}.json`), JSON.stringify(l));
    await writeFile(out, JSON.stringify(split.index));
    // Bulk download (latest/export/servers.json + .csv): every server, a flat row each. Served at
    // https://mcp.frontierbuilder.ai/data/servers.json and /data/servers.csv.
    const exp = buildExport(idx.servers, idx.latestScan, idx.generated);
    const expDir = join(out, "..", "export");
    await mkdir(expDir, { recursive: true });
    await writeFile(join(expDir, "servers.json"), JSON.stringify(exp));
    await writeFile(join(expDir, "servers.csv"), exportCsv(exp));
    log(`export: ${exp.count} servers -> export/servers.json, export/servers.csv`);
    const size = (x: unknown) => Buffer.byteLength(JSON.stringify(x));
    log(`split: servers.json ${size(split.index)} B (${split.index.servers.length} servers), ${split.parts.length} parts (largest ${Math.max(...split.parts.map(size))} B), lookup ${size(split.lookup)} B (${split.lookup.rows.length} rows)`);
  }
  // Tool-description safety scan totals ("now" and "new" counts) into the daily report, next to servers.json.
  if (!process.argv.includes("--index-only") && !arg("out")) {
    const totals = safetyTotals(idx.servers, idx.latestScan);
    const md = safetyMarkdown(totals);
    const latestDir = join(data, "latest");
    await writeFile(join(latestDir, "description-safety.json"), JSON.stringify(totals, null, 1));
    const sumPath = join(latestDir, "drift-summary.md");
    // latest/drift-summary.md and the run's own copy under reports/ (the section is replaced, not appended, on rebuilds).
    for (const p of [sumPath, ...(meta.run ? [join(data, "reports", meta.run, "drift-summary.md")] : [])]) {
      if (existsSync(p)) await writeFile(p, withSafetySection(await readFile(p, "utf8"), md));
    }
    if (existsSync(metaPath)) {
      const m = JSON.parse(await readFile(metaPath, "utf8"));
      m.descriptionSafety = { latestScan: totals.latestScan, serversChecked: totals.serversChecked, serversWithHits: totals.serversWithHits, serversWithNewHits: totals.serversWithNewHits, hitsNow: totals.hitsNow, hitsNew: totals.hitsNew, url: `https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/${DATA_BRANCH}/latest/description-safety.json` };
      await writeFile(metaPath, JSON.stringify(m, null, 1));
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const { appendFile } = await import("node:fs/promises");
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `
${md}
`);
    }
    log(`description safety: ${totals.serversWithHits}/${totals.serversChecked} servers with hits now, ${totals.serversWithNewHits} with new hits`);

    // Agent payment facts (2027-01-01): latest/payments.json + a section in the daily report with the day's changes.
    const pay = paymentsReport(idx.servers, idx.latestScan, idx.generated);
    const payMd = paymentsMarkdown(pay);
    await writeFile(join(latestDir, "payments.json"), JSON.stringify(pay, null, 1));
    for (const p of [sumPath, ...(meta.run ? [join(data, "reports", meta.run, "drift-summary.md")] : [])]) {
      if (existsSync(p)) await writeFile(p, withSection(await readFile(p, "utf8"), PAYMENTS_SECTION, payMd));
    }
    if (existsSync(metaPath)) {
      const m = JSON.parse(await readFile(metaPath, "utf8"));
      m.payments = { latestScan: pay.latestScan, paymentRequiredToday: pay.paymentRequiredToday, http402Today: pay.http402Today, jsonRpcToday: pay.jsonRpcToday, parsedToday: pay.parsedToday, changesToday: pay.changesToday.length, url: `https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/${DATA_BRANCH}/latest/payments.json` };
      await writeFile(metaPath, JSON.stringify(m, null, 1));
    }
    if (process.env.GITHUB_STEP_SUMMARY) {
      const { appendFile } = await import("node:fs/promises");
      await appendFile(process.env.GITHUB_STEP_SUMMARY, `
${payMd}
`);
    }
    log(`payments: ${pay.paymentRequiredToday} servers answered payment-required on ${pay.latestScan} (HTTP 402 ${pay.http402Today}), ${pay.parsedToday} parsed, ${pay.changesToday.length} changes`);
  }
  const okCount = idx.servers.filter((s) => s.lastOk).length;
  log(`servers ${idx.latestRun}: ${idx.servers.length} servers (${okCount} with a successful scan, ${idx.servers.filter((s) => s.scanList === "registry").length} from the registry-wide list) -> ${out}`);
}

const cmds: Record<string, () => Promise<void>> = { bootstrap, prepare, confirm, publish, servers };
const cmd = process.argv[2];
if (!cmds[cmd]) { console.error(`usage: daily.ts <${Object.keys(cmds).join("|")}> ...`); process.exit(2); }
cmds[cmd]().catch((e) => { console.error(e); process.exit(1); });
