/**
 * Agent-readability check (added 2027-01-02): for each distinct host of the remote MCP servers the daily scan covers
 * (servers listed in the official MCP Registry), once per host per day, read-only GETs of
 *
 *   /.well-known/ai-catalog.json        AI Catalog (https://github.com/Agent-Card/ai-catalog), `specVersion`
 *   /.well-known/mcp/server-card.json   MCP Server Card (SEP-2127, https://modelcontextprotocol.io/seps/2127-mcp-server-cards)
 *   any server-card URL the catalog lists (at most MAX_LISTED_CARDS, https only)
 *   /llms.txt                           https://llmstxt.org
 *
 * Recorded per host and file: HTTP status, valid JSON yes/no (JSON files), spec version if present, SHA-256 of the
 * body, first-seen date (first day the file answered 2xx) and last-changed date (last day its hash changed).
 * Polite: one GET per file per host per day, 5 s timeout, no retries, one request per site at a time (the scan's
 * pool), and a host that answers HTTP 429 / 503 (or gives no HTTP answer to the first file) gets no further requests
 * that day. Facts only, no scores.
 */
import { createHash } from "node:crypto";
import { guardedFetch } from "./probe.ts";
import { MCP_REGISTRY_URL } from "../../src/paymentfacts.ts";

export const READABILITY_FILES = {
  aiCatalog: "/.well-known/ai-catalog.json",
  serverCard: "/.well-known/mcp/server-card.json",
  llmsTxt: "/llms.txt",
} as const;
export type FileKey = keyof typeof READABILITY_FILES;
export const FILE_KEYS = Object.keys(READABILITY_FILES) as FileKey[];
export const JSON_FILES: ReadonlySet<FileKey> = new Set(["aiCatalog", "serverCard"]);

export const MAX_LISTED_CARDS = 3;
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 5_000;

/** One GET of one file. `status` null: no HTTP answer (see `error`). */
export interface FileCheck {
  url: string;
  status: number | null;
  error?: string;
  contentType?: string;
  bytes?: number;
  /** JSON files, 2xx only: the body parsed as a JSON object. */
  json?: boolean;
  /** `specVersion` (AI Catalog), else `schemaVersion` / `$schema`, as published (clipped). A card's own `version` (the server's version) is not a spec version. */
  specVersion?: string;
  /** sha256 hex of the body (2xx only). */
  hash?: string;
  /** llms.txt, 2xx only: the body looks like an HTML page (a catch-all page, not a text file). */
  html?: boolean;
  ms?: number;
}

export interface HostCheck {
  host: string;
  date: string;
  /** Not checked: time budget, or the host answered 429 / 503 to an earlier file. */
  skipped?: string;
  files: Partial<Record<FileKey, FileCheck>>;
  /** Server cards listed by the catalog (other than the well-known one). */
  listedCards?: FileCheck[];
}

export type Get = (url: string) => Promise<{ status: number; contentType?: string; body?: string; error?: string } | { status: null; error: string }>;

export const defaultGet = (timeoutMs = TIMEOUT_MS): Get => async (url) => {
  try {
    const { res } = await guardedFetch(url, { method: "GET", headers: { accept: "application/json, text/plain;q=0.9, */*;q=0.1" }, timeoutMs });
    const contentType = (res.headers.get("content-type") ?? "").slice(0, 80) || undefined;
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return { status: res.status, contentType }; }
    if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) { await res.body?.cancel().catch(() => {}); return { status: res.status, contentType, error: "too large" }; }
    const body = await readUpTo(res, MAX_BYTES);
    return body === null ? { status: res.status, contentType, error: "too large" } : { status: res.status, contentType, body };
  } catch (e) {
    return { status: null, error: ((e as Error).message || "fetch failed").slice(0, 120) };
  }
};

async function readUpTo(res: Response, max: number): Promise<string | null> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) { await reader.cancel().catch(() => {}); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
// eslint-disable-next-line no-control-regex
const clip = (v: unknown, max = 120): string | undefined => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : typeof v === "number" && Number.isFinite(v) ? String(v) : undefined);

/** Spec version as published: specVersion, then schemaVersion / $schema (not `version`, which is the server's own). */
export function specVersionOf(j: Record<string, unknown>): string | undefined {
  return clip(j.specVersion) ?? clip(j.schemaVersion) ?? clip(j.$schema);
}

/** https server-card URLs listed in a parsed AI Catalog (entries[].url and card-like fields), absolute, deduped. */
export function listedServerCards(catalog: unknown, base: string, max = MAX_LISTED_CARDS): string[] {
  if (!isObj(catalog)) return [];
  const entries = Array.isArray(catalog.entries) ? catalog.entries : [];
  const out: string[] = [];
  const add = (v: unknown) => {
    if (typeof v !== "string" || !/server-card/i.test(v)) return;
    try {
      const u = new URL(v, base);
      if (u.protocol !== "https:") return;
      u.hash = "";
      const s = u.toString();
      if (!out.includes(s)) out.push(s);
    } catch { /* not a URL */ }
  };
  for (const e of entries) {
    if (!isObj(e)) continue;
    for (const k of ["url", "card", "cardUrl", "serverCard", "serverCardUrl", "href"]) add(e[k]);
  }
  return out.slice(0, max);
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");

/** Facts from one answer. */
export function fileFacts(url: string, r: Awaited<ReturnType<Get>>, kind: FileKey, ms?: number): { check: FileCheck; parsed?: unknown } {
  const check: FileCheck = { url, status: r.status };
  if (ms !== undefined) check.ms = ms;
  if (r.error) check.error = r.error;
  if (r.status !== null && r.contentType) check.contentType = r.contentType;
  if (r.status === null || r.status < 200 || r.status > 299 || !("body" in r) || r.body === undefined) return { check };
  const body = r.body;
  check.bytes = Buffer.byteLength(body);
  check.hash = sha256(body);
  let parsed: unknown;
  if (JSON_FILES.has(kind)) {
    try { parsed = JSON.parse(body.replace(/^﻿/, "")); } catch { parsed = undefined; }
    check.json = isObj(parsed);
    if (isObj(parsed)) { const v = specVersionOf(parsed); if (v) check.specVersion = v; }
  } else {
    check.html = /^\s*(<!doctype html|<html[\s>]|<head[\s>])/i.test(body);
  }
  return { check, parsed };
}

const stopped = (c: FileCheck) => c.status === 429 || c.status === 503;

/**
 * Check one host (origin, e.g. "https://api.example.com"). Files in order; stops on HTTP 429 / 503 (the rest are
 * left out, not recorded as missing). `onSite` runs a GET of a URL on another site in that site's slot.
 */
export async function checkHost(origin: string, date: string, o: { get?: Get; onSite?: <R>(url: string, fn: () => Promise<R>) => Promise<R> } = {}): Promise<HostCheck> {
  const get = o.get ?? defaultGet();
  const out: HostCheck = { host: hostKey(origin), date, files: {} };
  const one = async (url: string, kind: FileKey, other = false) => {
    const t = Date.now();
    const r = other && o.onSite ? await o.onSite(url, () => get(url)) : await get(url);
    return fileFacts(url, r, kind, Date.now() - t);
  };
  let catalog: unknown;
  for (const k of FILE_KEYS) {
    const { check, parsed } = await one(origin + READABILITY_FILES[k], k);
    out.files[k] = check;
    if (k === "aiCatalog") catalog = parsed;
    if (stopped(check)) { out.skipped = `HTTP ${check.status}`; return out; }
    // No HTTP answer to the first file (DNS, connection, timeout): the host is not answering, so no more GETs today.
    if (k === FILE_KEYS[0] && check.status === null) { out.skipped = "no HTTP answer"; return out; }
  }
  const wellKnownCard = origin + READABILITY_FILES.serverCard;
  const listed = listedServerCards(catalog, origin + "/").filter((u) => u !== wellKnownCard);
  if (listed.length) {
    out.listedCards = [];
    for (const u of listed) {
      const other = new URL(u).origin !== origin;
      const { check } = await one(u, "serverCard", other);
      out.listedCards.push(check);
      if (stopped(check) && !other) { out.skipped = `HTTP ${check.status}`; break; }
    }
  }
  return out;
}

/** "https://API.example.com:443/mcp" -> "api.example.com"; keeps a non-default port. */
export function hostKey(url: string): string {
  try { return new URL(url).host.toLowerCase(); } catch { return url.toLowerCase(); }
}
/** Origin to check for a server URL (https unless the server itself is plain http). */
export function originOf(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.protocol}//${u.host.toLowerCase()}`;
  } catch { return null; }
}

/** Hosts of one site checked per day at most (a site with hundreds of subdomains rotates over the next days). */
export const MAX_HOSTS_PER_SITE = 50;

/**
 * Distinct origins of a server list, minus hosts already checked on `date`, at most `maxPerSite` hosts per site
 * (`siteOf`), least recently checked first (never checked first of all; `lastChecked` from the state).
 */
export function distinctOrigins(urls: string[], o: { checkedToday?: Set<string>; lastChecked?: (host: string) => string | undefined; siteOf?: (url: string) => string; maxPerSite?: number } = {}): { origins: string[]; deferred: number } {
  const seen = new Set<string>();
  const all: { origin: string; host: string; last: string; i: number }[] = [];
  for (const url of urls) {
    const origin = originOf(url);
    if (!origin) continue;
    const h = hostKey(origin);
    if (seen.has(h) || o.checkedToday?.has(h)) continue;
    seen.add(h);
    all.push({ origin, host: h, last: o.lastChecked?.(h) ?? "", i: all.length });
  }
  const max = o.maxPerSite ?? Infinity;
  if (!Number.isFinite(max)) return { origins: all.map((x) => x.origin), deferred: 0 };
  const siteOf = o.siteOf ?? ((u: string) => hostKey(u));
  const bySite = new Map<string, typeof all>();
  for (const x of all) { const k = siteOf(x.origin); const l = bySite.get(k) ?? []; l.push(x); bySite.set(k, l); }
  const kept = new Set<number>();
  for (const l of bySite.values()) for (const x of [...l].sort((a, b) => a.last.localeCompare(b.last) || a.i - b.i).slice(0, max)) kept.add(x.i);
  return { origins: all.filter((x) => kept.has(x.i)).map((x) => x.origin), deferred: all.length - kept.size };
}

// ---------------------------------------------------------------------------
// State (readability/state.json.gz on drift-data): latest facts per host and file, with dates
// ---------------------------------------------------------------------------

export interface FileState {
  url: string;
  status: number | null;
  error?: string;
  json?: boolean;
  specVersion?: string;
  hash?: string;
  html?: boolean;
  /** First scan day the file answered 2xx. */
  firstSeen?: string;
  /** Last scan day its body hash changed (including first seen and removal). */
  lastChanged?: string;
  lastChecked: string;
}

export interface HostState { lastChecked: string; files: Partial<Record<FileKey, FileState>>; listedCards?: FileState[] }
export interface ReadabilityState { version: 1; updated: string; hosts: Record<string, HostState> }

export const emptyReadabilityState = (): ReadabilityState => ({ version: 1, updated: "", hosts: {} });

function foldFile(prev: FileState | undefined, c: FileCheck, date: string): FileState {
  const ok = c.status !== null && c.status >= 200 && c.status <= 299 && !!c.hash;
  const next: FileState = { url: c.url, status: c.status, lastChecked: date };
  if (c.error) next.error = c.error;
  if (c.json !== undefined) next.json = c.json;
  if (c.specVersion) next.specVersion = c.specVersion;
  if (c.hash) next.hash = c.hash;
  if (c.html !== undefined) next.html = c.html;
  // No HTTP answer (timeout, DNS) says nothing about the file: keep what we knew, note the failure.
  if (c.status === null && prev) return { ...prev, status: null, error: c.error, lastChecked: date };
  next.firstSeen = prev?.firstSeen ?? (ok ? date : undefined);
  if (!next.firstSeen) delete next.firstSeen;
  const prevHash = prev?.hash;
  const changed = ok ? prevHash !== c.hash : !!prevHash;
  next.lastChanged = changed ? date : prev?.lastChanged;
  if (!next.lastChanged) delete next.lastChanged;
  return next;
}

/** Fold one day's host checks into the state (skipped hosts and files left out keep their previous facts). */
export function foldReadability(prev: ReadabilityState | null, checks: HostCheck[], date: string): ReadabilityState {
  const s: ReadabilityState = prev ? { ...prev, hosts: { ...prev.hosts } } : emptyReadabilityState();
  s.updated = date;
  for (const c of checks) {
    const old = s.hosts[c.host];
    const files: HostState["files"] = { ...(old?.files ?? {}) };
    for (const k of FILE_KEYS) { const f = c.files[k]; if (f) files[k] = foldFile(old?.files[k], f, date); }
    const h: HostState = { lastChecked: Object.keys(c.files).length ? date : old?.lastChecked ?? date, files };
    if (c.listedCards) {
      const byUrl = new Map((old?.listedCards ?? []).map((x) => [x.url, x]));
      h.listedCards = c.listedCards.map((x) => foldFile(byUrl.get(x.url), x, date));
    } else if (old?.listedCards && (c.skipped || c.files.aiCatalog?.status === null)) {
      // Catalog not read today: keep what it listed before (otherwise it no longer lists any).
      h.listedCards = old.listedCards;
    }
    s.hosts[c.host] = h;
  }
  return s;
}

/**
 * The day's checks for the counts: this run's, plus hosts an earlier run of the same UTC day already checked (read
 * back from the previous state), so a second run that day does not shrink the day's trend row.
 */
export function dayChecks(prev: ReadabilityState | null, checks: HostCheck[], date: string): HostCheck[] {
  const inRun = new Set(checks.map((c) => c.host));
  const earlier = Object.entries(prev?.hosts ?? {})
    .filter(([k, h]) => h.lastChecked === date && !inRun.has(k))
    .map(([host, h]): HostCheck => ({ host, date, files: h.files, ...(h.listedCards ? { listedCards: h.listedCards } : {}) }));
  return [...earlier, ...checks];
}

// ---------------------------------------------------------------------------
// Daily counts and adoption trend
// ---------------------------------------------------------------------------

export interface FileCounts {
  /** Any HTTP answer. */
  answered: number;
  /** HTTP 2xx. */
  present: number;
  /** JSON files: 2xx with a JSON object body / 2xx with anything else. llms.txt: 2xx text / 2xx HTML page. */
  valid: number;
  invalid: number;
  withSpecVersion?: number;
  specVersions?: Record<string, number>;
  /** Hosts whose file was first seen today / whose body changed today (from the state). */
  firstSeenToday?: number;
  changedToday?: number;
}

export interface ReadabilityCounts {
  date: string;
  /** Hosts with at least one file checked. */
  hostsChecked: number;
  /** Planned but not checked (time budget or HTTP 429 / 503 on the first file). */
  hostsSkipped: number;
  files: Record<FileKey, FileCounts>;
  /** Catalogs listing at least one extra server card, and those cards' results. */
  catalogsListingCards: number;
  listedCards: FileCounts;
  /** Hosts with at least one of the three files valid. */
  hostsWithAny: number;
}

const emptyCounts = (): FileCounts => ({ answered: 0, present: 0, valid: 0, invalid: 0 });
const is2xx = (c: { status: number | null }) => c.status !== null && c.status >= 200 && c.status <= 299;
export const isValid = (k: FileKey, c: FileCheck | FileState) => is2xx(c) && !!c.hash && (JSON_FILES.has(k) ? c.json === true : c.html !== true);

function addFile(n: FileCounts, k: FileKey, c: FileCheck) {
  if (c.status === null) return;
  n.answered++;
  if (!is2xx(c)) return;
  n.present++;
  if (isValid(k, c)) n.valid++; else n.invalid++;
  if (JSON_FILES.has(k) && c.specVersion) {
    n.withSpecVersion = (n.withSpecVersion ?? 0) + 1;
    n.specVersions ??= {};
    n.specVersions[c.specVersion] = (n.specVersions[c.specVersion] ?? 0) + 1;
  }
}

export function readabilityCounts(checks: HostCheck[], date: string, state?: ReadabilityState): ReadabilityCounts {
  const files = Object.fromEntries(FILE_KEYS.map((k) => [k, emptyCounts()])) as Record<FileKey, FileCounts>;
  const listedCards = emptyCounts();
  let hostsChecked = 0, hostsSkipped = 0, catalogsListingCards = 0, hostsWithAny = 0;
  for (const c of checks) {
    if (!Object.keys(c.files).length) { hostsSkipped++; continue; }
    hostsChecked++;
    let any = false;
    for (const k of FILE_KEYS) { const f = c.files[k]; if (f) { addFile(files[k], k, f); if (isValid(k, f)) any = true; } }
    if (any) hostsWithAny++;
    if (c.listedCards?.length) { catalogsListingCards++; for (const x of c.listedCards) addFile(listedCards, "serverCard", x); }
    if (state) {
      const h = state.hosts[c.host];
      for (const k of FILE_KEYS) {
        const f = h?.files[k];
        if (!f || !c.files[k]) continue;
        if (f.firstSeen === date) files[k].firstSeenToday = (files[k].firstSeenToday ?? 0) + 1;
        else if (f.lastChanged === date) files[k].changedToday = (files[k].changedToday ?? 0) + 1;
      }
    }
  }
  if (state) for (const k of FILE_KEYS) { files[k].firstSeenToday ??= 0; files[k].changedToday ??= 0; }
  return { date, hostsChecked, hostsSkipped, files, catalogsListingCards, listedCards, hostsWithAny };
}

/** One row of the adoption trend (readability/trend.json), grown by one row per scan day. */
export interface TrendRow {
  date: string; hostsChecked: number; hostsWithAny: number;
  aiCatalog: number; aiCatalogInvalid: number; serverCard: number; serverCardInvalid: number; llmsTxt: number; llmsTxtInvalid: number;
  listedCards: number;
}

export interface Trend { description: string; sources: { name: string; url: string }[]; rows: TrendRow[] }

export const TREND_DESCRIPTION =
  "Daily agent-readability adoption among the hosts of remote MCP servers listed in the official MCP Registry: hosts checked, and hosts where " +
  "/.well-known/ai-catalog.json, /.well-known/mcp/server-card.json and /llms.txt answered HTTP 2xx with a valid file (JSON object for the JSON files; " +
  "not an HTML page for llms.txt), plus invalid 2xx answers. One read-only GET per file per host per day. Facts only, no scores.";

export const READABILITY_SOURCES = [
  { name: "Official MCP Registry (server list)", url: MCP_REGISTRY_URL },
  { name: "AI Catalog", url: "https://github.com/Agent-Card/ai-catalog" },
  { name: "MCP Server Cards (SEP-2127)", url: "https://modelcontextprotocol.io/seps/2127-mcp-server-cards" },
  { name: "llms.txt", url: "https://llmstxt.org" },
];

export const trendRow = (c: ReadabilityCounts): TrendRow => ({
  date: c.date, hostsChecked: c.hostsChecked, hostsWithAny: c.hostsWithAny,
  aiCatalog: c.files.aiCatalog.valid, aiCatalogInvalid: c.files.aiCatalog.invalid,
  serverCard: c.files.serverCard.valid, serverCardInvalid: c.files.serverCard.invalid,
  llmsTxt: c.files.llmsTxt.valid, llmsTxtInvalid: c.files.llmsTxt.invalid,
  listedCards: c.listedCards.valid,
});

/** Append (or replace the same date's) row, oldest first. Never drops history. */
export function appendTrend(prev: Trend | null, row: TrendRow): Trend {
  const rows = (prev?.rows ?? []).filter((r) => r.date !== row.date);
  rows.push(row);
  rows.sort((a, b) => a.date.localeCompare(b.date));
  return { description: TREND_DESCRIPTION, sources: READABILITY_SOURCES, rows };
}

const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "-");

export function readabilityMarkdown(c: ReadabilityCounts): string {
  const row = (label: string, n: FileCounts) => `| ${label} | ${n.answered} | ${n.present} | ${n.valid} (${pct(n.valid, c.hostsChecked)}) | ${n.invalid} | ${n.specVersions ? Object.entries(n.specVersions).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([v, x]) => `${v}: ${x}`).join(", ") : ""} |`;
  return [
    `### Agent-readability check ${c.date}`, "",
    `Hosts of remote MCP servers listed in the official MCP Registry (${MCP_REGISTRY_URL}): ${c.hostsChecked} checked, ${c.hostsSkipped} not checked (time budget or HTTP 429/503). Hosts with at least one valid file: ${c.hostsWithAny}. Facts only.`, "",
    "| file | HTTP answer | HTTP 2xx | valid (share of hosts checked) | invalid 2xx | spec versions |", "|---|---:|---:|---:|---:|---|",
    row("/.well-known/ai-catalog.json", c.files.aiCatalog),
    row("/.well-known/mcp/server-card.json", c.files.serverCard),
    row("/llms.txt", c.files.llmsTxt),
    row(`server cards listed by a catalog (${c.catalogsListingCards} catalogs)`, c.listedCards),
    "",
  ].join("\n");
}
