// Per-server MCP scan facts (check_mcp_server). Pure data + matching + formatting, no Workers APIs,
// so it can be unit-tested in plain Node and imported by the audit index builder.
//
// The index is a generated artifact (audit/scripts/daily.ts `servers`), published daily to
// drift-data/latest/servers.json. It only holds what our own read-only scanner observed:
// no scores, ratings or judgements.

import { ATTRIBUTION, editDistance, normalize } from "./radar";
import { paymentChangeText, paymentFactsText, type PaymentChange, type PaymentFacts, type PaymentPeriod } from "./paymentfacts";
import { paymentRequiredKind, paymentRequiredKindText } from "./paymentkind";

export const METHOD_URL = "https://frontierbuilder.ai/mcp/servers/#method";
export const SERVERS_PAGE_URL = "https://frontierbuilder.ai/mcp/servers/";

/** How the scanner saw authentication. api_key / oauth are reserved: the scanner does not record the scheme yet. */
export type AuthSeen = "none" | "api_key" | "oauth" | "unknown";
/** payment_required (added 2027-01-01): HTTP 402 with a payment offer for the caller (e.g. x402). */
export type ScanStatus = "ok" | "auth_required" | "payment_required" | "unreachable" | "error";

export interface RecentChanges {
  /** Date of the earlier scan compared (YYYY-MM-DD). */
  from: string;
  /** Date of the later scan compared (YYYY-MM-DD). */
  to: string;
  added: string[];
  removed: string[];
  versionFrom?: string;
  versionTo?: string;
  versionChanged: boolean;
}

export interface ServerFacts {
  slug: string;
  name: string;
  registryId: string;
  url: string;
  transport: string;
  /** "daily": in the drift cohort, re-scanned every day. "once": only scanned in the 2026-12-19 sample. */
  tracking: "daily" | "once";
  /** Date of the most recent scan of this server, whatever the outcome. */
  lastScanned: string;
  lastStatus: ScanStatus;
  /** Scanner's reason for a non-ok status, e.g. "initialize: HTTP 401 + WWW-Authenticate". */
  lastStatusDetail?: string;
  /** Date of the most recent scan where tools/list answered, or null if it never did. */
  lastOk: string | null;
  auth: AuthSeen;
  authEvidence: string;
  serverVersion?: string;
  /** From the most recent successful tools/list; null if it never answered. */
  toolCount: number | null;
  /** Write-type tools (annotations or name/description verb), including the delete-type ones. */
  writeTools: string[];
  /** Subset of writeTools classified destructive/delete-type (destructiveHint=true or a destructive verb such as delete/cancel/transfer). */
  destructiveTools: string[];
  /** Distinct suspicious-text / instruction-like rule ids hit (medium and high rules only). */
  suspiciousRules: string[];
  recent: RecentChanges | null;
  /** Tool list differed between two back-to-back calls in the latest daily run. */
  unstable?: boolean;
  /**
   * What we kept of the latest successful tools/list: "full" = the whole list is stored as
   * drift-data objects/<toolsSha>.json.gz; "names" = only tool names (2026-12-19 sample metrics);
   * "none" = tools/list never answered. Optional: indexes built before 2026-12-27 lack it.
   */
  snapshot?: "full" | "names" | "none";
  /** Tool names from the latest successful tools/list, sorted. */
  toolNames?: string[];
  /** sha256 (hex) of the canonical JSON of the latest stored tool list (snapshot "full" only). */
  toolsSha?: string;
  // Added 2026-12-28 with the registry-wide expansion. All optional: older indexes lack them.
  /** Which scan list the server is on: the fixed 2026-12-19 cohort, or the growing registry-wide list. */
  scanList?: "cohort" | "registry";
  /** In the 2026-12-19 sample of 1,000 (kept in servers.json and on the site even after joining the registry list). */
  inSample?: boolean;
  /** First daily scan (registry list) or the cohort baseline date. */
  trackedSince?: string;
  /** The latest scan got an HTTP answer (any status) or a full MCP answer. */
  reachable?: boolean;
  /** HTTP status of the last response in the latest scan. */
  httpStatus?: number;
  /**
   * Latency of initialize / of all tools/list pages in the latest scan, ms. Since 2026-12-29: the median of
   * `latencyTries` back-to-back tries (3 for the cohort, 1 for the registry-wide list), measured from a GitHub
   * Actions runner (one region); not the latency a user will see.
   */
  initializeMs?: number;
  toolsListMs?: number;
  /** How many tries the latency figures are the median of (absent in indexes built before 2026-12-29: 1 try). */
  latencyTries?: number;
  /** When refused: the scheme the server itself advertised (WWW-Authenticate / its published OAuth protected-resource metadata). */
  authScheme?: string;
  /** OAuth discovery check of the latest scan (only for servers that refused with auth_required; added 2026-12-29). */
  authCheck?: AuthCheckFacts;
  /** payment_required only: what the HTTP 402 offered, "x402" (x402 protocol) or "other" (added 2027-01-01). */
  paymentScheme?: "x402" | "other";
  /**
   * payment_required only: the payment requirements the server published in the latest scan, parsed as published
   * (x402 v1 body, x402 v2 PAYMENT-REQUIRED header, x402 JSON-RPC error data). Added 2027-01-01; absent when not parsed.
   */
  payment?: PaymentFacts;
  /** Payment terms per run of scan days, oldest first (only for servers that answered payment-required at least once). */
  paymentHistory?: PaymentPeriod[];
  /** Day-to-day payment changes derived from paymentHistory (payTo, network or asset, amount, newly / no longer required). */
  paymentChanges?: PaymentChange[];
  /**
   * The transport that answered in the latest scan when it is not the registry's: the listed one answered 404/405 and
   * the other one (SSE vs streamable HTTP) answered (added 2027-01-01).
   */
  answeredTransport?: string;
  /** Rolling uptime over the 7 days ending on the index's latestScan, from stored daily scans only (added 2026-12-29). */
  uptime7d?: Uptime7d;
  /**
   * Tool-description safety scan (added 2026-12-29): the check_tool_description text rules run on every tool name,
   * description and parameter description of the latest stored tool list, and on the server's initialize
   * `instructions`. Absent when no full tool list is stored. Facts only: a hit is a signal, not an accusation.
   */
  descriptionSafety?: DescriptionSafety;
  /**
   * Date (YYYY-MM-DD) of the most recent successful scan whose tool list differed from the previous successful scan
   * (tool names, descriptions or input schemas: the stored list's sha256; the 2026-12-19 sample compares names only).
   * null = no change seen since tracking started. Added 2027-01-01: absent in older indexes.
   */
  lastToolChange?: string | null;
  // Added 2027-01-01. All optional: older indexes lack them.
  /**
   * Medians of the daily latency figures (initializeMs / toolsListMs of each scanned day, last scan of the day) over
   * the 7 and 30 days ending on latestScan. Same runner caveat as initializeMs. Never backfilled.
   */
  latencyHistory?: LatencyHistory;
  /** CDN / edge providers proven by a documented response header in the latest scan with an HTTP answer. */
  edge?: EdgeSeen;
  /**
   * Tools whose inputSchema has a top-level dry-run / preview / confirm / validate-only style parameter (by name,
   * see audit/src/dryrun.ts). Absent when no full tool list is stored.
   */
  dryRun?: DryRunFacts;
}

export interface LatencyWindow {
  /** First and last day of the window (YYYY-MM-DD, UTC), inclusive. */
  from: string;
  to: string;
  /** Days in the window with a latency figure. */
  days: number;
  /** Median over those days, ms; null when no day had that figure. */
  initializeMs: number | null;
  toolsListMs: number | null;
}

export interface LatencyHistory { d7: LatencyWindow | null; d30: LatencyWindow | null }

/** Median of the numbers (mean of the middle two for an even count), rounded to whole ms; null if empty. */
export function medianMs(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

/** 7- and 30-day medians from per-day figures (oldest first; a later entry for the same day wins). */
export function latencyHistoryFrom(points: { date: string; initializeMs?: number | null; toolsListMs?: number | null }[], latestScan: string): LatencyHistory | undefined {
  const byDay = new Map<string, { i: number | null; t: number | null }>();
  for (const p of points) {
    if (p.date > latestScan) continue;
    const i = typeof p.initializeMs === "number" ? p.initializeMs : null, t = typeof p.toolsListMs === "number" ? p.toolsListMs : null;
    if (i === null && t === null) continue;
    byDay.set(p.date, { i, t });
  }
  const win = (n: number): LatencyWindow | null => {
    const d = new Date(`${latestScan}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - (n - 1));
    const from = d.toISOString().slice(0, 10);
    const xs = [...byDay].filter(([day]) => day >= from).map(([, v]) => v);
    if (!xs.length) return null;
    return {
      from, to: latestScan, days: xs.length,
      initializeMs: medianMs(xs.map((x) => x.i).filter((x): x is number => x !== null)),
      toolsListMs: medianMs(xs.map((x) => x.t).filter((x): x is number => x !== null)),
    };
  };
  const d7 = win(7), d30 = win(30);
  return d7 || d30 ? { d7, d30 } : undefined;
}

export function latencyHistoryText(h: LatencyHistory | undefined): string | null {
  if (!h) return null;
  const one = (label: string, w: LatencyWindow | null) => {
    if (!w) return `${label}: no figures`;
    const parts = [w.initializeMs !== null ? `initialize ${w.initializeMs} ms` : null, w.toolsListMs !== null ? `tools/list ${w.toolsListMs} ms` : null].filter(Boolean);
    return `${label}: ${parts.join(", ")} (median of ${w.days} day(s) with a figure, ${w.from} to ${w.to})`;
  };
  return `${one("7 days", h.d7)}; ${one("30 days", h.d30)}; from a GitHub Actions runner in one region, not your latency`;
}

/** CDN / edge providers proven by documented response headers on `date`; [] = HTTP answer without one (unknown). */
export interface EdgeSeen { date: string; providers: string[] }

export const EDGE_NAMES: Record<string, string> = {
  cloudflare: "Cloudflare", vercel: "Vercel", fastly: "Fastly", cloudfront: "Amazon CloudFront", netlify: "Netlify",
  fly: "Fly.io", render: "Render", "azure-front-door": "Azure Front Door",
};

export function edgeText(e: EdgeSeen | undefined): string | null {
  if (!e) return null;
  if (!e.providers.length) return `unknown (no documented CDN/edge response header seen on ${e.date})`;
  return `${e.providers.map((p) => EDGE_NAMES[p] ?? p).join(", ")} (documented response header seen on ${e.date})`;
}

export type DryRunKind = "dry_run" | "preview" | "confirm" | "validate_only";

export interface DryRunFacts {
  /** Tools with at least one such parameter. */
  toolCount: number;
  /** Write/delete-type tools (writeTools) / destructive/delete-type tools (destructiveTools) that have one. */
  writeToolCount: number;
  destructiveToolCount: number;
  /** Per tool (sorted by name; at most DRY_RUN_MAX_TOOLS): the matching parameter names and their kind. */
  tools: { tool: string; params: { name: string; kind: DryRunKind }[] }[];
}

export const DRY_RUN_MAX_TOOLS = 100;

export function dryRunText(d: DryRunFacts | undefined, writeTools: number, destructiveTools: number): string | null {
  if (!d) return null;
  if (!d.toolCount) return "0 tools";
  const shown = d.tools.slice(0, 10).map((t) => `${t.tool} (${t.params.map((p) => `${p.name}: ${p.kind}`).join(", ")})`);
  return `${d.toolCount} tool(s); write/delete-type tools with one: ${d.writeToolCount} of ${writeTools}, destructive/delete-type: ${d.destructiveToolCount} of ${destructiveTools}. ${shown.join("; ")}${d.toolCount > shown.length ? `; +${d.toolCount - shown.length} more` : ""}`;
}

/** One rule hit of the tool-description safety scan (audit/src/descsafety.ts). */
export interface DescriptionSafetyHit {
  rule: string;
  ruleSet: "suspicious_text" | "instruction_like";
  /** checks.ts severity (high/medium); null for the instruction-like rules, which have none. */
  severity: "high" | "medium" | null;
  /** Tool name; null for a hit in the server's initialize instructions. */
  tool: string | null;
  /** "name", "description", "param:<path>" or "instructions". */
  where: string;
  /** Matched text with a little context, at most 120 characters; invisible characters shown as <U+XXXX>. */
  excerpt: string;
  /** First stored scan (YYYY-MM-DD) in which this rule matched this tool/field; for older data, the oldest we have. */
  firstSeen: string;
}

export interface DescriptionSafety {
  /** Date the rule set last changed (src/describecheck.ts RULESET_DATE). */
  rulesetDate: string;
  /** Date of the tool list that was checked (the latest successful tools/list). */
  toolsChecked: string | null;
  /** Date of the latest scan whose initialize instructions were checked; null = not checked yet. */
  instructionsChecked: string | null;
  /** Hits in total (hits is capped at DESCRIPTION_SAFETY_MAX_HITS). */
  hitCount: number;
  /** Distinct rule ids over all hits, sorted. */
  rules: string[];
  hits: DescriptionSafetyHit[];
}

export const DESCRIPTION_SAFETY_MAX_HITS = 25;

export function descriptionSafetyText(d: DescriptionSafety | undefined, maxShown = 10): string {
  if (!d) return "not checked (no stored tool list)";
  const scope = [
    d.toolsChecked ? `tool list of ${d.toolsChecked}` : null,
    d.instructionsChecked ? `server instructions of ${d.instructionsChecked}` : "server instructions not checked yet",
  ].filter(Boolean).join("; ");
  if (!d.hitCount) return `no known patterns found (${scope}; rule set ${d.rulesetDate})`;
  const shown = d.hits.slice(0, maxShown).map((h) =>
    `${h.rule} in ${h.tool === null ? "server instructions" : `${h.tool} (${h.where})`}: "${h.excerpt}" (first seen ${h.firstSeen})`);
  const more = d.hitCount > shown.length ? `; +${d.hitCount - shown.length} more` : "";
  return `${d.hitCount} pattern hit(s) (${scope}; rule set ${d.rulesetDate}): ${shown.join("; ")}${more}. A hit is a pattern match, not a judgement of the server or its author.`;
}

/**
 * OAuth discovery facts for a server that refused the scanner (audit/src/authcheck.ts, added 2026-12-29). Read-only
 * GETs of the published metadata (RFC 9728 protected-resource metadata, RFC 8414 / OIDC discovery). No login,
 * no client registration, no tokens. Facts only.
 */
export interface AuthCheckFacts {
  /** Protected-resource metadata parsed and names at least one authorization server. */
  prmOk: boolean;
  /** Where the protected-resource metadata URL came from: the WWW-Authenticate hint, or the well-known path. */
  prmSource: "header" | "well-known" | "none";
  /** URL the metadata was read from (or the last one tried). */
  prmUrl?: string;
  prmError?: string;
  /** First authorization server (issuer) the metadata names. */
  authorizationServer?: string;
  /** Authorization server metadata fetched and parsed; null = not checked (no authorization server named). */
  asReachable: boolean | null;
  asMetadataUrl?: string;
  asError?: string;
  /** code_challenge_methods_supported includes "S256"; null = not determined (metadata not read). */
  pkceS256: boolean | null;
  /** registration_endpoint present (dynamic client registration advertised); null = not determined. */
  dcr: boolean | null;
}

/**
 * Up = the server answered our daily scan: tools/list answered ("ok") or it refused with a credentials
 * challenge ("auth_required") or a payment offer ("payment_required", HTTP 402). Down = unreachable (DNS, timeout,
 * connection) or error (HTTP 5xx, protocol error).
 */
export interface Uptime7d {
  /** First and last day of the window (YYYY-MM-DD, UTC), 7 days inclusive. */
  from: string;
  to: string;
  /** Days in the window with a daily scan of this server (at most 7; one per day, the last scan of the day). */
  daysScanned: number;
  /** Of those, days on which it answered. */
  daysUp: number;
  /** daysUp / 7 as a percentage (one decimal), only when all 7 days were scanned; otherwise null. */
  pct: number | null;
}

export const isUp = (status: string) => status === "ok" || status === "auth_required" || status === "payment_required";

/** 7-day uptime from per-day scan outcomes (date -> answered). Never fills days without a scan. */
export function uptimeFrom(days: { date: string; up: boolean }[], latestScan: string, windowDays = 7): Uptime7d | undefined {
  const d = new Date(`${latestScan}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - (windowDays - 1));
  const from = d.toISOString().slice(0, 10);
  const byDay = new Map<string, boolean>();
  // Last scan of a day wins (input oldest first).
  for (const x of days) if (x.date >= from && x.date <= latestScan) byDay.set(x.date, x.up);
  if (!byDay.size) return undefined;
  const daysUp = [...byDay.values()].filter(Boolean).length;
  return {
    from,
    to: latestScan,
    daysScanned: byDay.size,
    daysUp,
    pct: byDay.size >= windowDays ? Math.round((daysUp / windowDays) * 1000) / 10 : null,
  };
}

export function uptimeText(u: Uptime7d | undefined): string {
  if (!u) return "not available (no daily scan in the last 7 days)";
  const span = `${u.from} to ${u.to}`;
  if (u.pct !== null) return `${u.pct}% (answered on ${u.daysUp} of 7 days, ${span})`;
  return `answered on ${u.daysUp} of ${u.daysScanned} scanned day(s); only ${u.daysScanned} of 7 days scanned so far (${span}), so no percentage yet`;
}

export function latencyText(s: Pick<ServerFacts, "initializeMs" | "toolsListMs" | "latencyTries" | "lastScanned">): string | null {
  if (s.initializeMs === undefined && s.toolsListMs === undefined) return null;
  const tries = s.latencyTries ?? 1;
  const parts = [
    s.initializeMs !== undefined ? `initialize ${s.initializeMs} ms` : null,
    s.toolsListMs !== undefined ? `tools/list ${s.toolsListMs} ms` : null,
  ].filter(Boolean);
  return `${parts.join(", ")} (${tries > 1 ? `median of ${tries} tries` : "1 try"} on ${s.lastScanned}, from a GitHub Actions runner in one region; not your latency)`;
}

export interface ServersIndex {
  generated: string;
  /** Latest daily run id, e.g. "2026-12-27.0757". */
  latestRun: string;
  latestScan: string;
  baselineScan: string;
  methodUrl: string;
  servers: ServerFacts[];
  /**
   * Split layout (added 2026-12-29). `servers` then holds the cohort and the 2026-12-19 sample only. The
   * registry-wide list lives in `parts.count` files (`parts.path` with {n} = 3-digit part number, relative to this
   * file), one per partOf(url), plus a compact name table at `lookup`. Absent in older indexes.
   */
  parts?: { count: number; path: string; total: number };
  lookup?: string;
  /**
   * Name table split into `count` files (`path` with {n} = 2-digit number), read in parallel so each stays small
   * (added 2026-12-29; at 80k servers one lookup.json is ~6 MB). Preferred over `lookup` when present.
   */
  lookupParts?: { count: number; path: string; total: number };
}

/** A part file: the same shape as the index, servers of one URL partition only. */
export interface ServersPart { part: number; latestScan: string; servers: ServerFacts[] }

/** Compact name table for matching without loading every part: [name, registryId, host] (~80 B a row). */
export interface ServersLookup { latestScan: string; fields: ["name", "registryId", "host"]; rows: [string, string, string][] }

export const SERVER_PARTS = 128;
export const LOOKUP_PARTS = 16;

/** FNV-1a 32-bit. */
export function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

/** Part number of a server URL (or a URL-like query): by host, so a domain query finds its servers in one part. */
export function partOf(url: string, count = SERVER_PARTS): number {
  const host = urlKey(url)?.split("/")[0] ?? url.trim().toLowerCase();
  return fnv1a(host) % count;
}

export const partPath = (path: string, n: number) => path.replace("{n}", String(n).padStart(3, "0"));
export const lookupPartPath = (path: string, n: number) => path.replace("{n}", String(n).padStart(2, "0"));

/** Validate/clean an untrusted servers.json. Returns null if it is unusable. */
export function cleanIndex(raw: unknown): ServersIndex | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.servers) || typeof o.latestScan !== "string") return null;
  const servers = (o.servers as unknown[]).filter(
    (s): s is ServerFacts =>
      !!s && typeof s === "object" &&
      typeof (s as ServerFacts).name === "string" &&
      typeof (s as ServerFacts).url === "string" &&
      typeof (s as ServerFacts).slug === "string" &&
      Array.isArray((s as ServerFacts).writeTools),
  );
  if (!servers.length) return null;
  const parts = o.parts as ServersIndex["parts"] | undefined;
  const split = parts && typeof parts === "object" && Number.isInteger(parts.count) && parts.count > 0 && parts.count <= 4096 && typeof parts.path === "string" && parts.path.includes("{n}") && !/^[a-z]+:|^\/|\.\./i.test(parts.path)
    ? { parts: { count: parts.count, path: parts.path, total: Number(parts.total) || 0 }, ...(typeof o.lookup === "string" && !/^[a-z]+:|^\/|\.\./i.test(o.lookup) ? { lookup: o.lookup } : {}) }
    : {};
  const lp = o.lookupParts as ServersIndex["lookupParts"] | undefined;
  if ("parts" in split && lp && typeof lp === "object" && Number.isInteger(lp.count) && lp.count > 0 && lp.count <= 256 && typeof lp.path === "string" && lp.path.includes("{n}") && !/^[a-z]+:|^\/|\.\./i.test(lp.path)) {
    (split as { lookupParts?: ServersIndex["lookupParts"] }).lookupParts = { count: lp.count, path: lp.path, total: Number(lp.total) || 0 };
  }
  return {
    ...split,
    generated: String(o.generated ?? ""),
    latestRun: String(o.latestRun ?? o.latestScan),
    latestScan: o.latestScan,
    baselineScan: String(o.baselineScan ?? ""),
    methodUrl: typeof o.methodUrl === "string" && o.methodUrl ? o.methodUrl : METHOD_URL,
    servers,
  };
}

// ---------------------------------------------------------------------------
// Slugs and URL keys
// ---------------------------------------------------------------------------

/** "io.github.foo/bar-mcp" -> "io-github-foo-bar-mcp". */
export function slugify(s: string): string {
  return normalize(s).replace(/ /g, "-").slice(0, 80).replace(/-+$/, "") || "server";
}

/** Comparable URL key: lowercase host, no scheme/www/query/fragment/trailing slash. */
export function urlKey(u: string): string | null {
  const s = u.trim();
  if (!s) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`);
    if (!url.hostname.includes(".")) return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, "");
    const path = url.pathname.replace(/\/+$/, "");
    return host + path;
  } catch {
    return null;
  }
}

// Labels that say nothing about who runs a server ("mcp.example.com", "io.github.org/repo").
const GENERIC_LABELS = new Set([
  "mcp", "api", "www", "app", "server", "servers", "remote", "sse", "v1", "v2", "com", "io", "ai", "dev", "net", "org", "co",
  "app", "sh", "xyz", "cloud", "github", "gitlab", "vercel", "workers", "netlify", "herokuapp", "onrender", "run", "fly",
]);

/** Brand-like labels from the URL host and the registry namespace: "mcp.stripe.com" / "com.stripe/mcp" -> ["stripe"]. */
export function brandLabels(s: Pick<ServerFacts, "url" | "registryId">): string[] {
  const out = new Set<string>();
  const add = (l: string) => { const n = normalize(l).replace(/ /g, ""); if (n.length >= 3 && !GENERIC_LABELS.has(n)) out.add(n); };
  const host = urlKey(s.url)?.split("/")[0] ?? "";
  host.split(".").slice(0, -1).forEach(add);
  const ns = s.registryId.split("/")[0];
  if (ns.includes(".")) ns.split(".").forEach(add);
  return [...out];
}

export const looksLikeUrl = (q: string) => /:\/\//.test(q) || /^[\w-]+(\.[\w-]+)+(\/|$)/.test(q.trim());

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - editDistance(a, b) / max;
}

/** Score in [0,1] for how well `query` names this server (by name, registry name, slug or URL). */
export function serverMatchScore(query: string, s: ServerFacts): number {
  const qTrim = query.trim();
  if (!qTrim) return 0;
  let best = 0;

  // URL / domain queries.
  if (looksLikeUrl(qTrim)) {
    const qk = urlKey(qTrim);
    const sk = urlKey(s.url);
    if (qk && sk) {
      if (qk === sk) return 1;
      const qHost = qk.split("/")[0];
      const sHost = sk.split("/")[0];
      if (qHost === sHost) best = Math.max(best, qk === qHost ? 0.9 : 0.85);
      else if (sHost.endsWith(`.${qHost}`)) best = Math.max(best, 0.8);
    }
  }

  const q = normalize(qTrim);
  if (!q) return best;
  const qCompact = q.replace(/ /g, "");
  const reg = s.registryId;
  const regTail = reg.includes("/") ? reg.slice(reg.lastIndexOf("/") + 1) : "";
  const candidates = [s.name, s.name.split(/[(—–|:]/)[0], reg, regTail, s.slug]
    .map(normalize)
    .filter((c) => c && !GENERIC_LABELS.has(c.replace(/ /g, "")));
  for (const c of candidates) {
    const cCompact = c.replace(/ /g, "");
    if (c === q || cCompact === qCompact) return 1;
    // Whole-word containment either way ("stripe" vs "stripe mcp").
    if (` ${c} `.includes(` ${q} `) || ` ${q} `.includes(` ${c} `)) {
      best = Math.max(best, 0.9 * (Math.min(q.length, c.length) / Math.max(q.length, c.length)) + 0.1);
    }
    best = Math.max(best, similarity(qCompact, cCompact));
  }
  // "stripe" -> com.stripe/mcp at https://mcp.stripe.com
  if (brandLabels(s).includes(qCompact)) best = Math.max(best, 0.85);
  return best;
}

export const SERVER_MATCH_THRESHOLD = 0.75;

// ---------------------------------------------------------------------------
// Name index over the registry-wide lookup rows ([name, registryId, host]), built once per isolate. findServer on all
// rows costs ~0.6-1.7 s CPU at 14.5k rows (5 edit distances per row); the index narrows a query to a few candidates
// (exact keys first, then shared words), and only those are fuzzy-scored.
// ---------------------------------------------------------------------------

export type LookupRow = [string, string, string];
/** Per row: compact normalized name, lowercase registry ID, compact registry tail, lowercase host. Flat arrays: cheap to build. */
export interface NameIndex { rows: LookupRow[]; name: string[]; reg: string[]; tail: string[]; host: string[] }

const ASCII = /^[ -]*$/;
/** normalize() with the spaces removed; skips the Unicode step for plain ASCII (almost every row). */
const compact = (s: string) => (ASCII.test(s) ? s.toLowerCase().replace(/[^a-z0-9]+/g, "") : normalize(s).replace(/ /g, ""));

export function buildNameIndex(rows: LookupRow[]): NameIndex {
  const n = rows.length;
  const ix: NameIndex = { rows, name: new Array(n), reg: new Array(n), tail: new Array(n), host: new Array(n) };
  for (let i = 0; i < n; i++) {
    const [name, registryId, host] = rows[i];
    ix.name[i] = compact(name);
    ix.reg[i] = registryId.toLowerCase();
    const slash = registryId.lastIndexOf("/");
    ix.tail[i] = slash >= 0 ? compact(registryId.slice(slash + 1)) : "";
    ix.host[i] = host.toLowerCase().replace(/^www\./, "");
  }
  return ix;
}

/**
 * Rows worth fuzzy-scoring for `query` (findServer on every row costs ~0.6-1.7 s CPU at 14.5k rows):
 * exact registry ID / host / name / registry tail matches if any; else rows whose name, registry ID or host contains
 * the query's longest distinctive word, at most `max`. One linear pass of string compares (~1 ms at 14.5k rows,
 * ~4 ms at 87k). A registry-list name with a typo in every word is not found (the cohort is still fully fuzzy-matched).
 */
export function nameCandidates(ix: NameIndex, query: string, max = 200): LookupRow[] {
  const raw = query.trim().toLowerCase();
  const qc = compact(query);
  const qHost = urlKey(raw)?.split("/")[0] ?? "";
  const out: LookupRow[] = [];
  const n = ix.rows.length;
  if (qc) {
    for (let i = 0; i < n && out.length < max; i++) {
      if (ix.reg[i] === raw || (qHost && ix.host[i] === qHost) || ix.name[i] === qc || ix.tail[i] === qc) out.push(ix.rows[i]);
    }
  }
  if (out.length) return out;
  const words = normalize(query).split(" ").filter((w) => w.length >= 3 && !GENERIC_LABELS.has(w)).sort((a, b) => b.length - a.length);
  const w = words[0];
  if (!w) return out;
  for (let i = 0; i < n && out.length < max; i++) {
    if (ix.name[i].includes(w) || ix.reg[i].includes(w) || ix.host[i].includes(w)) out.push(ix.rows[i]);
  }
  return out;
}

export interface ServerMatch {
  server: ServerFacts;
  score: number;
  /** Other servers that scored above the threshold (closest first), so agents can disambiguate. */
  others: ServerFacts[];
}

/**
 * Tie-break rank for equal scores: how directly `query` names this server.
 * 2 = exact registry ID, exact display name (or its part before "(", ":" ...), or exact URL;
 * 1 = the query is the brand in the server's own registry namespace ("Hugging Face" -> co.huggingface/...);
 * 0 = anything else (e.g. only the registry tail matches: io.usefulapi/huggingface).
 * Without it, "Hugging Face" picked a third-party io.usefulapi/huggingface (tail match, scan ok) over the official
 * co.huggingface/hf-mcp-server named "Hugging Face" (auth required), because both scored 1.
 */
export function matchRank(query: string, s: Pick<ServerFacts, "name" | "registryId" | "url">): number {
  const raw = query.trim();
  const qc = normalize(raw).replace(/ /g, "");
  if (!qc) return 0;
  if (raw.toLowerCase() === s.registryId.toLowerCase()) return 2;
  const names = [s.name, s.name.split(/[(—–|:]/)[0]].map((n) => normalize(n).replace(/ /g, ""));
  if (names.includes(qc)) return 2;
  if (looksLikeUrl(raw) && urlKey(raw) !== null && urlKey(raw) === urlKey(s.url)) return 2;
  const ns = s.registryId.split("/")[0];
  if (ns.includes(".") && ns.split(".").some((l) => normalize(l).replace(/ /g, "") === qc)) return 1;
  return 0;
}

/** Best fuzzy match, or null when nothing is close enough. Ties: matchRank, daily-tracked, has a successful scan, name. */
export function findServer(servers: ServerFacts[], query: string): ServerMatch | null {
  const scored = servers
    .map((s) => ({ s, score: serverMatchScore(query, s), rank: matchRank(query, s) }))
    .filter((x) => x.score >= SERVER_MATCH_THRESHOLD)
    .sort(
      (a, b) =>
        b.score - a.score ||
        b.rank - a.rank ||
        Number(b.s.tracking === "daily") - Number(a.s.tracking === "daily") ||
        Number(!!b.s.lastOk) - Number(!!a.s.lastOk) ||
        a.s.name.localeCompare(b.s.name),
    );
  if (!scored.length) return null;
  return { server: scored[0].s, score: scored[0].score, others: scored.slice(1, 4).map((x) => x.s) };
}

// ---------------------------------------------------------------------------
// Formatting (facts only)
// ---------------------------------------------------------------------------

const STATUS_TEXT: Record<ScanStatus, string> = {
  ok: "tools/list answered",
  auth_required: "credentials required",
  payment_required: "payment required (HTTP 402 with a payment offer)",
  unreachable: "unreachable (DNS, timeout or connection error)",
  error: "error (HTTP or protocol error)",
};

export const AUTH_TEXT: Record<AuthSeen, string> = {
  none: "none",
  api_key: "API key",
  oauth: "OAuth",
  unknown: "unknown",
};

/** One-line text for check_mcp_server and the pages. */
export function authCheckText(c: AuthCheckFacts): string {
  const yn = (v: boolean | null) => (v === null ? "not determined" : v ? "yes" : "no");
  const prm = c.prmOk
    ? `protected-resource metadata read (${c.prmSource === "header" ? "URL from WWW-Authenticate" : "well-known URL"}), names ${c.authorizationServer}`
    : `protected-resource metadata not usable${c.prmError ? ` (${c.prmError})` : ""}`;
  if (!c.prmOk) return prm;
  return [
    prm,
    `authorization server metadata ${c.asReachable ? "reachable" : `not reachable${c.asError ? ` (${c.asError})` : ""}`}`,
    `PKCE S256 advertised: ${yn(c.pkceS256)}`,
    `dynamic client registration advertised: ${yn(c.dcr)}`,
  ].join("; ");
}

export function listNames(names: string[], max = 25): string {
  if (!names.length) return "";
  const shown = names.slice(0, max).join(", ");
  return names.length > max ? `${shown}, +${names.length - max} more` : shown;
}

export function statusText(s: ScanStatus): string {
  return STATUS_TEXT[s] ?? s;
}

export function recentText(r: RecentChanges | null, s: ServerFacts): string {
  if (!r) {
    return s.tracking === "once"
      ? "not available (scanned once, not in the daily re-scan cohort)"
      : "not available (fewer than two successful scans)";
  }
  const parts = [
    r.added.length ? `${r.added.length} tool(s) added (${listNames(r.added, 15)})` : "no tools added",
    r.removed.length ? `${r.removed.length} tool(s) removed (${listNames(r.removed, 15)})` : "no tools removed",
    r.versionChanged
      ? `server version changed (${r.versionFrom ?? "none"} -> ${r.versionTo ?? "none"})`
      : `server version unchanged${r.versionTo ? ` (${r.versionTo})` : ""}`,
  ];
  return `${r.from} -> ${r.to}: ${parts.join("; ")}`;
}

/** Shared footer: scan date, method link, attribution. Every reply ends with it. */
export function footer(scanDate: string, methodUrl: string): string {
  return [`Scan date: ${scanDate}. Method: ${methodUrl}`, ATTRIBUTION].join("\n");
}

export function trackingText(s: Pick<ServerFacts, "tracking" | "scanList" | "trackedSince">): string {
  const ro = "(read-only: initialize + tools/list)";
  if (s.tracking !== "daily") return `scanned once, on 2026-12-19 ${ro}; not re-scanned daily`;
  if (s.scanList === "registry") return `re-scanned daily on the registry-wide scan list since ${s.trackedSince ?? "2026-12-28"} ${ro}`;
  return `re-scanned daily in the fixed cohort since ${s.trackedSince ?? "2026-12-19"} ${ro}`;
}

/**
 * Which servers have a page on frontierbuilder.ai: the ones kept in servers.json itself (the 2026-12-19 sample, daily
 * cohort included). Registry-wide servers that live only in the part files have no page yet; the site's
 * scripts/build-mcp-servers.mjs pageServers() uses the same rule.
 */
export const hasSitePage = (s: Pick<ServerFacts, "scanList" | "inSample">) => s.scanList !== "registry" || !!s.inSample;

/** Page URL on frontierbuilder.ai, or null when the server has no page there (see hasSitePage). */
export function pageUrl(s: Pick<ServerFacts, "slug" | "scanList" | "inSample">): string | null {
  return s.slug && hasSitePage(s) ? `${SERVERS_PAGE_URL}${s.slug}/` : null;
}

export const MAX_QUERY_CHARS = 300;

export interface CleanQuery {
  /** The only value looked up (and echoed back). Empty when `error` is set. */
  value: string;
  /** What was dropped: "credentials", "query string", "fragment". */
  removed: string[];
  error: "empty" | "bad-url" | "scheme" | "too-long" | null;
}

/**
 * Clean an untrusted server name or URL before it is looked up or echoed (same rules as the site's /check/ page).
 * URLs keep scheme, host, port and path; user:password@, ?query and #fragment are dropped. Names lose a leading
 * "user:pw@" and anything from the first ? or # on; whitespace is collapsed. Nothing here is logged or stored.
 */
export function cleanServerQuery(raw: unknown): CleanQuery {
  let s = String(raw ?? "").replace(/\p{Cc}/gu, " ").trim();
  const removed: string[] = [];
  if (!s) return { value: "", removed, error: "empty" };
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    let u: URL;
    try { u = new URL(s); } catch { return { value: "", removed, error: "bad-url" }; }
    if (u.protocol !== "https:" && u.protocol !== "http:") return { value: "", removed, error: "scheme" };
    if (u.username || u.password) removed.push("credentials");
    if (u.search) removed.push("query string");
    if (u.hash) removed.push("fragment");
    const out = `${u.protocol}//${u.host}${u.pathname}`;
    if (out.length > MAX_QUERY_CHARS) return { value: "", removed, error: "too-long" };
    return { value: out, removed, error: null };
  }
  const cut = s.search(/[?#]/);
  if (cut !== -1) { removed.push(s.charAt(cut) === "#" ? "fragment" : "query string"); s = s.slice(0, cut).trim(); }
  const cred = /^[^/\s@]+@(?=[^/\s@]+)/.exec(s);
  if (cred) { s = s.slice(cred[0].length); removed.unshift("credentials"); }
  s = s.replace(/\s+/g, " ");
  if (!s) return { value: "", removed, error: "empty" };
  if (s.length > MAX_QUERY_CHARS) return { value: "", removed, error: "too-long" };
  return { value: s, removed, error: null };
}

export function formatServer(s: ServerFacts, methodUrl: string): string {
  const L: string[] = [];
  L.push(`MCP server: ${s.name}${s.registryId && s.registryId !== s.name ? ` (registry name: ${s.registryId})` : ""}`);
  L.push(`URL: ${s.url} (${s.transport}${s.answeredTransport && s.answeredTransport !== s.transport ? `; answered on ${s.answeredTransport} in the latest scan` : ""})`);
  L.push(`Tracking: ${trackingText(s)}`);
  L.push(`Last scanned: ${s.lastScanned}, result: ${statusText(s.lastStatus)}${s.lastStatusDetail ? ` (${s.lastStatusDetail})` : ""}`);
  L.push(`Last successful tools/list: ${s.lastOk ?? "never"}`);
  if (s.httpStatus !== undefined) L.push(`HTTP status (latest scan): ${s.httpStatus}`);
  const lat = latencyText(s);
  if (lat) L.push(`Latency: ${lat}`);
  const latH = latencyHistoryText(s.latencyHistory);
  if (latH) L.push(`Latency medians: ${latH}`);
  const edge = edgeText(s.edge);
  if (edge) L.push(`CDN / edge provider: ${edge}`);
  if (s.tracking === "daily") L.push(`Uptime, last 7 days: ${uptimeText(s.uptime7d)}`);
  L.push(`Auth seen: ${AUTH_TEXT[s.auth]} — ${s.authEvidence}`);
  if (s.lastStatus === "payment_required") L.push(`Payment: ${s.httpStatus === 402 ? "HTTP 402" : "JSON-RPC error"} with a payment offer (${s.paymentScheme === "x402" ? "x402 protocol" : "scheme not identified"}); nothing was paid`);
  if (s.lastStatus === "payment_required" && s.payment) L.push(...paymentFactsText(s.payment, s.lastScanned));
  const k402 = paymentRequiredKind(s);
  if (k402 && k402.kind !== "payment_offer") L.push(paymentRequiredKindText(k402));
  if (s.paymentChanges?.length) L.push(`Payment changes seen (day to day): ${s.paymentChanges.slice(-5).map(paymentChangeText).join("; ")}`);
  else if (s.paymentHistory?.length) L.push(`Payment changes seen (day to day): none since ${s.paymentHistory[0].from}`);
  if (s.authCheck) L.push(`OAuth discovery (read-only metadata GETs, no login): ${authCheckText(s.authCheck)}`);
  if (s.serverVersion) L.push(`Server version (serverInfo): ${s.serverVersion}`);
  if (s.toolCount === null) {
    L.push("Tools: not seen (tools/list never answered our scanner)");
  } else {
    const asOf = s.lastOk && s.lastOk !== s.lastScanned ? ` as of ${s.lastOk}` : "";
    L.push(`Tools: ${s.toolCount}${asOf}`);
    L.push(
      s.writeTools.length
        ? `Write/delete-type tools: ${s.writeTools.length} (${listNames(s.writeTools)})`
        : "Write/delete-type tools: 0",
    );
    L.push(
      s.destructiveTools.length
        ? `  of which destructive/delete-type: ${s.destructiveTools.length} (${listNames(s.destructiveTools)})`
        : "  of which destructive/delete-type: 0",
    );
    L.push(`Suspicious-text rule hits: ${s.suspiciousRules.length ? s.suspiciousRules.join(", ") : "none"}`);
    const dr = dryRunText(s.dryRun, s.writeTools.length, s.destructiveTools.length);
    if (dr) L.push(`Tools with a dry-run / preview / confirm / validate-only parameter: ${dr}`);
  }
  if (s.descriptionSafety || s.toolCount !== null) L.push(`Tool-description safety scan (check_tool_description rules): ${descriptionSafetyText(s.descriptionSafety)}`);
  L.push(`Recent changes (scans about 7 days apart): ${recentText(s.recent, s)}`);
  if (s.lastToolChange !== undefined) L.push(`Last tool list change seen: ${s.lastToolChange ?? "none since tracking started"}`);
  if (s.unstable) L.push("Note: the tool list differed between two back-to-back calls in the latest run.");
  const page = pageUrl(s);
  L.push(page ? `Page: ${page}` : `Page: none on frontierbuilder.ai yet (the facts above are the full record). Browse: ${SERVERS_PAGE_URL}`);
  return L.join("\n");
}

export interface Coverage {
  /** Every server in the index: servers.json plus the registry-wide part files. */
  total: number;
  /** Fixed 2026-12-19 cohort, re-scanned daily. */
  cohortDaily: number;
  /** Registry-wide daily scan list (grows each expansion run). */
  registry: number;
  /** 2026-12-19 sample servers scanned once only. */
  sampleOnce: number;
}

/** What the index covers. Counts the split layout's part files (parts.total) too, not only servers.json. */
export function coverage(idx: ServersIndex): Coverage {
  let cohortDaily = 0, registryInIndex = 0, sampleOnce = 0;
  for (const s of idx.servers) {
    if (s.scanList === "registry") registryInIndex++;
    else if (s.tracking === "daily") cohortDaily++;
    else sampleOnce++;
  }
  const inParts = idx.parts?.total ?? 0;
  return { total: idx.servers.length + inParts, cohortDaily, registry: registryInIndex + inParts, sampleOnce };
}

const n = (x: number) => x.toLocaleString("en-US");

/** One sentence on coverage, for "not tracked" replies: "N MCP servers ... (source: official MCP Registry)". */
export function coverageText(idx: ServersIndex): string {
  const c = coverage(idx);
  const base = idx.baselineScan || "2026-12-19";
  const parts = [
    `a daily cohort of ${n(c.cohortDaily)} from a fixed random sample taken ${base}`,
    c.registry ? `${n(c.registry)} on a registry-wide daily scan that grows each run and does not yet cover the whole registry` : null,
    c.sampleOnce ? `${n(c.sampleOnce)} more from that sample, scanned once on ${base}` : null,
  ].filter(Boolean);
  return `${n(c.total)} MCP servers Frontier Builder has scanned (remote servers listed in the official MCP Registry: ${parts.join("; ")})`;
}

export function formatServerCheck(query: string, idx: ServersIndex, match: ServerMatch | null): string {
  if (!match) {
    return [
      `"${query}" is not tracked: it does not match any of the ${coverageText(idx)}.`,
      "We have no scan data for it. That is not a signal either way.",
      `Browse the scanned servers: ${SERVERS_PAGE_URL}`,
      "",
      footer(idx.latestScan, idx.methodUrl),
    ].join("\n");
  }
  const { server, score, others } = match;
  const exact = score >= 1;
  const L: string[] = [];
  if (!exact) L.push(`Closest match for "${query}" (match confidence ${Math.round(score * 100)}%):`, "");
  L.push(formatServer(server, idx.methodUrl));
  if (others.length) {
    L.push("", `Other scanned servers that also match "${query}": ${others.map((o) => `${o.name} <${o.url}>`).join("; ")}`);
  }
  L.push("", footer(server.lastScanned, idx.methodUrl));
  return L.join("\n");
}
