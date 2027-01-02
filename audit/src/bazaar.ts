/**
 * Coinbase x402 Bazaar payment facts (added 2027-01-01): a second source outside the official MCP Registry.
 *
 *   1. Read the whole discovery catalog (GET BAZAAR_API_URL?limit=1000&offset=N, one page at a time with a pause).
 *   2. Plan today's checks: never-checked first, then least recently checked, at most `maxPerHost` per host per day.
 *   3. Send each planned resource ONE read-only request: GET with no body for HTTP resources (whatever method the
 *      catalog lists; a POST-only route that answers 404/405 to a GET tells us nothing and is recorded as such), or the
 *      scanner's MCP initialize for MCP resources. Public hosts only, 10 s timeout, no retry, one request per host at a
 *      time, a host that answers 429/503 is left alone for the rest of the run.
 *   4. Parse the answer with the step 1 parser (audit/src/payments.ts) and fold it into the same daily history.
 * Nothing is paid or signed and no keys are held.
 */
import { BAZAAR_API_URL, BAZAAR_DOCS_URL, BAZAAR_PARTS, BAZAAR_SOURCE_NAME, BAZAAR_SOURCES, SHARED_SAMPLE_HOSTS, bazaarPartOf, resourceKey, type BazaarManifest, type BazaarPart, type BazaarProbeStatus, type BazaarResource, type SharedPayTo } from "../../src/bazaar.ts";
import type { PaymentFacts, PaymentPeriod } from "../../src/paymentfacts.ts";
import { factsFrom, foldPayment, observe, parsePaymentRequired, paymentChanges, type PaymentObservation } from "./payments.ts";
import { guardedFetch, parseWwwAuthenticate, paymentOffer, probe, USER_AGENT } from "./probe.ts";
import type { ExpandState } from "./expand.ts";
import { basePayTo, payToOnchain, WEEK_BLOCKS, type OnchainState } from "./onchain.ts";

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

export interface CatalogItem { url: string; key: string; host: string; type: string; method: string | null; description: string | null; catalogUpdated: string | null; listing: PaymentFacts | null }

const clip = (v: unknown, n: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, n) : null);

/** One catalog item -> what we keep (null when the resource URL does not parse). */
export function catalogItem(it: unknown): CatalogItem | null {
  if (!it || typeof it !== "object") return null;
  const o = it as Record<string, any>;
  const url = typeof o.resource === "string" ? o.resource.trim() : "";
  const key = resourceKey(url);
  if (!key) return null;
  const method = clip(o.extensions?.bazaar?.info?.input?.method, 10)?.toUpperCase() ?? null;
  const listing = factsFrom({ x402Version: o.x402Version, accepts: o.accepts, resource: url }, "catalog");
  if (listing) for (const op of listing.options) { op.resource ??= url; op.description ??= clip(o.description, 200); }
  return { url: url.slice(0, 500), key, host: new URL(key).host, type: clip(o.type, 20) ?? "http", method, description: clip(o.description, 300), catalogUpdated: clip(o.lastUpdated, 40), listing };
}

export interface CatalogRead { items: CatalogItem[]; reportedTotal: number | null; complete: boolean; pages: number; error?: string }

/** Read every catalog page: limit 1000, `pauseMs` between pages, stop at the reported total or an empty page. */
export async function readCatalog(opts: { pageSize?: number; pauseMs?: number; maxPages?: number; fetcher?: typeof fetch; baseUrl?: string; log?: (s: string) => void } = {}): Promise<CatalogRead> {
  const size = opts.pageSize ?? 1000, pause = opts.pauseMs ?? 1000, maxPages = opts.maxPages ?? 500;
  const f = opts.fetcher ?? fetch;
  const seen = new Map<string, CatalogItem>();
  let total: number | null = null, pages = 0, error: string | undefined;
  for (let off = 0; pages < maxPages; off += size) {
    let j: any = null;
    for (let attempt = 0; attempt < 3 && !j; attempt++) {
      try {
        const r = await f(`${opts.baseUrl ?? BAZAAR_API_URL}?limit=${size}&offset=${off}`, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
        if (r.status === 429 || r.status >= 500) { await r.body?.cancel(); await sleep(Math.min(60_000, (Number(r.headers.get("retry-after")) || 10) * 1000)); continue; }
        if (!r.ok) { error = `HTTP ${r.status} at offset ${off}`; await r.body?.cancel(); break; }
        j = await r.json();
      } catch (e) { error = `${(e as Error).message} at offset ${off}`; await sleep(5000); }
    }
    if (!j) { error ??= `no answer at offset ${off}`; break; }
    error = undefined;
    pages++;
    if (typeof j.pagination?.total === "number") total = j.pagination.total;
    const items: unknown[] = Array.isArray(j.items) ? j.items : [];
    for (const it of items) { const c = catalogItem(it); if (c && !seen.has(c.url)) seen.set(c.url, c); }
    opts.log?.(`catalog offset ${off}: ${items.length} items (total ${total ?? "?"})`);
    if (!items.length || (total !== null && off + size >= total)) break;
    await sleep(pause);
  }
  const items = [...seen.values()];
  return { items, reportedTotal: total, complete: !error && (total === null || items.length >= total - 50), pages, ...(error ? { error } : {}) };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------
// One read-only request
// ---------------------------------------------------------------------------

export interface ProbeOutcome { date: string; status: BazaarProbeStatus; httpStatus: number | null; detail: string | null; request: "GET" | "initialize"; facts: PaymentFacts | null; obs: PaymentObservation; rateLimited?: boolean }

/** Read at most `max` bytes of a body as text. */
async function readSome(res: Response, max = 256 * 1024): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let n = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); n += value.length;
      if (n >= max) break;
    }
  } finally { await reader.cancel().catch(() => {}); }
  return new TextDecoder().decode(Buffer.concat(chunks).subarray(0, max));
}

/** Map an HTTP answer to GET on a catalog resource. A 2xx is "no payment" only when the listed method is GET. */
export function classifyGet(status: number, headers: Headers, body: string, listedMethod: string | null): Omit<ProbeOutcome, "date" | "request"> {
  if (status === 402 && paymentOffer(headers, body)) {
    const facts = parsePaymentRequired(headers, body, parseWwwAuthenticate(headers.get("www-authenticate") ?? ""));
    return { status: "payment_required", httpStatus: status, detail: null, facts, obs: { required: true, facts } };
  }
  if (status >= 200 && status < 300 && (listedMethod ?? "GET") === "GET") return { status: "no_payment", httpStatus: status, detail: null, facts: null, obs: { required: false } };
  const detail = status === 402 ? "HTTP 402 without a payment offer" : status === 404 || status === 405 ? `our GET got ${status}${listedMethod && listedMethod !== "GET" ? ` (listed method ${listedMethod})` : ""}` : null;
  return { status: "other", httpStatus: status, detail, facts: null, obs: null, rateLimited: status === 429 || status === 503 };
}

export async function probeResource(r: { url: string; type: string; method: string | null }, date: string, timeoutMs = 10_000): Promise<ProbeOutcome> {
  if (r.type === "mcp") {
    const p = await probe(r.url, "streamable-http", { timeoutMs, retries: 0, readAuthMetadata: false, fallback: false, modern: false });
    const facts = p.payment?.requirements ?? null;
    const status: BazaarProbeStatus = p.status === "payment_required" ? "payment_required" : p.status === "ok" || p.status === "auth_required" ? "no_payment" : p.status === "unreachable" || p.status === "skipped" ? "unreachable" : "other";
    return { date, status, httpStatus: p.httpStatus ?? null, detail: status === "payment_required" || status === "no_payment" ? (p.status === "auth_required" ? "credentials challenge" : null) : clip(p.reason, 120), request: "initialize", facts, obs: observe(p.status, p.payment), rateLimited: p.httpStatus === 429 || p.httpStatus === 503 };
  }
  try {
    const { res } = await guardedFetch(r.url, { method: "GET", headers: { accept: "application/json" }, timeoutMs });
    const body = res.status === 402 ? await readSome(res) : (await res.body?.cancel().catch(() => {}), "");
    return { date, request: "GET", ...classifyGet(res.status, res.headers, body, r.method) };
  } catch (e) {
    const err = e as Error & { status?: string };
    return { date, request: "GET", status: "unreachable", httpStatus: null, detail: clip(err.message, 120), facts: null, obs: null };
  }
}

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

export interface ResourceState extends Omit<BazaarResource, "paymentChanges" | "payToShared"> { paymentHistory: PaymentPeriod[] }
export interface BazaarState { version: 1; run: string; catalog: BazaarManifest["catalog"]; resources: Record<string, ResourceState> }

/** Fold today's catalog into the state: new resources added, listed ones refreshed, missing ones marked not listed. */
export function mergeCatalog(prev: BazaarState | null, cat: CatalogRead, date: string): BazaarState {
  const resources: Record<string, ResourceState> = { ...(prev?.resources ?? {}) };
  const now = new Set<string>();
  for (const c of cat.items) {
    now.add(c.url);
    const p = resources[c.url];
    resources[c.url] = {
      url: c.url, key: c.key, host: c.host, type: c.type, method: c.method, description: c.description,
      listed: true, firstListed: p?.firstListed ?? date, lastListed: date, catalogUpdated: c.catalogUpdated, listing: c.listing,
      lastProbed: p?.lastProbed ?? null, probeStatus: p?.probeStatus ?? null, httpStatus: p?.httpStatus ?? null, probeDetail: p?.probeDetail ?? null, probeRequest: p?.probeRequest ?? null,
      payment: p?.payment ?? null, paymentDate: p?.paymentDate ?? null, paymentHistory: p?.paymentHistory ?? [],
    };
  }
  // Only a complete read can say a resource left the catalog.
  if (cat.complete) for (const [u, r] of Object.entries(resources)) if (!now.has(u) && r.listed) resources[u] = { ...r, listed: false };
  const hosts = new Set(cat.items.map((c) => c.host)).size;
  return { version: 1, run: date, catalog: { read: cat.items.length, reportedTotal: cat.reportedTotal, complete: cat.complete, hosts }, resources };
}

/**
 * Add the URLs our MCP Registry scan (expand state) saw answer HTTP 402 with a payment offer, now or in its payment
 * history (added 2027-01-02). Catalog entries at the same URL just get the date; the rest join as type "mcp".
 */
export function mergeScan402(state: BazaarState, scan: ExpandState | null): BazaarState {
  if (!scan) return state;
  for (const sv of Object.values(scan.servers ?? {})) {
    const now = sv.status === "payment_required" && !!sv.payment;
    if (!now && !(sv.paymentHistory ?? []).some((p) => p.required)) continue;
    const key = resourceKey(sv.url);
    if (!key) continue;
    const seen = now ? sv.lastScanned : (sv.paymentHistory ?? []).filter((p) => p.required).at(-1)?.to ?? sv.lastScanned;
    const r = state.resources[sv.url];
    if (r) { state.resources[sv.url] = { ...r, scan402: seen > (r.scan402 ?? "") ? seen : r.scan402 }; continue; }
    state.resources[sv.url] = {
      url: sv.url.slice(0, 500), key, host: new URL(key).host, type: "mcp", method: null, description: null,
      listed: false, firstListed: "", lastListed: "", catalogUpdated: null, listing: null,
      lastProbed: null, probeStatus: null, httpStatus: null, probeDetail: null, probeRequest: null,
      payment: null, paymentDate: null, paymentHistory: [], scan402: seen,
    };
  }
  return state;
}

/** Why a resource is checked: listed, seen by the MCP scan, or a payment offer on an earlier check. */
export function knownFrom(r: ResourceState): NonNullable<BazaarResource["knownFrom"]> {
  const out: NonNullable<BazaarResource["knownFrom"]> = [];
  if (r.listed) out.push("catalog");
  if (r.scan402) out.push("mcp_scan");
  if (r.paymentHistory.some((p) => p.required)) out.push("payment_history");
  return out;
}

/** Today's plan: every known 402 resource (knownFrom not empty), never checked first, then least recently checked; at most maxPerHost per host. */
export function planProbes(state: BazaarState, maxPerHost: number): ResourceState[] {
  const listed = Object.values(state.resources).filter((r) => knownFrom(r).length);
  listed.sort((a, b) => (a.lastProbed ?? "").localeCompare(b.lastProbed ?? "") || a.url.localeCompare(b.url));
  const per = new Map<string, number>();
  const out: ResourceState[] = [];
  for (const r of listed) {
    const n = (per.get(r.host) ?? 0) + 1;
    if (maxPerHost > 0 && n > maxPerHost) continue;
    per.set(r.host, n);
    out.push(r);
  }
  return out;
}

/** Fold one probe outcome into a resource (history starts on the first payment-required answer, as for MCP servers). */
export function applyProbe(r: ResourceState, o: ProbeOutcome): ResourceState {
  const prior = r.lastProbed && r.probeStatus ? { date: r.lastProbed, obs: r.probeStatus === "payment_required" ? ({ required: true, facts: r.payment } as PaymentObservation) : r.probeStatus === "no_payment" ? ({ required: false } as PaymentObservation) : null } : null;
  const hist = foldPayment(r.paymentHistory.length ? r.paymentHistory : undefined, o.date, o.obs, prior) ?? [];
  return {
    ...r,
    lastProbed: o.date, probeStatus: o.status, httpStatus: o.httpStatus, probeDetail: o.detail, probeRequest: o.request,
    ...(o.status === "payment_required" ? { payment: o.facts, paymentDate: o.date } : {}),
    paymentHistory: hist,
  };
}

// ---------------------------------------------------------------------------
// Publishing
// ---------------------------------------------------------------------------

const payTos = (f: PaymentFacts | null | undefined) => [...new Set((f?.options ?? []).map((o) => o.payTo).filter((x): x is string => !!x))];
/** Latest terms for a resource: what it published on our check, else what the catalog lists. */
const latestTerms = (r: ResourceState) => (r.probeStatus === "payment_required" && r.payment ? r.payment : r.listing);

/** payTo -> listed resources and hosts (from each resource's latest terms). EVM addresses compare case-insensitively. */
export function sharedPayTo(state: BazaarState): Map<string, SharedPayTo & { urls: string[] }> {
  const m = new Map<string, { payTo: string; urls: string[]; hosts: Set<string> }>();
  for (const r of Object.values(state.resources)) {
    if (!r.listed) continue;
    for (const p of payTos(latestTerms(r))) {
      const k = /^0x[0-9a-fA-F]{40}$/.test(p) ? p.toLowerCase() : p;
      let e = m.get(k);
      if (!e) m.set(k, (e = { payTo: p, urls: [], hosts: new Set() }));
      e.urls.push(r.url); e.hosts.add(r.host);
    }
  }
  const out = new Map<string, SharedPayTo & { urls: string[] }>();
  for (const [k, e] of m) if (e.urls.length > 1) out.set(k, { payTo: e.payTo, resources: e.urls.length, hosts: e.hosts.size, sampleHosts: [...e.hosts].sort().slice(0, SHARED_SAMPLE_HOSTS), urls: e.urls });
  return out;
}

/** Published facts: null option fields dropped (readers treat a missing field as null); `keep` limits the fields. */
const TERMS = new Set(["scheme", "network", "asset", "amountRaw", "amount", "decimals", "payTo"]);
function compactFacts(f: PaymentFacts | null, termsOnly = false, dropText = false): PaymentFacts | null {
  if (!f) return null;
  const options = f.options.map((o) => Object.fromEntries(Object.entries(o).filter(([k, v]) => v !== null && (!termsOnly || TERMS.has(k)) && !(dropText && (k === "description" || k === "resource" || k === "mimeType"))))) as unknown as PaymentFacts["options"];
  const top = Object.fromEntries(Object.entries(f).filter(([k, v]) => k !== "options" && v !== null && !(termsOnly && (k === "error" || k === "resource" || k === "challenge"))));
  return { ...(top as unknown as PaymentFacts), options };
}
/** History periods as published: options cut to the terms that define a period. */
const slimPeriod = (p: PaymentPeriod): PaymentPeriod => (p.facts ? { ...p, facts: compactFacts(p.facts, true) } : p);

/** Distinct Base payTo addresses (lower-cased) in the latest terms of every known 402 resource. */
export function basePayTos(state: BazaarState): string[] {
  const out = new Set<string>();
  for (const r of Object.values(state.resources)) {
    if (!knownFrom(r).length) continue;
    for (const o of latestTerms(r)?.options ?? []) { const a = basePayTo(o.network, o.payTo); if (a) out.add(a); }
  }
  return [...out].sort();
}

export function publish(state: BazaarState, generated = new Date().toISOString(), count = BAZAAR_PARTS, onchain: OnchainState | null = null): { manifest: BazaarManifest; parts: BazaarPart[] } {
  const shared = sharedPayTo(state);
  const parts: BazaarPart[] = Array.from({ length: count }, (_, part) => ({ part, latestRun: state.run, resources: {} }));
  const changesToday: BazaarManifest["changesToday"] = [];
  const byStatus: Record<string, number> = {};
  let probedToday = 0, parsedToday = 0, neverProbed = 0;
  const union = { catalog: 0, mcpScan: 0, mcpScanOnly: 0, paymentHistoryOnly: 0, total: 0 };
  for (const r of Object.values(state.resources).sort((a, b) => a.url.localeCompare(b.url))) {
    const changes = paymentChanges(r.paymentHistory);
    const from = knownFrom(r);
    if (from.length) union.total++;
    if (from.includes("catalog")) union.catalog++;
    if (from.includes("mcp_scan")) { union.mcpScan++; if (!r.listed) union.mcpScanOnly++; }
    if (from.length === 1 && from[0] === "payment_history") union.paymentHistoryOnly++;
    const chain = onchain ? (latestTerms(r)?.options ?? []).map((o) => basePayTo(o.network, o.payTo) && o.payTo).filter((p, i, a): p is string => !!p && a.findIndex((q) => q?.toLowerCase() === p.toLowerCase()) === i).map((p) => payToOnchain(onchain, p)).filter((x) => !!x) : [];
    const mine = payTos(latestTerms(r)).map((p) => shared.get(/^0x[0-9a-fA-F]{40}$/.test(p) ? p.toLowerCase() : p)).filter((x): x is SharedPayTo & { urls: string[] } => !!x);
    const out: BazaarResource = {
      ...r,
      listing: compactFacts(r.listing, false, true),
      payment: compactFacts(r.payment),
      paymentHistory: r.paymentHistory.map(slimPeriod),
      paymentChanges: changes,
      payToShared: r.listed ? mine.map(({ urls: _u, ...s }) => s) : [],
      knownFrom: from,
      ...(chain.length ? { payToOnchain: chain } : {}),
    };
    (parts[bazaarPartOf(r.key, count)].resources[r.key] ??= []).push(out);
    if (r.lastProbed === state.run) {
      probedToday++;
      byStatus[r.probeStatus ?? "other"] = (byStatus[r.probeStatus ?? "other"] ?? 0) + 1;
      if (r.probeStatus === "payment_required" && r.payment) parsedToday++;
    }
    if (from.length && !r.lastProbed) neverProbed++;
    for (const c of changes) if (c.date === state.run) changesToday.push({ ...c, url: r.url, host: r.host });
  }
  const multiHost = [...shared.values()].filter((s) => s.hosts > 1).sort((a, b) => b.hosts - a.hosts || b.resources - a.resources || a.payTo.localeCompare(b.payTo));
  return {
    manifest: {
      source: BAZAAR_SOURCE_NAME,
      sources: BAZAAR_SOURCES,
      generated,
      latestRun: state.run,
      catalog: state.catalog,
      tracked: Object.keys(state.resources).length,
      probedToday,
      byStatusToday: byStatus,
      parsedToday,
      neverProbed,
      changesToday: changesToday.slice(0, 1000),
      sharedPayTo: multiHost.slice(0, 200).map(({ urls: _u, ...s }) => s),
      sharedPayToCount: multiHost.length,
      parts: { count, path: "bazaar/part-{n}.json.gz" },
      union,
      ...(onchain ? { onchain: onchainSummary(onchain) } : {}),
      method: `Catalog: ${BAZAAR_SOURCE_NAME} discovery list (${BAZAAR_DOCS_URL}), read daily. Check: one read-only request per resource in rotation (GET with no body for HTTP resources, one MCP initialize for MCP resources), at most a fixed number per host per day; payment terms parsed as published. Also checked: URLs our MCP Registry scan saw answer HTTP 402 with a payment offer, and resources with a payment offer on an earlier check. On-chain: inbound USDC transfers to each Base payTo, from ${ONCHAIN_SOURCE_NOTE}. Nothing is paid or signed; no keys are held. Facts only; separate from the official MCP Registry scan.`,
    },
    parts,
  };
}

const ONCHAIN_SOURCE_NOTE = "a free public Base JSON-RPC (eth_getLogs on the USDC Transfer event in ranges under 50,000 blocks, eth_getCode), read forward daily and backfilled to the USDC deployment within a daily time budget";

export function onchainSummary(o: OnchainState): NonNullable<BazaarManifest["onchain"]> {
  const all = Object.values(o.addrs);
  const read = all.filter((s) => o.head !== null && s.from <= o.head);
  const week = read.filter((s) => s.from <= (o.head ?? 0) - WEEK_BLOCKS + 1);
  return {
    network: o.network, checked: o.checked, addresses: all.length, withFacts: read.length, with7d: week.length,
    inbound7dAny: week.filter((s) => s.recent.length > 0).length, historyComplete: all.filter((s) => s.from <= 2_680_000).length,
    contracts: all.filter((s) => s.code === true).length,
  };
}

export const BAZAAR_SECTION = "## Coinbase x402 Bazaar payment facts";
const esc = (v: unknown) => String(v ?? "").replace(/\|/g, "\\|").replace(/@/g, "@\u200b").replace(/\s+/g, " ").slice(0, 120);

export function bazaarMarkdown(m: BazaarManifest): string {
  const st = (k: string) => m.byStatusToday[k] ?? 0;
  const L = [
    BAZAAR_SECTION,
    "",
    `Source: ${BAZAAR_SOURCE_NAME} discovery catalog (${BAZAAR_DOCS_URL}), separate from the official MCP Registry counts above. One read-only request per resource in rotation; nothing was paid or signed. Facts only.`,
    "",
    `Catalog on ${m.latestRun}: ${m.catalog.read} resources read (catalog total ${m.catalog.reportedTotal ?? "not reported"}${m.catalog.complete ? "" : "; read incomplete"}), ${m.catalog.hosts} hosts. Tracked: ${m.tracked}. Not checked yet: ${m.neverProbed}.`,
    `Checked on ${m.latestRun}: ${m.probedToday} (payment required ${st("payment_required")}, terms parsed ${m.parsedToday}; no payment request ${st("no_payment")}; nothing about payment ${st("other")}; no answer ${st("unreachable")}).`,
    `payTo values on more than one host: ${m.sharedPayToCount}.`,
    ...(m.union ? [`Known 402 endpoints checked: ${m.union.total} (catalog ${m.union.catalog}; seen by our MCP Registry scan ${m.union.mcpScan}, of which not in the catalog ${m.union.mcpScanOnly}; earlier payment offer only ${m.union.paymentHistoryOnly}).`] : []),
    ...(m.onchain ? [`On-chain (${m.onchain.network}, read ${m.onchain.checked}): ${m.onchain.addresses} payTo addresses; ${m.onchain.with7d} with the last 7 days read, ${m.onchain.inbound7dAny} of them received USDC in those 7 days; history back to the USDC deployment read for ${m.onchain.historyComplete}; ${m.onchain.contracts} hold contract code.`] : []),
    "",
    `Changes first seen on ${m.latestRun}: ${m.changesToday.length}`,
  ];
  if (m.changesToday.length) {
    L.push("", "| resource | change | previous check | from | to |", "|---|---|---|---|---|");
    for (const c of m.changesToday.slice(0, 100)) {
      const from = c.kind === "amount_changed" ? c.amountFrom ?? c.amountRawFrom : (c.from ?? []).join(", ");
      const to = c.kind === "amount_changed" ? `${c.amountTo ?? c.amountRawTo}${c.percent !== null && c.percent !== undefined ? ` (${c.percent > 0 ? "+" : ""}${c.percent}%)` : ""}` : (c.to ?? []).join(", ");
      L.push(`| ${esc(c.url)} | ${c.kind} | ${c.previousDate} | ${esc(from)} | ${esc(to)} |`);
    }
  }
  if (m.sharedPayTo.length) {
    L.push("", "payTo values on the most hosts:", "", "| payTo | resources | hosts | sample hosts |", "|---|---:|---:|---|");
    for (const s of m.sharedPayTo.slice(0, 15)) L.push(`| ${esc(s.payTo)} | ${s.resources} | ${s.hosts} | ${esc(s.sampleHosts.join(", "))} |`);
  }
  L.push("", "Per-resource facts: latest/bazaar.json (manifest) and latest/bazaar/part-NNN.json.gz.", "");
  return L.join("\n");
}

