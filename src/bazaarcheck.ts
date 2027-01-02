// check_payment_endpoint and GET /check?resource=: our facts on one paid x402 endpoint from the Coinbase x402 Bazaar
// catalog (src/bazaar.ts has the data layout). Reads drift-data latest/bazaar.json (next to servers.json) and one
// gzipped part file. Never throws on data errors; never contacts the endpoint itself.

import { z } from "zod";
import {
  BAZAAR_DOCS_URL,
  BAZAAR_SOURCE_NAME,
  bazaarPartOf,
  bazaarPartPath,
  cleanBazaarManifest,
  formatBazaarResource,
  resourceKey,
  validResource,
  type BazaarManifest,
  type BazaarResource,
} from "./bazaar";
import { paymentChangeOut, paymentFactsOut, paymentPeriodOut } from "./paymentfacts";
import { ATTRIBUTION } from "./radar";
import { paymentChangeSchema, paymentSchema, sourceField, SOURCE } from "./structured";

const TTL_MS = 300_000;
const manifestMemo = new Map<string, { at: number; value: Promise<BazaarManifest | null> }>();
const partMemo = new Map<string, { at: number; value: Promise<Record<string, unknown[]> | null> }>();

/** bazaar.json next to a servers.json URL. */
export const bazaarUrlFor = (serversUrl: string) => new URL("bazaar.json", serversUrl).toString();

export function loadBazaarManifest(url: string, now = Date.now(), fetcher: typeof fetch = fetch): Promise<BazaarManifest | null> {
  const hit = manifestMemo.get(url);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const value = (async () => {
    try {
      const res = await fetcher(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(5000), cf: { cacheTtl: 300, cacheEverything: true } } as RequestInit);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return cleanBazaarManifest(await res.json());
    } catch (err) {
      console.log(JSON.stringify({ event: "bazaar_fetch_failed", error: String(err) }));
      return null;
    }
  })();
  manifestMemo.set(url, { at: now, value });
  return value;
}

async function loadPart(url: string, now: number, fetcher: typeof fetch): Promise<Record<string, unknown[]> | null> {
  const hit = partMemo.get(url);
  if (hit && now - hit.at < TTL_MS) return hit.value;
  const value = (async () => {
    try {
      const res = await fetcher(url, { signal: AbortSignal.timeout(5000), cf: { cacheTtl: 300, cacheEverything: true } } as RequestInit);
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const text = url.endsWith(".gz") ? await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text() : await res.text();
      const j = JSON.parse(text) as { resources?: Record<string, unknown[]> };
      return j && typeof j.resources === "object" ? j.resources : null;
    } catch (err) {
      console.log(JSON.stringify({ event: "bazaar_part_failed", error: String(err) }));
      return null;
    }
  })();
  if (partMemo.size > 64) partMemo.clear();
  partMemo.set(url, { at: now, value });
  return value;
}

export interface PaymentEndpointDeps { serversUrl: string; now?: () => number; fetcher?: typeof fetch }

/** Resource URL from a query: credentials and #fragment dropped; the query string is dropped too (lookups use scheme + host + path). */
export function cleanResourceQuery(raw: unknown): { value: string; key: string | null; removed: string[] } {
  const removed: string[] = [];
  const s = typeof raw === "string" ? raw.trim().slice(0, 2000) : "";
  let u: URL;
  try { u = new URL(s); } catch { return { value: "", key: null, removed }; }
  if (u.username || u.password) { u.username = ""; u.password = ""; removed.push("credentials"); }
  if (u.search) { u.search = ""; removed.push("query"); }
  if (u.hash) { u.hash = ""; removed.push("fragment"); }
  const value = u.toString();
  return { value, key: resourceKey(value), removed };
}

export async function checkPaymentEndpoint(query: string, deps: PaymentEndpointDeps) {
  const now = deps.now?.() ?? Date.now();
  const fetcher = deps.fetcher ?? fetch;
  const key = resourceKey(query);
  const mUrl = bazaarUrlFor(deps.serversUrl);
  const manifest = await loadBazaarManifest(mUrl, now, fetcher);
  let matches: BazaarResource[] = [];
  if (manifest && key) {
    const part = await loadPart(new URL(bazaarPartPath(manifest.parts.path, bazaarPartOf(key, manifest.parts.count)), mUrl).toString(), now, fetcher);
    matches = (part?.[key] ?? []).filter(validResource).slice(0, 10);
    // A listed resource first, then the most recently checked.
    matches.sort((a, b) => Number(b.listed) - Number(a.listed) || String(b.lastProbed ?? "").localeCompare(String(a.lastProbed ?? "")));
  }
  const found = matches.length > 0;
  const text = !manifest
    ? `The ${BAZAAR_SOURCE_NAME} data could not be loaded right now. Try again in a few minutes.\n\n${ATTRIBUTION}`
    : !found
      ? [
          `"${query}" is not in the ${BAZAAR_SOURCE_NAME} catalog as of ${manifest.latestRun} (${manifest.catalog.read} resources read; ${BAZAAR_DOCS_URL}). That is not a signal either way: many x402 endpoints are not listed there.`,
          "For a remote MCP server, call check_mcp_server (official MCP Registry scan) instead.",
          "",
          `Data date: ${manifest.latestRun}.`,
          ATTRIBUTION,
        ].join("\n")
      : [
          ...matches.map(formatBazaarResource).flatMap((t, i) => (i ? ["", t] : [t])),
          "",
          `Data date: ${manifest.latestRun}. Source list: ${BAZAAR_SOURCE_NAME} (${BAZAAR_DOCS_URL}), separate from the official MCP Registry.`,
          ATTRIBUTION,
        ].join("\n");
  return {
    found,
    loaded: !!manifest,
    text,
    structuredContent: {
      query,
      found,
      resources: matches.map(resourceOut),
      catalog: manifest ? { source: BAZAAR_SOURCE_NAME, docs_url: BAZAAR_DOCS_URL, latest_run: manifest.latestRun, resources_read: manifest.catalog.read, reported_total: manifest.catalog.reportedTotal } : null,
      data_date: manifest?.latestRun ?? "",
      source: SOURCE,
    } satisfies z.infer<typeof checkPaymentEndpointOutput>,
  };
}

const s = (v: unknown) => (typeof v === "string" ? v : null);

export function resourceOut(r: BazaarResource) {
  return {
    url: r.url,
    host: String(r.host ?? ""),
    type: String(r.type ?? "http"),
    listed_method: s(r.method),
    description: s(r.description),
    listed: r.listed === true,
    first_listed: String(r.firstListed ?? ""),
    last_listed: String(r.lastListed ?? ""),
    catalog_updated: s(r.catalogUpdated),
    last_checked: s(r.lastProbed),
    check_request: r.probeRequest === "GET" || r.probeRequest === "initialize" ? r.probeRequest : null,
    check_status: r.probeStatus === "payment_required" || r.probeStatus === "no_payment" || r.probeStatus === "other" || r.probeStatus === "unreachable" ? r.probeStatus : null,
    http_status: typeof r.httpStatus === "number" ? r.httpStatus : null,
    check_detail: s(r.probeDetail),
    payment: paymentFactsOut(r.payment),
    payment_date: s(r.paymentDate),
    listing: paymentFactsOut(r.listing),
    payment_history: Array.isArray(r.paymentHistory) ? r.paymentHistory.map(paymentPeriodOut) : [],
    payment_changes: Array.isArray(r.paymentChanges) ? r.paymentChanges.map(paymentChangeOut) : [],
    pay_to_shared: (Array.isArray(r.payToShared) ? r.payToShared : []).map((x) => ({
      pay_to: String(x.payTo), resources: Number(x.resources) || 0, hosts: Number(x.hosts) || 0, sample_hosts: Array.isArray(x.sampleHosts) ? x.sampleHosts.map(String) : [],
    })),
    known_from: (Array.isArray(r.knownFrom) ? r.knownFrom : r.listed ? ["catalog"] : []).map(String),
    scan_402: s(r.scan402),
    payto_onchain: (Array.isArray(r.payToOnchain) ? r.payToOnchain : []).map((o) => ({
      pay_to: String(o.payTo),
      network: String(o.network),
      first_seen: s(o.firstSeen),
      last_inbound: s(o.lastInbound),
      inbound_7d: typeof o.inbound7d === "number" ? o.inbound7d : null,
      is_contract: typeof o.isContract === "boolean" ? o.isContract : null,
      history_from: s(o.historyFrom),
      history_complete: o.historyComplete === true,
      source: String(o.source ?? ""),
      checked: String(o.checked ?? ""),
    })),
  };
}

const periodSchema = z.looseObject({
  from: z.string(), to: z.string(), required: z.boolean(), pay_to: z.array(z.string()),
  options: z.array(z.looseObject({ scheme: z.string().nullable(), network: z.string().nullable(), asset: z.string().nullable(), amount_raw: z.string().nullable(), amount: z.string().nullable(), pay_to: z.string().nullable() })),
});

export const paymentResourceSchema = z.looseObject({
  url: z.string().describe("Resource URL as listed in the catalog."),
  host: z.string(),
  type: z.string().describe('Catalog type: "http" or "mcp".'),
  listed_method: z.string().nullable().describe("HTTP method the catalog lists for the resource (GET / POST)."),
  description: z.string().nullable().describe("Catalog description, at most 300 characters."),
  listed: z.boolean().describe("In the catalog on its latest read."),
  first_listed: z.string(),
  last_listed: z.string(),
  catalog_updated: z.string().nullable().describe("Catalog lastUpdated, as published."),
  last_checked: z.string().nullable().describe("Date of our latest read-only request; null = not checked yet (rotation)."),
  check_request: z.enum(["GET", "initialize"]).nullable().describe("What we sent: one GET with no body, or the MCP scan's initialize (+ tools/list if it answers)."),
  check_status: z.enum(["payment_required", "no_payment", "other", "unreachable"]).nullable().describe("payment_required = payment offer published; no_payment = answered without one; other = the answer says nothing about payment (e.g. 404/405 to our GET on a POST resource); unreachable = no answer."),
  http_status: z.number().int().nullable(),
  check_detail: z.string().nullable(),
  payment: paymentSchema.describe("Terms the endpoint itself published on our latest check that answered payment_required, parsed as published."),
  payment_date: z.string().nullable(),
  listing: paymentSchema.describe("Terms as listed in the catalog (its accepts list), source catalog."),
  payment_history: z.array(periodSchema).describe("Terms per run of check days, oldest first."),
  payment_changes: z.array(paymentChangeSchema).describe("Day-to-day changes with dates: payTo, network or asset, amount (with percent), newly / no longer required. Facts, not a judgement."),
  pay_to_shared: z.array(z.looseObject({ pay_to: z.string(), resources: z.number().int(), hosts: z.number().int(), sample_hosts: z.array(z.string()) }))
    .describe("payTo values in the latest terms that also appear on other listed resources: how many resources (this one included) and hosts."),
  known_from: z.array(z.string()).describe('Why we check it: "catalog" (Bazaar catalog), "mcp_scan" (our MCP Registry scan saw a payment offer), "payment_history" (an earlier check saw one).'),
  scan_402: z.string().nullable().describe("Latest date our MCP Registry scan saw this URL answer HTTP 402 with a payment offer."),
  payto_onchain: z.array(z.looseObject({
    pay_to: z.string(),
    network: z.string().describe("CAIP-2 network; Base mainnet (eip155:8453) only for now."),
    first_seen: z.string().nullable().describe("Date of the first inbound USDC transfer in the blocks read (complete only when history_complete)."),
    last_inbound: z.string().nullable().describe("Date of the latest inbound USDC transfer in the blocks read."),
    inbound_7d: z.number().int().nullable().describe("Inbound USDC transfers in the 7 days before `checked`; null until those blocks are read."),
    is_contract: z.boolean().nullable().describe("The address holds contract code (an EIP-7702 delegation counts as not a contract)."),
    history_from: z.string().nullable().describe("Date of the oldest block read for this address."),
    history_complete: z.boolean().describe("true when blocks were read back to the USDC deployment on Base."),
    source: z.string().describe("Public data source: Base JSON-RPC eth_getLogs (USDC Transfer event) and eth_getCode; no keys."),
    checked: z.string(),
  })).describe("On-chain facts per Base payTo in the latest terms: USDC transfers received, read from public Base RPC. Facts only, not a judgement."),
});

export const checkPaymentEndpointOutput = z.looseObject({
  query: z.string(),
  found: z.boolean().describe("false = not in the catalog (no data; not a signal either way)."),
  resources: z.array(paymentResourceSchema).describe("Catalog resources at this URL (scheme + host + path), at most 10."),
  catalog: z.looseObject({ source: z.string(), docs_url: z.string(), latest_run: z.string(), resources_read: z.number().int(), reported_total: z.number().int().nullable() }).nullable(),
  data_date: z.string().describe("YYYY-MM-DD date of the catalog data (latest daily run); empty when the data could not be loaded."),
  source: sourceField,
});
