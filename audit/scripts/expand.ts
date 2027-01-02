/**
 * Registry-wide expansion of the daily MCP scan. Runs next to the fixed drift cohort (daily.ts / rescan.ts),
 * which it never changes. Used by .github/workflows/mcp-drift.yml (jobs expand-plan, expand-scan, expand-merge).
 *
 *   plan  --data D --baseline <2026-12-19 results.json> --out P [--optout audit/optout.txt] [--add 5000]
 *         [--sample N] [--per-shard 1500] [--max-shards 60] [--max-per-site 300] [--registry <cached listing.json>]
 *         Reads the registry (version=latest), grows the scan list (D/expand/scanlist.json) by up to --add (default 5000;
 *         the workflow passes 10000) not-yet-scanned remote servers (most recently published first), keeps at most
 *         --max-per-site (default 300) servers of one site in today's scan (least recently scanned first), writes
 *         P/scanlist.json, P/plan.json and P/shard-<i>.json (sharded by host).
 *   scan  --plan P --shard I --out S [--budget-min 100] [--concurrency 5]
 *         Read-only probe of one shard: initialize + notifications/initialized + tools/list only. Never calls a
 *         tool, never sends credentials. 10 s timeout, 1 retry, one request per host at a time. When refused, it
 *         records the status and what the server advertised (WWW-Authenticate; the protected-resource metadata
 *         document only if the server's own challenge names it), then runs the OAuth discovery check
 *         (audit/src/authcheck.ts: read-only GETs of RFC 9728 / RFC 8414 metadata, no login; --no-auth-check skips it). Writes S/records.jsonl, S/objects/, S/meta.json.
 *         Then the agent-readability pass on the plan's hosts-<I>.json (audit/src/readability.ts; --no-readability
 *         skips it): S/readability.jsonl.
 *   readability --plan P --shard I --out S [--limit N] [--concurrency 5]
 *         The agent-readability pass alone (audit/src/readability.ts) on the plan's hosts-<I>.json (dry runs, timing).
 *   merge --data D --plan P --scans <dir of shard outputs> [--run RUN]
 *         Folds the day into D/expand/state.json.gz, copies new tool-list objects to D/objects/, writes
 *         D/expand/scanlist.json and D/expand/runs/<run>.json, and prints the per-shard runtime table.
 *
 * Data branch additions (drift-data):
 *   expand/scanlist.json     the scan list (who, since when)
 *   expand/state.json.gz     latest facts per server (status, HTTP status, latencies, advertised auth, tool-list history,
 *                            and `days`: one [date, answered 1/0] per day actually scanned, for the 7-day uptime)
 *   expand/runs/<run>.json   per-run totals and shard runtimes
 *   objects/<sha>.json.gz    tool lists, shared with the cohort (same canonical form)
 */
import { appendFile, copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { canonicalTools, DRIFT_REVIEW_PENDING } from "../src/drift.ts";
import { probe } from "../src/probe.ts";
import { authCheckCounts, authCheckLine, checkAuth, type AsFacts } from "../src/authcheck.ts";
import { scanInstructionsText } from "../src/descsafety.ts";
import { appendSerial, hostPool, readJsonl, SiteBusy, withSite } from "../src/pool.ts";
import {
  appendTrend, checkHost, dayChecks, distinctOrigins, MAX_HOSTS_PER_SITE, foldReadability, readabilityCounts, readabilityMarkdown, trendRow, READABILITY_SOURCES,
  type HostCheck, type ReadabilityState, type Trend,
} from "../src/readability.ts";
import { fetchRegistry, normalizeUrl, selectTargets, type RegistryEntry } from "../src/registry.ts";
import type { ServerRecord } from "../src/report.ts";
import {
  capPerSite, edgeCounts, edgeLine, emptyScanList, isTimeout, rateLimitedRecord, SiteTimeouts, growScanList, orderByLastScanned, rateKey, mergeDay, parseOptOut, publishedAtByName, runtimeTable, shardCount, splitShards,
  type DayRecord, type ExpandState, type ScanEntry, type ScanList, type ShardMeta,
} from "../src/expand.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const need = (n: string) => { const v = arg(n); if (!v) throw new Error(`--${n} is required`); return v; };
const num = (n: string, d: number) => { const v = arg(n); return v === undefined || v === "" ? d : Number(v); };
const t0 = Date.now();
const log = (s: string) => process.stderr.write(`[expand +${((Date.now() - t0) / 1000).toFixed(0)}s] ${s}\n`);
const ghOut = async (s: string) => { if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, s + "\n"); };
const ghSummary = async (s: string) => { if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, s + "\n"); };
const readJson = async <T>(p: string, d: T): Promise<T> => (existsSync(p) ? JSON.parse(await readFile(p, "utf8")) as T : d);
const runId = () => arg("run") ?? new Date().toISOString().slice(0, 10);

async function plan() {
  const data = need("data"), out = need("out"), baselinePath = need("baseline");
  const run = runId();
  const sample = num("sample", 0);
  const add = sample > 0 ? Math.min(num("add", 5000), sample) : num("add", 5000);
  await mkdir(out, { recursive: true });

  const optPath = arg("optout") ?? "audit/optout.txt";
  const optOut = parseOptOut(existsSync(optPath) ? await readFile(optPath, "utf8") : "");
  const base = JSON.parse(await readFile(baselinePath, "utf8")) as { servers: ServerRecord[] };
  // The cohort the drift job re-scans: same rule as rescan.ts.
  const cohort = new Set(base.servers.filter((s) => s.status === "ok" && !s.isReference).map((s) => normalizeUrl(s.url)));

  const cached = arg("registry");
  const entries: RegistryEntry[] = cached ? JSON.parse(await readFile(cached, "utf8")) : await fetchRegistry(log);
  const { targets, latest, withRemotes } = selectTargets(entries);
  log(`registry: ${entries.length} entries, ${latest.length} latest names, ${withRemotes} with remotes, ${targets.length} unique remote URLs`);

  const list = await readJson<ScanList>(join(data, "expand", "scanlist.json"), emptyScanList());
  const g = growScanList({ list, targets, publishedAt: publishedAtByName(latest), cohort, optOut, add, run });
  // Least recently scanned first (never scanned first of all), so a shard that hits its time budget
  // leaves different servers for tomorrow instead of the same tail every day.
  const statePath = join(data, "expand", "state.json.gz");
  const state = existsSync(statePath) ? JSON.parse(gunzipSync(await readFile(statePath)).toString("utf8")) as ExpandState : null;
  let today = orderByLastScanned(g.today, state);
  // Per-site daily cap (default 300, about what usefulapi.io got on 2026-12-29 with 47 HTTP 429s): the rest of a
  // big site waits for the next days, least recently scanned first.
  const cap = capPerSite(today, num("max-per-site", 300));
  today = cap.kept;
  if (sample > 0) {
    // Dry run: the newly added servers first, topped up from today's list (least recently scanned first) once the
    // whole registry is on the list and nothing new is left (never persisted by the workflow).
    const addedKeys = new Set(g.added.map((e) => normalizeUrl(e.url)));
    const fresh = today.filter((e) => addedKeys.has(normalizeUrl(e.url)));
    today = [...fresh, ...today.filter((e) => !addedKeys.has(normalizeUrl(e.url)))].slice(0, sample);
  }
  const shards = shardCount(today.length, num("per-shard", 1500), num("max-shards", 60));
  const parts = splitShards(today, shards);
  for (let i = 0; i < shards; i++) await writeFile(join(out, `shard-${i}.json`), JSON.stringify(parts[i]));
  await writeFile(join(out, "scanlist.json"), JSON.stringify(g.list));
  // Agent-readability check (audit/src/readability.ts): the distinct hosts of today's servers (registry list + the
  // drift cohort), once per host per day, in the shard that holds the host's site. Hosts already checked today are left out.
  const rdPath = join(data, "readability", "state.json.gz");
  const rd = existsSync(rdPath) ? JSON.parse(gunzipSync(await readFile(rdPath)).toString("utf8")) as ReadabilityState : null;
  const checkedToday = new Set(Object.entries(rd?.hosts ?? {}).filter(([, h]) => h.lastChecked === run).map(([k]) => k));
  const cohortUrls = sample > 0 ? [] : base.servers.filter((s) => s.status === "ok" && !s.isReference).map((s) => s.url);
  const { origins, deferred: readabilityDeferred } = distinctOrigins([...today.map((e) => e.url), ...cohortUrls], {
    checkedToday, lastChecked: (h) => rd?.hosts[h]?.lastChecked, siteOf: rateKey, maxPerSite: num("readability-per-site", MAX_HOSTS_PER_SITE),
  });
  const hostParts = splitShards(origins.map((url) => ({ url })), shards);
  for (let i = 0; i < shards; i++) await writeFile(join(out, `hosts-${i}.json`), JSON.stringify(hostParts[i].map((h) => h.url)));
  const info = {
    run, sample: sample || undefined, registryEntries: entries.length, latestNames: latest.length, withRemotes, uniqueRemoteUrls: targets.length,
    eligible: g.eligible, cohort: cohort.size, onList: g.list.servers.length, today: today.length, added: g.added.length,
    pending: g.pending, siteCap: num("max-per-site", 300), deferredSiteCap: cap.deferred, cappedSites: cap.sites.slice(0, 10),
    removedOptOut: g.removedOptOut, delisted: g.delisted, shards, shardSizes: parts.map((p) => p.length),
    optOutEntries: optOut.hosts.length + optOut.urls.size + optOut.names.size,
    readabilityHosts: origins.length, readabilityDeferredSiteCap: readabilityDeferred, readabilityCheckedToday: checkedToday.size, readabilityHostsPerShard: hostParts.map((p) => p.length), seconds: Math.round((Date.now() - t0) / 1000),
  };
  await writeFile(join(out, "plan.json"), JSON.stringify(info, null, 1));
  await ghOut(`shards=${JSON.stringify(Array.from({ length: shards }, (_, i) => i))}`);
  await ghOut(`today=${today.length}`);
  await ghSummary(`### Registry expansion plan ${run}\n\n\`\`\`json\n${JSON.stringify(info, null, 1)}\n\`\`\``);
  log(`plan: ${JSON.stringify(info)}`);
}

const sha = (s: string) => createHash("sha256").update(s).digest("hex");

async function scan() {
  const planDir = need("plan"), out = need("out");
  const shard = Number(need("shard"));
  const budgetMs = num("budget-min", 100) * 60_000;
  const deadline = t0 + budgetMs;
  const items = JSON.parse(await readFile(join(planDir, `shard-${shard}.json`), "utf8")) as ScanEntry[];
  const info = JSON.parse(await readFile(join(planDir, "plan.json"), "utf8")) as { shards: number };
  await mkdir(join(out, "objects"), { recursive: true });
  const recPath = join(out, "records.jsonl");
  const done = new Set((await readJsonl<DayRecord>(recPath)).map((r) => normalizeUrl(r.url)));
  const queue = items.filter((t) => !done.has(normalizeUrl(t.url)));
  log(`shard ${shard}/${info.shards}: ${items.length} servers, ${queue.length} to probe, budget ${budgetMs / 60_000} min`);
  const counts: Record<string, number> = {};
  let n = 0, notScanned = 0, backoffs = 0, rateLimited = 0, singleTry = 0;
  const siteTimeouts = new SiteTimeouts(3);
  const asCache = new Map<string, Promise<AsFacts>>();
  const authCheck = !process.argv.includes("--no-auth-check");
  await hostPool(queue, num("concurrency", 5), async (t) => {
    const base = { url: t.url, transport: t.transport, registryId: t.registryId, name: t.name };
    if (Date.now() > deadline) {
      notScanned++;
      await appendSerial(recPath, JSON.stringify({ ...base, status: "not_scanned" } satisfies DayRecord) + "\n");
      return;
    }
    const site = rateKey(t.url);
    // A site that timed out 3 times in a row gets one try per server (no retry) until it answers again.
    const retries = siteTimeouts.retries(site, 1);
    if (retries === 0) singleTry++;
    const p = await probe(t.url, t.transport, { timeoutMs: 10_000, retries, readAuthMetadata: true });
    siteTimeouts.record(site, isTimeout(p));
    // Refused: OAuth discovery check (read-only metadata GETs, no login; see audit/src/authcheck.ts). Not after a 429/503.
    if (authCheck && p.status === "auth_required" && p.httpStatus !== 429 && p.httpStatus !== 503) {
      p.auth = { ...(p.auth ?? { schemes: [] }), check: await checkAuth(t.url, p.auth, { timeoutMs: 10_000, siteOf: rateKey, heldSite: site, asCache }) };
    }
    let rec: DayRecord = {
      ...base, status: p.status, reason: p.reason, httpStatus: p.httpStatus, ms: p.ms,
      initializeMs: p.initializeMs, toolsListMs: p.toolsListMs, auth: p.auth, payment: p.payment,
      ...(p.fallbackFrom ? { answeredTransport: p.transport } : {}),
      ...(p.edge ? { edge: p.edge } : {}),
      serverVersion: p.serverInfo?.version, protocolVersion: p.protocolVersion,
    };
    if (p.status === "ok" && p.tools) {
      // Tool-description safety scan of the initialize instructions this probe already read (hits only, not the text).
      rec.instructionsHits = scanInstructionsText(p.instructions);
      const canon = canonicalTools(p.tools);
      rec.sha = sha(canon);
      rec.toolCount = p.tools.length;
      const obj = join(out, "objects", `${rec.sha}.json.gz`);
      if (!existsSync(obj)) await writeFile(obj, gzipSync(canon, { level: 9 }));
    }
    // HTTP 429: told to slow down, so no fact about the server today (not_scanned keeps its previous facts).
    rec = rateLimitedRecord(rec);
    if (rec.status === "not_scanned") rateLimited++;
    await appendSerial(recPath, JSON.stringify(rec) + "\n");
    // Told to slow down: hold this site's slot for 30 s before its next server.
    if (p.httpStatus === 429 || p.httpStatus === 503) { backoffs++; await new Promise((r) => setTimeout(r, 30_000)); }
    counts[rec.status] = (counts[rec.status] ?? 0) + 1;
    if (++n % 100 === 0) log(`${n}/${queue.length} ${JSON.stringify(counts)}`);
  }, rateKey);
  const probeSeconds = Math.round((Date.now() - t0) / 1000);
  const readability = process.argv.includes("--no-readability") ? undefined : await readabilityPass(planDir, shard, out, deadline, num("concurrency", 5));
  const authChecks = authCheckCounts(await readJsonl<DayRecord>(recPath));
  const meta: ShardMeta = { shard, shards: info.shards, planned: items.length, scanned: n + done.size, notScanned, seconds: Math.round((Date.now() - t0) / 1000), counts, backoffs, rateLimited, singleTry, authChecks, probeSeconds, readability };
  await writeFile(join(out, "meta.json"), JSON.stringify(meta, null, 1));
  await ghSummary(`Shard ${shard}/${info.shards}: ${meta.scanned} scanned, ${notScanned} not scanned (time budget), ${meta.seconds} s, ${JSON.stringify(counts)}`);
  log(`shard ${shard} done: ${JSON.stringify(meta)}`);
}

/**
 * Agent-readability pass of one shard: the plan's hosts-<shard>.json, one host per site at a time (same pool and site
 * keys as the probes), each file once, 5 s timeout, no retries. Hosts past the time budget are recorded as skipped.
 */
async function readabilityPass(planDir: string, shard: number, out: string, deadline: number, concurrency: number, limit = Infinity) {
  const hostsPath = join(planDir, `hosts-${shard}.json`);
  if (!existsSync(hostsPath)) return undefined;
  const t = Date.now();
  const origins = (JSON.parse(await readFile(hostsPath, "utf8")) as string[]).slice(0, limit);
  const path = join(out, "readability.jsonl");
  const done = new Set((await readJsonl<HostCheck>(path)).map((h) => h.host));
  const date = runId();
  const queue = origins.filter((o) => !done.has(new URL(o).host.toLowerCase())).map((url) => ({ url }));
  let checked = 0, skipped = 0;
  // A site that answered HTTP 429 / 503 gets no more readability GETs today (its other hosts are left for tomorrow).
  const limitedSites = new Set<string>();
  await hostPool(queue, concurrency, async ({ url }) => {
    let h: HostCheck;
    const host = new URL(url).host.toLowerCase();
    if (Date.now() > deadline) { skipped++; h = { host, date, skipped: "time budget", files: {} }; }
    else if (limitedSites.has(rateKey(url))) { skipped++; h = { host, date, skipped: "site rate limited", files: {} }; }
    else {
      const held = rateKey(url);
      h = await checkHost(url, date, {
        onSite: (u, fn) => withSite(rateKey(u), fn, held).catch((e) => {
          if (e instanceof SiteBusy) return { status: null, error: "site busy" } as Awaited<ReturnType<typeof fn>>;
          throw e;
        }),
      });
      checked++;
      if (/^HTTP (429|503)$/.test(h.skipped ?? "")) limitedSites.add(rateKey(url));
    }
    await appendSerial(path, JSON.stringify(h) + "\n");
  }, rateKey);
  const seconds = Math.round((Date.now() - t) / 1000);
  log(`readability: ${checked} hosts checked, ${skipped} skipped (time budget or site rate limited), ${seconds} s`);
  return { hosts: origins.length, checked: checked + done.size, skipped, seconds };
}

async function merge() {
  const data = need("data"), planDir = need("plan"), scans = need("scans");
  const info = JSON.parse(await readFile(join(planDir, "plan.json"), "utf8")) as { run: string; shards: number } & Record<string, unknown>;
  const run = arg("run") ?? info.run;
  const records: DayRecord[] = [];
  const metas: ShardMeta[] = [];
  const hostChecks: HostCheck[] = [];
  let newObjects = 0;
  await mkdir(join(data, "objects"), { recursive: true });
  for (const d of (await readdir(scans, { withFileTypes: true })).filter((x) => x.isDirectory()).map((x) => join(scans, x.name))) {
    if (!existsSync(join(d, "meta.json"))) { log(`skip ${d}: no meta.json (shard did not finish)`); continue; }
    metas.push(JSON.parse(await readFile(join(d, "meta.json"), "utf8")));
    records.push(...await readJsonl<DayRecord>(join(d, "records.jsonl")));
    hostChecks.push(...await readJsonl<HostCheck>(join(d, "readability.jsonl")));
    const od = join(d, "objects");
    if (existsSync(od)) for (const f of await readdir(od)) {
      if (!existsSync(join(data, "objects", f))) { await copyFile(join(od, f), join(data, "objects", f)); newObjects++; }
    }
  }
  const missing = Array.from({ length: info.shards }, (_, i) => i).filter((i) => !metas.some((m) => m.shard === i));
  const statePath = join(data, "expand", "state.json.gz");
  const prev = existsSync(statePath) ? JSON.parse(gunzipSync(await readFile(statePath)).toString("utf8")) as ExpandState : null;
  const state = mergeDay(prev, records, run);
  await mkdir(join(data, "expand", "runs"), { recursive: true });
  await writeFile(statePath, gzipSync(JSON.stringify(state), { level: 9 }));
  await copyFile(join(planDir, "scanlist.json"), join(data, "expand", "scanlist.json"));
  const counts: Record<string, number> = {};
  for (const r of records) counts[r.status] = (counts[r.status] ?? 0) + 1;
  const authChecks = authCheckCounts(records);
  // HTTP 429 over the whole run (recorded as not_scanned, see rateLimitedRecord), and 30 s back-offs after a 429/503.
  const rateLimited = records.filter((r) => r.httpStatus === 429 && r.status === "not_scanned").length;
  const backoffs = metas.reduce((a, m) => a + (m.backoffs ?? 0), 0);
  const edge = edgeCounts(records);
  const summary = { run, plan: info, scanned: records.filter((r) => r.status !== "not_scanned").length, counts, rateLimited, backoffs, authChecks, edge, newObjects, missingShards: missing, shards: metas.sort((a, b) => a.shard - b.shard) };
  // A second run on the same UTC date keeps the first summary: runs/<run>.<HHMM>.json (as the drift index does).
  const runFile = existsSync(join(data, "expand", "runs", `${run}.json`)) ? `${run}.${new Date().toISOString().slice(11, 16).replace(":", "")}` : run;
  await writeFile(join(data, "expand", "runs", `${runFile}.json`), JSON.stringify(summary, null, 1));
  const rdSummary = hostChecks.length ? await mergeReadability(data, hostChecks, run, runFile) : null;
  const table = runtimeTable(metas);
  await ghSummary(`### Registry expansion ${run}\n\n${table}\n\nStatuses: \`${JSON.stringify(counts)}\`. HTTP 429 (rate limited, recorded as not_scanned): ${rateLimited}; 30 s back-offs after 429/503: ${backoffs}. New tool-list objects: ${newObjects}. ${edgeLine(edge)} ${missing.length ? `Missing shards: ${missing.join(", ")}.` : "All shards reported."} Servers in state: ${Object.keys(state.servers).length}.\n\n${authCheckLine(authChecks)}`);
  log(`merge ${run}: ${records.length} records, ${newObjects} new objects, ${Object.keys(state.servers).length} servers in state; missing shards ${missing.join(",") || "none"}`);
  if (rdSummary) await ghSummary(rdSummary);
  process.stdout.write(table + "\n");
}

/**
 * Fold the day's readability checks into drift-data:
 *   readability/state.json.gz     latest facts per host and file (status, JSON valid, spec version, hash, first seen, last changed)
 *   readability/runs/<run>.json   the day's counts
 *   readability/trend.json        one row per day, grows (adoption history; it cannot be backfilled)
 *   latest/readability.json       the day's counts + per-host facts of hosts with at least one file answering 2xx
 */
async function mergeReadability(data: string, checks: HostCheck[], run: string, runFile: string): Promise<string> {
  const dir = join(data, "readability");
  await mkdir(join(dir, "runs"), { recursive: true });
  const statePath = join(dir, "state.json.gz");
  const prev = existsSync(statePath) ? JSON.parse(gunzipSync(await readFile(statePath)).toString("utf8")) as ReadabilityState : null;
  const state = foldReadability(prev, checks, run);
  await writeFile(statePath, gzipSync(JSON.stringify(state), { level: 9 }));
  const day = dayChecks(prev, checks, run);
  const counts = readabilityCounts(day, run, state);
  await writeFile(join(dir, "runs", `${runFile}.json`), JSON.stringify(counts, null, 1));
  const trend = appendTrend(await readJson<Trend | null>(join(dir, "trend.json"), null), trendRow(counts));
  await writeFile(join(dir, "trend.json"), JSON.stringify(trend, null, 1));
  const today = new Set(day.filter((c) => Object.keys(c.files).length).map((c) => c.host));
  const hosts = Object.entries(state.hosts)
    .filter(([k, h]) => today.has(k) && [...Object.values(h.files), ...(h.listedCards ?? [])].some((f) => f && f.status !== null && f.status >= 200 && f.status <= 299))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([host, h]) => ({ host, ...h }));
  await mkdir(join(data, "latest"), { recursive: true });
  await writeFile(join(data, "latest", "readability.json"), JSON.stringify({
    latestScan: run, counts, trend: "readability/trend.json", hosts,
    method: "Read-only GETs of /.well-known/ai-catalog.json, /.well-known/mcp/server-card.json (plus server cards the catalog lists, at most 3) and /llms.txt on each distinct host of the remote MCP servers scanned that day; one request per file per host per day, 5 s timeout, no retries, stopped on HTTP 429/503. Facts only, no scores.",
    sources: READABILITY_SOURCES,
  }));
  log(`readability ${run}: ${counts.hostsChecked} hosts checked, ${counts.hostsWithAny} with a valid file, trend rows ${trend.rows.length}`);
  return readabilityMarkdown(counts);
}

/** Markdown sample of today's registry-list rows in servers.json (for the Actions summary). */
async function sample() {
  const file = need("servers");
  type Idx = { latestScan: string; servers: (import("../../src/servers.ts").ServerFacts)[]; parts?: { count: number; path: string } };
  const idx = JSON.parse(await readFile(file, "utf8")) as Idx;
  // Split layout: registry-wide servers are in the part files next to servers.json.
  if (idx.parts) {
    for (let n = 0; n < idx.parts.count; n++) {
      const p = join(file, "..", idx.parts.path.replace("{n}", String(n).padStart(3, "0")));
      if (existsSync(p)) idx.servers.push(...(JSON.parse(await readFile(p, "utf8")) as Idx).servers);
    }
  }
  const reg = idx.servers.filter((s) => s.scanList === "registry");
  const today = reg.filter((s) => s.lastScanned === idx.latestScan);
  // Rules still under review stay out of this public table, which names servers (DRIFT_REVIEW_PENDING).
  const shownRules = (r: string[]) => r.filter((x) => !DRIFT_REVIEW_PENDING.has(x));
  const esc = (v: unknown) => String(v ?? "").replace(/\|/g, "\\|");
  const by: Record<string, number> = {};
  for (const s of idx.servers) by[s.scanList ?? "?"] = (by[s.scanList ?? "?"] ?? 0) + 1;
  const st: Record<string, number> = {};
  for (const s of today) st[s.lastStatus] = (st[s.lastStatus] ?? 0) + 1;
  process.stdout.write([
    "### servers.json", "",
    `${idx.servers.length} servers ${JSON.stringify(by)}, ${Buffer.byteLength(JSON.stringify(idx))} bytes, latestScan ${idx.latestScan}. Registry list scanned today: ${today.length} ${JSON.stringify(st)}.`, "",
    "| URL | status | HTTP | initialize ms | tools/list ms | tries | 7-day uptime | advertised auth | PRM / AS / S256 / DCR | tools | description-safety rules | CDN / edge | dry-run style tools |", "|---|---|---:|---:|---:|---:|---|---|---|---:|---|---|---:|",
    ...today.slice(0, num("n", 25)).map((s) => `| ${esc(s.url)} | ${s.lastStatus} | ${s.httpStatus ?? ""} | ${s.initializeMs ?? ""} | ${s.toolsListMs ?? ""} | ${s.latencyTries ?? ""} | ${s.uptime7d ? (s.uptime7d.pct !== null ? `${s.uptime7d.pct}%` : `${s.uptime7d.daysUp} of ${s.uptime7d.daysScanned} days`) : ""} | ${esc(s.authScheme ?? (s.lastStatus === "ok" ? "none" : ""))} | ${s.authCheck ? [s.authCheck.prmOk, s.authCheck.asReachable, s.authCheck.pkceS256, s.authCheck.dcr].map((v) => (v === null ? "-" : v ? "yes" : "no")).join(" / ") : ""} | ${s.toolCount ?? ""} | ${s.descriptionSafety ? (shownRules(s.descriptionSafety.rules).length ? esc(shownRules(s.descriptionSafety.rules).join(", ")) : "none") : ""} | ${s.edge ? (s.edge.providers.length ? s.edge.providers.join(", ") : "unknown") : ""} | ${s.dryRun ? s.dryRun.toolCount : ""} |`),
    "",
  ].join("\n"));
}

/** Readability pass alone for one shard (dry runs and measurements): writes S/readability.jsonl and S/meta.json. */
async function readabilityOnly() {
  const planDir = need("plan"), out = need("out");
  const shard = Number(need("shard"));
  await mkdir(out, { recursive: true });
  const info = JSON.parse(await readFile(join(planDir, "plan.json"), "utf8")) as { shards: number };
  const r = await readabilityPass(planDir, shard, out, t0 + num("budget-min", 100) * 60_000, num("concurrency", 5), num("limit", Infinity));
  const meta: ShardMeta = { shard, shards: info.shards, planned: 0, scanned: 0, notScanned: 0, seconds: Math.round((Date.now() - t0) / 1000), counts: {}, readability: r };
  await writeFile(join(out, "meta.json"), JSON.stringify(meta, null, 1));
}

const cmds: Record<string, () => Promise<void>> = { plan, scan, merge, sample, readability: readabilityOnly };
const cmd = process.argv[2];
if (!cmds[cmd]) { console.error(`usage: expand.ts <${Object.keys(cmds).join("|")}> ...`); process.exit(2); }
cmds[cmd]().catch((e) => { console.error(e); process.exit(1); });
