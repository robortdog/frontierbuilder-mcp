/**
 * Builds the compact per-server index (drift-data/latest/servers.json) behind the MCP tool
 * check_mcp_server and the /mcp/servers/<slug>/ pages. Pure: callers pass in already-loaded data.
 *
 * Inputs:
 *   - the 2026-12-19 sample scan (results.json servers): every scanned server, incl. auth_required / unreachable
 *   - the daily hash indexes from drift-data (index/<run>.json), oldest first
 *   - a loader for tool-list objects (objects/<sha>.json.gz)
 * Facts only: status, auth as seen, tool counts, write/delete-type tool names, rule ids, 7-day name diff.
 */
import { scanSuspicious, type McpTool } from "./checks.ts";
import { scanInstructions, writeSignal } from "./drift.ts";
import { normalizeUrl } from "./registry.ts";
import { authKind, authSchemeText, type ExpandState } from "./expand.ts";
import type { AuthAdvertised, PaymentAdvertised } from "./probe.ts";
import { descriptionSafety, memoScan, type InstructionsHit } from "./descsafety.ts";
import type { ServerRecord } from "./report.ts";
import { foldPayment, observe, paymentChanges } from "./payments.ts";
import type { PaymentPeriod } from "../../src/paymentfacts.ts";
import { dryRunFacts } from "./dryrun.ts";
import {
  latencyHistoryFrom,
  METHOD_URL,
  SERVER_PARTS,
  LOOKUP_PARTS,
  partOf,
  slugify,
  uptimeFrom,
  isUp,
  urlKey,
  type ServersLookup,
  type ServersPart,
  type AuthSeen,
  type RecentChanges,
  type ScanStatus,
  type ServerFacts,
  type ServersIndex,
} from "../../src/servers.ts";

export interface DailyIndexEntry {
  url: string; name: string; registryId: string; transport: string; status: string; reason?: string;
  sha?: string; toolCount?: number; serverVersion?: string;
  lastOkSha?: string; lastOkRun?: string; lastOkServerVersion?: string;
  httpStatus?: number; initializeMs?: number; toolsListMs?: number; auth?: AuthAdvertised; latencyTries?: number;
  payment?: PaymentAdvertised; answeredTransport?: string;
  instructionsHits?: InstructionsHit[];
  edge?: string[];
}
export interface DailyIndex { run: string; servers: Record<string, DailyIndexEntry> }

export interface BuildInput {
  baselineDate: string;
  baseline: ServerRecord[];
  /** Daily indexes, any order (sorted by run id here). */
  runs: DailyIndex[];
  tools: (sha: string) => McpTool[];
  /** Normalised URLs flagged unstable in the latest run. */
  // (uptime: cohort from the daily index runs, registry list from expand state `days`; see uptimeFrom)
  unstable?: Set<string>;
  generated?: string;
  windowDays?: number;
  /** Registry-wide scan list state (drift-data expand/state.json), appended after the cohort. */
  expanded?: ExpandState | null;
}

/** Latest-scan transport facts shared by both lists. */
function scanFacts(status: ScanStatus, e: { httpStatus?: number; initializeMs?: number; toolsListMs?: number; latencyTries?: number; auth?: AuthAdvertised; payment?: PaymentAdvertised; answeredTransport?: string } | undefined) {
  if (!e) return {};
  const hasLatency = e.initializeMs !== undefined || e.toolsListMs !== undefined;
  return {
    reachable: isUp(status) || e.httpStatus !== undefined,
    ...(e.httpStatus !== undefined ? { httpStatus: e.httpStatus } : {}),
    ...(e.initializeMs !== undefined ? { initializeMs: e.initializeMs } : {}),
    ...(e.toolsListMs !== undefined ? { toolsListMs: e.toolsListMs } : {}),
    ...(hasLatency ? { latencyTries: e.latencyTries ?? 1 } : {}),
    ...(status === "auth_required" && e.auth ? { authScheme: authSchemeText(e.auth) } : {}),
    ...(status === "auth_required" && e.auth?.check ? { authCheck: e.auth.check } : {}),
    ...(status === "payment_required" ? { paymentScheme: e.payment?.scheme ?? "other" } : {}),
    ...(status === "payment_required" && e.payment?.requirements ? { payment: e.payment.requirements } : {}),
    ...(e.answeredTransport && isUp(status) ? { answeredTransport: e.answeredTransport } : {}),
  };
}

const runDate = (run: string) => run.slice(0, 10);

/** Payment history and its day-to-day changes, when there is any. */
function paymentFields(periods: PaymentPeriod[] | undefined) {
  if (!periods?.length) return {};
  return { paymentHistory: periods, paymentChanges: paymentChanges(periods) };
}

/** Cohort: fold the payment observations of every stored daily run (oldest first), the 2026-12-19 sample as the prior day. */
function cohortPayments(r: ServerRecord, baselineDate: string, history: { run: string; e: DailyIndexEntry }[]): PaymentPeriod[] | undefined {
  let periods: PaymentPeriod[] | undefined;
  let prior: { date: string; obs: ReturnType<typeof observe> } | null = { date: baselineDate, obs: observe(r.status, r.payment) };
  for (const { run, e } of history) {
    const obs = observe(e.status, e.payment);
    periods = foldPayment(periods, runDate(run), obs, prior);
    if (obs) prior = { date: runDate(run), obs };
  }
  return periods;
}
const withUptime = (u: ReturnType<typeof uptimeFrom>) => (u ? { uptime7d: u } : {});
const withLatency = (h: ReturnType<typeof latencyHistoryFrom>) => (h ? { latencyHistory: h } : {});
const withDryRun = (tools: McpTool[] | null, f: { writeTools: string[]; destructiveTools: string[] }) => (tools ? { dryRun: dryRunFacts(tools, f.writeTools, f.destructiveTools) } : {});
const asStatus = (s: string): ScanStatus => (s === "ok" || s === "auth_required" || s === "payment_required" || s === "unreachable" ? s : "error");

interface Snap { date: string; names: string[]; version?: string }

const namesKey = (names: string[]) => JSON.stringify([...names].sort());

/** Registry list: okHistory holds change points (list or version); the last one whose sha differs from the one before. */
export function lastShaChange(points: { date: string; sha: string }[]): string | null {
  for (let i = points.length - 1; i > 0; i--) if (points[i].sha !== points[i - 1].sha) return points[i].date;
  return null;
}

export function daysBefore(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

/** Compare the latest successful tool list with the newest one at least `days` old (or the oldest we have). */
export function recentChanges(snaps: Snap[], latestScan: string, days: number): RecentChanges | null {
  if (snaps.length < 2) return null;
  const cur = snaps[snaps.length - 1];
  const target = daysBefore(latestScan, days);
  const older = snaps.filter((s) => s.date <= target);
  let base = older.length ? older[older.length - 1] : snaps[0];
  if (base === cur) base = snaps[0];
  if (base === cur) return null;
  const b = new Set(base.names), c = new Set(cur.names);
  return {
    from: base.date,
    to: cur.date,
    added: cur.names.filter((n) => !b.has(n)).sort(),
    removed: base.names.filter((n) => !c.has(n)).sort(),
    versionFrom: base.version,
    versionTo: cur.version,
    versionChanged: (base.version ?? "") !== (cur.version ?? ""),
  };
}

export function toolFacts(tools: McpTool[]) {
  const writeTools: string[] = [], destructiveTools: string[] = [];
  const rules = new Set<string>();
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name))) {
    const w = writeSignal(t);
    if (w.write) writeTools.push(t.name);
    if (w.destructive) destructiveTools.push(t.name);
    for (const h of scanSuspicious(t)) if (h.severity !== "low") rules.add(h.rule);
    for (const h of scanInstructions(t)) rules.add(h.rule);
  }
  return { toolCount: tools.length, writeTools, destructiveTools, suspiciousRules: [...rules].sort() };
}

function authFrom(lastStatus: ScanStatus, lastStatusDetail: string | undefined, lastOk: string | null, lastScanned: string): { auth: AuthSeen; authEvidence: string } {
  if (lastStatus === "ok") return { auth: "none", authEvidence: `tools/list answered without credentials on ${lastScanned}` };
  if (lastStatus === "auth_required") {
    const ev = `credentials required on ${lastScanned}${lastStatusDetail ? ` (${lastStatusDetail})` : ""}; the scanner does not record whether it is an API key or OAuth`;
    return { auth: "unknown", authEvidence: lastOk ? `${ev}; it answered without credentials on ${lastOk}` : ev };
  }
  if (lastStatus === "payment_required") {
    const ev = `payment offer (HTTP 402) on ${lastScanned}${lastStatusDetail ? ` (${lastStatusDetail})` : ""}; no payment or credentials were tried`;
    return { auth: "unknown", authEvidence: lastOk ? `${ev}; it answered without credentials on ${lastOk}` : ev };
  }
  return {
    auth: "unknown",
    authEvidence: lastOk
      ? `not determined on ${lastScanned} (server did not answer); it answered without credentials on ${lastOk}`
      : "not determined (server never answered)",
  };
}

/** Refused with an advertised scheme: say what was advertised (OAuth only from the server's own published metadata). */
function advertisedAuth(base: { auth: AuthSeen; authEvidence: string }, lastStatus: ScanStatus, a: AuthAdvertised | undefined, lastScanned: string, detail: string | undefined) {
  if (lastStatus !== "auth_required" || !a) return base;
  const kind = authKind(a);
  return {
    auth: kind,
    authEvidence: `credentials required on ${lastScanned}${detail ? ` (${detail})` : ""}; advertised: ${authSchemeText(a)}${kind === "oauth" ? " (from the server's own published metadata; no credentials were tried)" : ""}`,
  };
}

const clip = (s: string | undefined) => (s ? s.replace(/\s+/g, " ").slice(0, 160) : undefined);

export function buildServerIndex(inp: BuildInput): ServersIndex {
  const days = inp.windowDays ?? 7;
  const runs = [...inp.runs].sort((a, b) => a.run.localeCompare(b.run));
  const latest = runs[runs.length - 1];
  const expRun = inp.expanded?.run;
  const latestScan = [latest ? runDate(latest.run) : inp.baselineDate, ...(expRun ? [runDate(expRun)] : [])].sort().pop()!;
  const objCache = new Map<string, McpTool[]>();
  const tools = (h: string) => { let t = objCache.get(h); if (!t) { t = inp.tools(h); objCache.set(h, t); } return t; };

  const scanMemo = memoScan();
  const safety = (hist: { date: string; sha: string }[], extra: Omit<Parameters<typeof descriptionSafety>[0], "toolHistory">) => {
    const d = descriptionSafety({ ...extra, toolHistory: hist.map((p) => ({ date: p.date, tools: tools(p.sha) })), ids: hist.map((p) => p.sha), scan: scanMemo });
    return d ? { descriptionSafety: d } : {};
  };

  const out: ServerFacts[] = [];
  const slugs = new Set<string>();
  const baselineKeys = new Set(inp.baseline.filter((r) => !r.isReference).map((r) => normalizeUrl(r.url)));
  const expandedKeys = new Set(Object.keys(inp.expanded?.servers ?? {}).map(normalizeUrl));
  const emitted = new Set<string>();
  for (const r of inp.baseline) {
    if (r.isReference) continue;
    const k = normalizeUrl(r.url);
    const history = runs.map((x) => ({ run: x.run, e: x.servers[k] })).filter((x) => x.e);
    // Scanned once on 2026-12-19 and now on the registry-wide daily list: the daily entry replaces it.
    if (!history.length && expandedKeys.has(k)) continue;
    emitted.add(k);
    const snaps: Snap[] = [];
    if (r.status === "ok" && r.metrics) {
      snaps.push({ date: inp.baselineDate, names: r.metrics.friendliness.perTool.map((t) => t.name), version: r.serverInfo?.version });
    }
    let lastTools: McpTool[] | null = null;
    let lastSha: string | undefined;
    let lastOk: string | null = r.status === "ok" ? inp.baselineDate : null;
    let lastVersion = r.status === "ok" ? r.serverInfo?.version : undefined;
    // Last tool change: stored lists compare by sha (names, descriptions, schemas); the 2026-12-19 sample by names only.
    let lastToolChange: string | null = null;
    let prevSha: string | undefined;
    let prevNames = r.status === "ok" && r.metrics ? namesKey(r.metrics.friendliness.perTool.map((t) => t.name)) : undefined;
    for (const { run, e } of history) {
      if (e.status !== "ok" || !e.sha) continue;
      const t = tools(e.sha);
      const nk = namesKey(t.map((x) => x.name));
      if (prevSha !== undefined ? e.sha !== prevSha : prevNames !== undefined && nk !== prevNames) lastToolChange = runDate(run);
      prevSha = e.sha;
      prevNames = nk;
      lastTools = t;
      lastSha = e.sha;
      lastOk = runDate(run);
      lastVersion = e.serverVersion;
      const snap = { date: runDate(run), names: t.map((x) => x.name), version: e.serverVersion };
      // Several runs on one day: keep the last one of that day.
      if (snaps.length && snaps[snaps.length - 1].date === snap.date) snaps[snaps.length - 1] = snap;
      else snaps.push(snap);
    }
    const last = history.length ? history[history.length - 1] : null;
    const lastScanned = last ? runDate(last.run) : inp.baselineDate;
    const lastStatus = asStatus(last ? last.e.status : r.status);
    const lastStatusDetail = lastStatus === "ok" ? undefined : clip(last ? last.e.reason : r.reason);

    let facts: Pick<ServerFacts, "toolCount" | "writeTools" | "destructiveTools" | "suspiciousRules">;
    let snap: Pick<ServerFacts, "snapshot" | "toolNames" | "toolsSha">;
    if (lastTools) {
      facts = toolFacts(lastTools);
      snap = { snapshot: "full", toolNames: lastTools.map((t) => t.name).sort(), toolsSha: lastSha };
    } else if (r.status === "ok" && r.metrics) {
      // Only the 2026-12-19 metrics exist (no stored tool list): use what the audit recorded.
      const m = r.metrics;
      const strip = (s: string) => s.replace(/\s*\(.*\)$/, "");
      facts = {
        toolCount: m.toolCount,
        writeTools: m.blastRadius.writeToolNames.map(strip).sort(),
        destructiveTools: [],
        suspiciousRules: [...new Set(m.suspicious.hits.filter((h) => h.severity !== "low").map((h) => h.rule))].sort(),
      };
      snap = { snapshot: "names", toolNames: m.friendliness.perTool.map((t) => t.name).sort() };
    } else {
      facts = { toolCount: null, writeTools: [], destructiveTools: [], suspiciousRules: [] };
      snap = { snapshot: "none", toolNames: [] };
    }

    let slug = slugify(r.registryId || r.name);
    for (let i = 2; slugs.has(slug); i++) slug = `${slugify(r.registryId || r.name)}-${i}`;
    slugs.add(slug);

    // Tool-description safety scan: stored tool lists (first-seen dates from every stored run, and the 2026-12-19
    // audit hits by tool/rule/field), plus the initialize instructions of the latest ok run that checked them.
    const okRuns = history.filter((h) => h.e.status === "ok" && h.e.sha).map((h) => ({ date: runDate(h.run), sha: h.e.sha! }));
    const instrRuns = history.filter((h) => h.e.status === "ok" && h.e.instructionsHits);
    const instrLast = instrRuns[instrRuns.length - 1];
    const instrFirst = new Map<string, string>();
    for (const h of instrRuns) for (const x of h.e.instructionsHits!) if (!instrFirst.has(x.rule)) instrFirst.set(x.rule, runDate(h.run));
    const safetyFacts = lastTools ? safety(okRuns, {
      olderHits: r.status === "ok" && r.metrics ? { date: inp.baselineDate, hits: r.metrics.suspicious.hits } : undefined,
      instructions: instrLast ? { date: runDate(instrLast.run), hits: instrLast.e.instructionsHits!.map((x) => ({ ...x, firstSeen: instrFirst.get(x.rule) ?? runDate(instrLast.run) })) } : null,
    }) : {};

    const unstable = !!(last && inp.unstable?.has(k) && last.run === latest?.run);
    const edgeRun = [...history].reverse().find((h) => Array.isArray(h.e.edge));
    const lastFromLatest = last && last.run === latest?.run ? last.e : undefined;
    out.push({
      slug,
      name: r.name,
      registryId: r.registryId,
      url: r.url,
      transport: r.transport,
      tracking: history.length ? "daily" : "once",
      lastScanned,
      lastStatus,
      ...(lastStatusDetail ? { lastStatusDetail } : {}),
      lastOk,
      ...advertisedAuth(authFrom(lastStatus, lastStatusDetail, lastOk, lastScanned), lastStatus, lastFromLatest?.auth, lastScanned, lastStatusDetail),
      ...(lastVersion ? { serverVersion: lastVersion } : {}),
      ...facts,
      recent: history.length ? recentChanges(snaps, latestScan, days) : null,
      lastToolChange,
      ...(unstable ? { unstable } : {}),
      ...snap,
      scanList: "cohort",
      inSample: true,
      trackedSince: inp.baselineDate,
      ...scanFacts(lastStatus, lastFromLatest),
      ...paymentFields(cohortPayments(r, inp.baselineDate, history)),
      ...withUptime(history.length ? uptimeFrom(history.filter((h) => h.e.status !== "skipped").map((h) => ({ date: runDate(h.run), up: isUp(h.e.status) })), latestScan) : undefined),
      ...withLatency(latencyHistoryFrom(history.map((h) => ({ date: runDate(h.run), initializeMs: h.e.initializeMs, toolsListMs: h.e.toolsListMs })), latestScan)),
      ...(edgeRun ? { edge: { date: runDate(edgeRun.run), providers: edgeRun.e.edge! } } : {}),
      ...withDryRun(lastTools, facts),
      ...safetyFacts,
    });
  }
  for (const st of Object.values(inp.expanded?.servers ?? {}).sort((a, b) => a.url.localeCompare(b.url))) {
    if (emitted.has(normalizeUrl(st.url))) continue;
    const lastStatus = asStatus(st.status);
    const lastPoint = st.okHistory[st.okHistory.length - 1];
    const lastTools = lastPoint ? tools(lastPoint.sha) : null;
    const snaps: Snap[] = st.okHistory.map((p) => ({ date: p.date, names: tools(p.sha).map((x) => x.name), version: p.version }));
    if (lastPoint && st.lastOk && st.lastOk > lastPoint.date) snaps.push({ date: st.lastOk, names: snaps[snaps.length - 1].names, version: lastPoint.version });
    let slug = slugify(st.registryId || st.name);
    for (let i = 2; slugs.has(slug); i++) slug = `${slugify(st.registryId || st.name)}-${i}`;
    slugs.add(slug);
    const detail = lastStatus === "ok" ? undefined : clip(st.reason);
    const auth = advertisedAuth(authFrom(lastStatus, detail, st.lastOk, st.lastScanned), lastStatus, st.auth, st.lastScanned, detail);
    const tf = lastTools ? toolFacts(lastTools) : { toolCount: null, writeTools: [], destructiveTools: [], suspiciousRules: [] };
    out.push({
      slug,
      name: st.name,
      registryId: st.registryId,
      url: st.url,
      transport: st.transport,
      tracking: "daily",
      lastScanned: st.lastScanned,
      lastStatus,
      ...(detail ? { lastStatusDetail: detail } : {}),
      lastOk: st.lastOk,
      ...auth,
      ...(lastPoint?.version ?? st.serverVersion ? { serverVersion: lastPoint?.version ?? st.serverVersion } : {}),
      ...tf,
      recent: recentChanges(snaps, latestScan, days),
      lastToolChange: lastShaChange(st.okHistory),
      ...(lastTools ? { snapshot: "full" as const, toolNames: lastTools.map((t) => t.name).sort(), toolsSha: lastPoint!.sha } : { snapshot: "none" as const, toolNames: [] }),
      scanList: "registry",
      ...(baselineKeys.has(normalizeUrl(st.url)) ? { inSample: true } : {}),
      trackedSince: st.firstScanned,
      ...scanFacts(lastStatus, st),
      ...paymentFields(st.paymentHistory),
      ...withUptime(uptimeFrom((st.days ?? []).map(([date, up]) => ({ date, up: up === 1 })), latestScan)),
      ...withLatency(latencyHistoryFrom((st.lat ?? []).map(([date, i, t]) => ({ date, initializeMs: i, toolsListMs: t })), latestScan)),
      ...(st.edge ? { edge: st.edge } : {}),
      ...withDryRun(lastTools, tf),
      ...(lastTools ? safety(st.okHistory, { instructions: st.instructionsChecked ? { date: st.instructionsChecked, hits: st.instructionsHits ?? [] } : null }) : {}),
    });
  }
  out.sort((a, b) => a.slug.localeCompare(b.slug));
  return {
    generated: inp.generated ?? new Date().toISOString(),
    latestRun: latest?.run ?? inp.baselineDate,
    latestScan,
    baselineScan: inp.baselineDate,
    methodUrl: METHOD_URL,
    servers: out,
  };
}

/**
 * Split layout for drift-data/latest/: servers.json keeps the whole 2026-12-19 sample, daily cohort included (same shape as
 * before, so older readers keep working) plus `parts` / `lookup`; registry-wide servers go to
 * servers/part-NNN.json by partOf(url), and servers/lookup.json holds [name, registryId, host] for name matching.
 */
export function splitIndex(idx: ServersIndex, count = SERVER_PARTS, lookupCount = LOOKUP_PARTS): { index: ServersIndex; parts: ServersPart[]; lookup: ServersLookup; lookupParts: ServersLookup[] } {
  // The 2026-12-19 sample stays in servers.json even after it joins the registry-wide list (stable pages).
  const inMain = (s: ServerFacts) => s.scanList !== "registry" || !!s.inSample;
  const main = idx.servers.filter(inMain);
  const reg = idx.servers.filter((s) => !inMain(s));
  const parts: ServersPart[] = Array.from({ length: count }, (_, part) => ({ part, latestScan: idx.latestScan, servers: [] }));
  for (const s of reg) parts[partOf(s.url, count)].servers.push(s);
  const lookup: ServersLookup = { latestScan: idx.latestScan, fields: ["name", "registryId", "host"], rows: reg.map((s) => [s.name, s.registryId, urlKey(s.url)?.split("/")[0] ?? ""]) };
  // Same rows split into lookupCount files (by part number, so a row's file is stable), read in parallel by the Worker.
  // servers/lookup.json is still written for Workers deployed before lookupParts (drop it once all read lookupParts).
  const lookupParts: ServersLookup[] = Array.from({ length: lookupCount }, () => ({ latestScan: idx.latestScan, fields: lookup.fields, rows: [] }));
  reg.forEach((s, i) => lookupParts[partOf(s.url, count) % lookupCount].rows.push(lookup.rows[i]));
  return {
    index: {
      ...idx, servers: main, parts: { count, path: "servers/part-{n}.json", total: reg.length }, lookup: "servers/lookup.json",
      lookupParts: { count: lookupCount, path: "servers/lookup-{n}.json", total: reg.length },
    },
    parts,
    lookup,
    lookupParts,
  };
}
