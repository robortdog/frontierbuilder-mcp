/**
 * Registry-wide expansion of the daily scan (pure: no I/O, so it is unit-tested directly).
 *
 * The fixed drift cohort (589 servers, audit/results/2026-12-19 sample) is untouched. On top of it, each daily run:
 *   1. discovery: reads the official registry (version=latest) and lists every remote server that is not templated,
 *      not in the cohort and not opted out;
 *   2. growth: adds up to `add` of the not-yet-scanned ones to the scan list, most recently published first;
 *   3. scans the whole scan list read-only (initialize + tools/list), sharded by host so the
 *      one-request-per-host rule holds across parallel jobs;
 *   4. merges the day's records into a compact per-server state that feeds latest/servers.json.
 */
import type { McpTool } from "./checks.ts";
import { normalizeUrl, type RegistryEntry, type Target } from "./registry.ts";
import type { AuthAdvertised, PaymentAdvertised, ProbeStatus } from "./probe.ts";
import { foldPayment, observe } from "./payments.ts";
import type { PaymentPeriod } from "../../src/paymentfacts.ts";
import { carryInstructions, type InstructionsHit } from "./descsafety.ts";

// ---------------------------------------------------------------------------
// Scan list
// ---------------------------------------------------------------------------

export interface ScanEntry {
  url: string;
  transport: "streamable-http" | "sse";
  registryId: string;
  name: string;
  /** Registry publishedAt of the listed version when it was added (ISO), used for ordering only. */
  publishedAt?: string;
  /** Run id on which it joined the scan list. */
  added: string;
  /** Run id on which it was last seen in the registry listing. */
  listed: string;
}

export interface ScanList { version: 1; updated: string; servers: ScanEntry[] }

export const emptyScanList = (): ScanList => ({ version: 1, updated: "", servers: [] });

/** Opt-out list: one entry per line, `#` comments. A host (`example.com`, also covers subdomains), a URL, or a registry name. */
export function parseOptOut(text: string): { hosts: string[]; urls: Set<string>; names: Set<string> } {
  const hosts: string[] = [], urls = new Set<string>(), names = new Set<string>();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, "").trim();
    if (!line) continue;
    if (/^https?:\/\//i.test(line)) urls.add(normalizeUrl(line));
    else if (line.includes("/")) names.add(line.toLowerCase());
    else hosts.push(line.toLowerCase().replace(/^\*\./, "").replace(/\.$/, ""));
  }
  return { hosts, urls, names };
}

export const hostOfUrl = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return ""; } };

export function isOptedOut(o: ReturnType<typeof parseOptOut>, t: { url: string; registryId: string; alsoListedAs?: string[] }): boolean {
  if (o.urls.has(normalizeUrl(t.url))) return true;
  if ([t.registryId, ...(t.alsoListedAs ?? [])].some((n) => o.names.has(n.toLowerCase()))) return true;
  const h = hostOfUrl(t.url);
  return o.hosts.some((x) => h === x || h.endsWith("." + x));
}

/** Registry publishedAt per server name (latest version). */
export function publishedAtByName(latest: RegistryEntry[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const e of latest) {
    const off = e._meta?.["io.modelcontextprotocol.registry/official"];
    const p = off?.publishedAt ?? off?.updatedAt;
    if (typeof p === "string") m.set(e.server.name, p);
  }
  return m;
}

export interface GrowthInput {
  list: ScanList;
  /** Registry targets from selectTargets (one per unique URL). */
  targets: Target[];
  publishedAt: Map<string, string>;
  /** Normalised URLs of the fixed drift cohort: never added here (they are scanned by the drift job). */
  cohort: Set<string>;
  optOut: ReturnType<typeof parseOptOut>;
  /** Max new servers this run. */
  add: number;
  run: string;
}

export interface GrowthResult {
  list: ScanList;
  added: ScanEntry[];
  /** Servers on today's scan list (listed today, not opted out). */
  today: ScanEntry[];
  /** Eligible remote servers not yet on the list after this run. */
  pending: number;
  eligible: number;
  removedOptOut: number;
  delisted: number;
}

export function growScanList(g: GrowthInput): GrowthResult {
  const byUrl = new Map(g.list.servers.map((s) => [normalizeUrl(s.url), { ...s }]));
  let removedOptOut = 0;
  // Opt-outs apply to servers already on the list too.
  for (const [k, s] of byUrl) if (isOptedOut(g.optOut, s)) { byUrl.delete(k); removedOptOut++; }
  const listedToday = new Set<string>();
  const fresh: (ScanEntry & { k: string })[] = [];
  let eligible = 0;
  for (const t of g.targets) {
    if (t.templated) continue;
    const k = normalizeUrl(t.url);
    if (g.cohort.has(k) || isOptedOut(g.optOut, t)) continue;
    eligible++;
    listedToday.add(k);
    const cur = byUrl.get(k);
    if (cur) {
      // Keep the URL as listed today (transport or display name may change between versions).
      Object.assign(cur, { listed: g.run, transport: t.transport, registryId: t.registryId, name: t.name });
      continue;
    }
    fresh.push({ k, url: t.url, transport: t.transport, registryId: t.registryId, name: t.name, publishedAt: g.publishedAt.get(t.registryId), added: g.run, listed: g.run });
  }
  // Most recently published first; ties broken by URL so the order is deterministic.
  fresh.sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "") || a.k.localeCompare(b.k));
  const added = fresh.slice(0, Math.max(0, g.add)).map(({ k: _k, ...e }) => e);
  for (const e of added) byUrl.set(normalizeUrl(e.url), e);
  const servers = [...byUrl.values()].sort((a, b) => a.added.localeCompare(b.added) || a.url.localeCompare(b.url));
  const today = servers.filter((s) => listedToday.has(normalizeUrl(s.url)));
  return {
    list: { version: 1, updated: g.run, servers },
    added,
    today,
    pending: fresh.length - added.length,
    eligible,
    removedOptOut,
    delisted: servers.length - today.length,
  };
}

// ---------------------------------------------------------------------------
// Sharding
// ---------------------------------------------------------------------------

/** FNV-1a 32-bit. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

// Platforms where each subdomain is a different tenant: keep the tenant name as the rate key there.
const MULTI_TENANT = [
  "workers.dev", "pages.dev", "vercel.app", "netlify.app", "github.io", "onrender.com", "fly.dev", "herokuapp.com",
  "up.railway.app", "railway.app", "a.run.app", "run.app", "azurewebsites.net", "azurecontainerapps.io", "amazonaws.com",
  "on.aws", "cloudfront.net", "ngrok-free.app", "ngrok.app", "ngrok.io", "deno.dev", "deno.net", "replit.app", "repl.co",
  "glitch.me", "supabase.co", "firebaseapp.com", "web.app", "appspot.com", "koyeb.app", "modal.run", "hf.space",
  "trycloudflare.com", "web.val.run", "val.run", "loca.lt", "sevalla.app", "zeabur.app", "fastmcp.app",
  "manus.space", "lovable.app", "bolt.host", "ondigitalocean.app",
];
// Two-label public suffixes (co.uk, com.au, ...).
const SLD = /^(co|com|net|org|gov|edu|ac|or|ne|go)$/;

/**
 * Rate-limit key: the registrable domain (approximate eTLD+1), so many subdomains served by one backend
 * (a.example.io, b.example.io) are probed one at a time. On multi-tenant platforms the tenant label is kept
 * (x.workers.dev and y.workers.dev are different operators).
 */
export function rateKey(url: string): string {
  const h = hostOfUrl(url) || url;
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return h;
  const labels = h.split(".");
  for (const suf of MULTI_TENANT) {
    if (h === suf) return h;
    if (h.endsWith("." + suf)) return labels.slice(-(suf.split(".").length + 1)).join(".");
  }
  const n = labels.length >= 3 && SLD.test(labels[labels.length - 2]) && labels[labels.length - 1].length === 2 ? 3 : 2;
  return labels.slice(-n).join(".");
}

/** Shard by rate key, so every URL behind one site lands in the same job (one request at a time, globally). */
export const shardOf = (url: string, shards: number) => fnv1a(rateKey(url)) % shards;

/** Shards needed so each one probes at most `perShard` servers, capped at `max`. */
export const shardCount = (n: number, perShard = 1500, max = 60) => Math.max(1, Math.min(max, Math.ceil(n / perShard)));

export function splitShards<T extends { url: string }>(items: T[], shards: number): T[][] {
  const out: T[][] = Array.from({ length: shards }, () => []);
  for (const it of items) out[shardOf(it.url, shards)].push(it);
  return out;
}

// ---------------------------------------------------------------------------
// Daily records and per-server state
// ---------------------------------------------------------------------------

/** One probe of one server on one day (records.jsonl of a shard). */
export interface DayRecord {
  url: string; transport: string; registryId: string; name: string;
  status: ProbeStatus | "not_scanned";
  reason?: string;
  httpStatus?: number;
  ms?: number;
  initializeMs?: number;
  toolsListMs?: number;
  auth?: AuthAdvertised;
  /** payment_required only: what the HTTP 402 offered (added 2027-01-01). */
  payment?: PaymentAdvertised;
  /** Transport that answered when the registry's one answered 404/405 (added 2027-01-01). */
  answeredTransport?: string;
  toolCount?: number;
  sha?: string;
  serverVersion?: string;
  protocolVersion?: string;
  /** Tool-description safety hits in the initialize instructions (added 2026-12-29; status ok only). */
  instructionsHits?: InstructionsHit[];
  /** CDN / edge providers proven by documented response headers; [] = HTTP answer without one (added 2027-01-01). */
  edge?: string[];
}

export interface OkPoint { date: string; sha: string; version?: string }

export interface ServerState {
  url: string; transport: string; registryId: string; name: string;
  firstScanned: string;
  lastScanned: string;
  status: ProbeStatus;
  reason?: string;
  httpStatus?: number;
  initializeMs?: number;
  toolsListMs?: number;
  auth?: AuthAdvertised;
  payment?: PaymentAdvertised;
  /**
   * Payment terms per run of scan days (added 2027-01-01), oldest first: starts the first time a payment-required
   * answer is seen (seeded with the previous answered day), at most MAX_PAYMENT_PERIODS. See audit/src/payments.ts.
   */
  paymentHistory?: PaymentPeriod[];
  answeredTransport?: string;
  toolCount?: number;
  serverVersion?: string;
  lastOk: string | null;
  /** Tool-description safety hits in the instructions of the latest ok scan that checked them, with first-seen dates. */
  instructionsHits?: (InstructionsHit & { firstSeen: string })[];
  /** Date of that scan (added 2026-12-29). */
  instructionsChecked?: string;
  /** Successful tool lists, one point per change ("this list from this date on"), oldest first, at most HISTORY_MAX. */
  okHistory: OkPoint[];
  /**
   * One entry per day this server was actually scanned (added 2026-12-29, never backfilled), oldest first, at most
   * DAYS_MAX: [date, 1 = answered (ok, credentials challenge or payment offer) / 0 = did not answer]. Feeds the 7-day uptime.
   */
  days?: [string, 0 | 1][];
  /**
   * Latency history (added 2027-01-01, never backfilled): one entry per day with a latency figure, oldest first, at
   * most LAT_MAX: [date, initialize ms or null, tools/list ms or null]. Feeds the 7- and 30-day medians.
   */
  lat?: [string, number | null, number | null][];
  /** Edge providers of the latest scan that got an HTTP answer, and its date (added 2027-01-01). */
  edge?: EdgeSeen;
}

/** CDN / edge providers proven by documented response headers on `date`; [] = HTTP answer without one (unknown). */
export interface EdgeSeen { date: string; providers: string[] }

export interface ExpandState { version: 1; run: string; servers: Record<string, ServerState> }

export const HISTORY_MAX = 12;
export const DAYS_MAX = 14;
export const LAT_MAX = 30;

/** Fold one day's records into the state. Servers not scanned today keep their previous facts. */
export function mergeDay(prev: ExpandState | null, records: DayRecord[], run: string): ExpandState {
  const date = run.slice(0, 10);
  const servers: Record<string, ServerState> = { ...(prev?.servers ?? {}) };
  for (const r of records) {
    if (r.status === "not_scanned") continue;
    const k = normalizeUrl(r.url);
    const p = servers[k];
    const okHistory = [...(p?.okHistory ?? [])];
    if (r.status === "ok" && r.sha) {
      const last = okHistory[okHistory.length - 1];
      const point = { date, sha: r.sha, ...(r.serverVersion ? { version: r.serverVersion } : {}) };
      // Change points only: a point means "this list (and version) from this date on".
      const same = last && last.sha === r.sha && (last.version ?? "") === (r.serverVersion ?? "");
      if (!same) {
        if (last && last.date === date) okHistory[okHistory.length - 1] = point;
        else okHistory.push(point);
      }
      while (okHistory.length > HISTORY_MAX) okHistory.shift();
    }
    const paymentHistory = foldPayment(p?.paymentHistory, date, observe(r.status, r.payment), p ? { date: p.lastScanned, obs: observe(p.status, p.payment) } : null);
    servers[k] = {
      url: r.url, transport: r.transport, registryId: r.registryId, name: r.name,
      firstScanned: p?.firstScanned ?? date,
      lastScanned: date,
      status: r.status,
      ...(r.reason ? { reason: r.reason.replace(/\s+/g, " ").slice(0, 160) } : {}),
      ...(r.httpStatus !== undefined ? { httpStatus: r.httpStatus } : {}),
      ...(r.initializeMs !== undefined ? { initializeMs: r.initializeMs } : {}),
      ...(r.toolsListMs !== undefined ? { toolsListMs: r.toolsListMs } : {}),
      ...(r.auth ? { auth: r.auth } : {}),
      ...(r.payment ? { payment: r.payment } : {}),
      ...(paymentHistory?.length ? { paymentHistory } : {}),
      ...(r.answeredTransport ? { answeredTransport: r.answeredTransport } : {}),
      ...(r.status === "ok" ? { toolCount: r.toolCount, serverVersion: r.serverVersion } : { toolCount: p?.toolCount, serverVersion: p?.serverVersion }),
      lastOk: r.status === "ok" ? date : p?.lastOk ?? null,
      ...(r.status === "ok" && r.instructionsHits
        ? { instructionsHits: carryInstructions(r.instructionsHits, p?.instructionsHits, date), instructionsChecked: date }
        : p?.instructionsChecked ? { instructionsHits: p.instructionsHits ?? [], instructionsChecked: p.instructionsChecked } : {}),
      okHistory,
      days: r.status === "skipped" ? p?.days ?? [] : pushDay(p?.days ?? [], date, r.status === "ok" || r.status === "auth_required" || r.status === "payment_required"),
      ...latFields(p, date, r),
      ...(r.edge ? { edge: { date, providers: r.edge } } : p?.edge ? { edge: p.edge } : {}),
    };
  }
  return { version: 1, run, servers };
}

/**
 * Latency history with today's figures appended (same day: replaced); unchanged when today has none. State written
 * before `lat` existed starts from its latest figures, on the day they were measured (lastScanned).
 */
function latFields(p: ServerState | undefined, date: string, r: DayRecord): Pick<ServerState, "lat"> {
  const prev: ServerState["lat"] = p?.lat ?? (p && (p.initializeMs !== undefined || p.toolsListMs !== undefined) ? [[p.lastScanned, p.initializeMs ?? null, p.toolsListMs ?? null]] : undefined);
  const has = r.initializeMs !== undefined || r.toolsListMs !== undefined;
  if (!has) return prev?.length ? { lat: prev } : {};
  const out = (prev ?? []).filter(([d]) => d !== date);
  out.push([date, r.initializeMs ?? null, r.toolsListMs ?? null]);
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return { lat: out.slice(-LAT_MAX) };
}

/** Append (or, same day, replace) one day's outcome; keep the newest DAYS_MAX days. */
function pushDay(days: [string, 0 | 1][], date: string, up: boolean): [string, 0 | 1][] {
  const out = days.filter(([d]) => d !== date);
  out.push([date, up ? 1 : 0]);
  out.sort((a, b) => a[0].localeCompare(b[0]));
  return out.slice(-DAYS_MAX);
}

/** Never-scanned first, then oldest lastScanned; stable otherwise. */
export function orderByLastScanned<T extends { url: string }>(items: T[], state: ExpandState | null): T[] {
  const last = (u: string) => state?.servers[normalizeUrl(u)]?.lastScanned ?? "";
  return items.map((x, i) => ({ x, i, d: last(x.url) })).sort((a, b) => a.d.localeCompare(b.d) || a.i - b.i).map((y) => y.x);
}

/**
 * At most `max` servers per rate key (site) in one day's scan, keeping the input order (least recently scanned
 * first), so a site with thousands of listings gets the same daily load as before and rotates through its list
 * over several days instead of taking one job's whole time budget. 0 or less = no cap.
 */
export function capPerSite<T extends { url: string }>(items: T[], max: number, keyOf: (url: string) => string = rateKey): { kept: T[]; deferred: number; sites: [string, number][] } {
  if (!(max > 0)) return { kept: items, deferred: 0, sites: [] };
  const seen = new Map<string, number>();
  const over = new Map<string, number>();
  const kept: T[] = [];
  for (const it of items) {
    const k = keyOf(it.url);
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n <= max) kept.push(it);
    else over.set(k, (over.get(k) ?? 0) + 1);
  }
  return { kept, deferred: items.length - kept.length, sites: [...over].sort((a, b) => b[1] - a[1]) };
}

// ---------------------------------------------------------------------------
// Dead sites and rate limits during a shard scan (2027-01-01)
// ---------------------------------------------------------------------------

/** A probe that ended on a network timeout (our 10 s request timeout or a connect timeout). */
export const isTimeout = (p: { status: string; reason?: string }) =>
  p.status === "unreachable" && /^(timeout|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)\b/.test(p.reason ?? "");

/**
 * Timeouts in a row per site. After `after` of them, the site's remaining servers get one try instead of
 * try + retry: on 2026-12-31 textforagents.com timed out on 128 of its 130 servers, each costing 10 s + 1.5 s + 10 s
 * in the site's one slot, so shard 32 took 48 min instead of ~10. Every server is still probed; one answer resets it.
 */
export class SiteTimeouts {
  private readonly streak = new Map<string, number>();
  constructor(private readonly after = 3) {}
  retries(site: string, normal: number): number { return (this.streak.get(site) ?? 0) >= this.after ? 0 : normal; }
  record(site: string, timedOut: boolean): void { this.streak.set(site, timedOut ? (this.streak.get(site) ?? 0) + 1 : 0); }
}

/**
 * HTTP 429 is the site telling us to slow down, not a fact about the server: record the day as `not_scanned`
 * (previous facts kept, no down day) instead of `error`. On 2026-12-31, 82 of the 2,187 errors were 429s (50 on
 * usefulapi.io), and all 4 sampled usefulapi.io 429s answered tools/list when re-probed on 2027-01-01.
 */
export function rateLimitedRecord(rec: DayRecord): DayRecord {
  if (rec.httpStatus !== 429 || rec.status === "ok" || rec.status === "auth_required" || rec.status === "payment_required") return rec;
  return { url: rec.url, transport: rec.transport, registryId: rec.registryId, name: rec.name, status: "not_scanned", reason: `rate limited: ${rec.reason ?? "HTTP 429"}`.slice(0, 300), httpStatus: 429, ms: rec.ms };
}

// ---------------------------------------------------------------------------
// Auth wording for servers.json
// ---------------------------------------------------------------------------

/** Short text for the advertised scheme, e.g. "Bearer; OAuth protected-resource metadata lists https://auth.example". */
export function authSchemeText(a: AuthAdvertised | undefined): string | undefined {
  if (!a) return undefined;
  const parts: string[] = [];
  if (a.schemes.length) parts.push(a.schemes.join(", "));
  if (a.authorizationServers?.length) parts.push(`OAuth protected-resource metadata lists ${a.authorizationServers.join(", ")}`);
  else if (a.check?.prmOk && a.check.authorizationServer) parts.push(`OAuth protected-resource metadata lists ${a.check.authorizationServer}`);
  else if (a.resourceMetadata) parts.push(`advertises OAuth protected-resource metadata${a.metadataError ? ` (not readable: ${a.metadataError})` : ""}`);
  return parts.length ? parts.join("; ").slice(0, 240) : "no scheme advertised";
}

/** OAuth only when the server's own published metadata names an authorization server. Otherwise unknown. */
export function authKind(a: AuthAdvertised | undefined): "oauth" | "unknown" {
  return a?.authorizationServers?.length || a?.check?.prmOk ? "oauth" : "unknown";
}

// ---------------------------------------------------------------------------
// Runtime summary
// ---------------------------------------------------------------------------

export interface ShardMeta { shard: number; shards: number; planned: number; scanned: number; notScanned: number; seconds: number; counts: Record<string, number>; backoffs?: number;
  /** HTTP 429 answers recorded as not_scanned (2027-01-01). */
  rateLimited?: number;
  /** Probes sent without a retry because their site had timed out 3 times in a row (2027-01-01). */
  singleTry?: number;
  authChecks?: import("./authcheck.ts").AuthCheckCounts;
  /** Seconds spent on the server probes alone (2027-01-02), and the agent-readability pass after them (readability.ts). */
  probeSeconds?: number;
  readability?: { hosts: number; checked: number; skipped: number; seconds: number } }

export function runtimeTable(metas: ShardMeta[]): string {
  const rows = [...metas].sort((a, b) => a.shard - b.shard);
  const total = rows.reduce((a, m) => a + m.scanned, 0);
  const max = rows.reduce((a, m) => Math.max(a, m.seconds), 0);
  return [
    "| shard | planned | scanned | not scanned (time budget) | seconds | ok | auth_required | payment_required | unreachable | error | skipped | readability hosts | readability s |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|",
    ...rows.map((m) => `| ${m.shard} | ${m.planned} | ${m.scanned} | ${m.notScanned} | ${m.seconds} | ${m.counts.ok ?? 0} | ${m.counts.auth_required ?? 0} | ${m.counts.payment_required ?? 0} | ${m.counts.unreachable ?? 0} | ${m.counts.error ?? 0} | ${m.counts.skipped ?? 0} | ${m.readability ? m.readability.checked : ""} | ${m.readability ? m.readability.seconds : ""} |`),
    "",
    `${rows.length} shards, ${total} servers scanned; slowest shard ${max} s.`,
  ].join("\n");
}

/**
 * Servers per CDN / edge provider in one day's records (a server behind two counts for both), plus `unknown` (HTTP
 * answer without a documented header) and `noHttpAnswer` (DNS, timeout, connection; or a record from before 2027-01-01).
 */
export function edgeCounts(records: { status: string; edge?: string[] }[]): { providers: Record<string, number>; unknown: number; noHttpAnswer: number; scanned: number } {
  const providers: Record<string, number> = {};
  let unknown = 0, noHttpAnswer = 0, scanned = 0;
  for (const r of records) {
    if (r.status === "not_scanned" || r.status === "skipped") continue;
    scanned++;
    if (!r.edge) noHttpAnswer++;
    else if (!r.edge.length) unknown++;
    else for (const p of r.edge) providers[p] = (providers[p] ?? 0) + 1;
  }
  return { providers: Object.fromEntries(Object.entries(providers).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))), unknown, noHttpAnswer, scanned };
}

export function edgeLine(e: ReturnType<typeof edgeCounts>): string {
  const p = Object.entries(e.providers).map(([k, v]) => `${k} ${v}`).join(", ") || "none";
  return `CDN / edge providers (documented response headers) over ${e.scanned} scanned servers: ${p}; unknown ${e.unknown}; no HTTP answer ${e.noHttpAnswer}.`;
}

/** Tool names of a stored list (used by the index builder). */
export const toolNames = (t: McpTool[]) => t.map((x) => x.name).sort();
