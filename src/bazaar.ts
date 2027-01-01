// Coinbase x402 Bazaar payment endpoints (check_payment_endpoint, GET /check?resource=). Pure data + lookup keys +
// formatting, no Workers APIs, shared by the Worker and the audit job (audit/src/bazaar.ts, audit/scripts/bazaar.ts).
//
// Source: the Coinbase x402 Bazaar discovery catalog (https://docs.cdp.coinbase.com/x402/bazaar), a list of paid x402
// resources published by Coinbase. This is a separate source from the official MCP Registry: its resources and counts
// are never mixed with the MCP server scan. Published daily to the drift-data branch:
//   latest/bazaar.json                  manifest (BazaarManifest): counts, today's changes, shared payTo facts, part layout
//   latest/bazaar/part-NNN.json.gz      BazaarPart (gzipped JSON): resource key -> BazaarResource[], by partOf(key)
// Facts only, as listed in the catalog and as each resource answered one read-only request. Nothing is paid or signed
// and no keys are held. No scores, ratings or judgements.

import { fnv1a } from "./servers";
import {
  paymentChangeText,
  paymentFactsText,
  type PaymentChange,
  type PaymentFacts,
  type PaymentPeriod,
} from "./paymentfacts";

export const BAZAAR_SOURCE_NAME = "Coinbase x402 Bazaar";
export const BAZAAR_DOCS_URL = "https://docs.cdp.coinbase.com/x402/bazaar";
export const BAZAAR_API_URL = "https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources";
export const BAZAAR_SOURCES = [
  { name: `${BAZAAR_SOURCE_NAME} discovery catalog`, url: BAZAAR_DOCS_URL },
  { name: "x402 specification", url: "https://github.com/x402-foundation/x402" },
];
export const BAZAAR_PARTS = 256;
/** Hosts shown per shared payTo (the count is always complete). */
export const SHARED_SAMPLE_HOSTS = 5;

/** How the one read-only request went. */
export type BazaarProbeStatus =
  /** HTTP 402 (or an x402 JSON-RPC error for MCP resources) with a payment offer. */
  | "payment_required"
  /** Answered 2xx (GET resources) or tools/list / a credentials challenge (MCP resources) without a payment request. */
  | "no_payment"
  /** Answered, but the answer says nothing about payment (e.g. 404/405 to our GET on a POST resource, 401, 5xx). */
  | "other"
  /** DNS, TLS, timeout, connection error, or a non-public host. */
  | "unreachable";

export interface SharedPayTo {
  payTo: string;
  /** Listed catalog resources whose latest terms name this payTo. */
  resources: number;
  /** Distinct hosts among them. */
  hosts: number;
  sampleHosts: string[];
}

export interface BazaarResource {
  /** Resource URL as listed. */
  url: string;
  /** Lookup key: lower-cased scheme + host, path without a trailing slash (query and fragment dropped). */
  key: string;
  host: string;
  /** Catalog `type`: "http" or "mcp". */
  type: string;
  /** HTTP method from the catalog's bazaar extension (GET / POST), if listed. */
  method: string | null;
  description: string | null;
  /** In the catalog on the latest catalog read. */
  listed: boolean;
  firstListed: string;
  lastListed: string;
  /** Catalog `lastUpdated`, as published. */
  catalogUpdated: string | null;
  /** Terms as listed in the catalog (its accepts list), parsed with the same parser; source "catalog". */
  listing: PaymentFacts | null;
  /** Latest read-only request (date, outcome, HTTP status, short detail). */
  lastProbed: string | null;
  probeStatus: BazaarProbeStatus | null;
  httpStatus: number | null;
  probeDetail: string | null;
  /** What we sent: "GET" (HTTP resources, whatever their listed method) or "initialize" (MCP resources). */
  probeRequest: "GET" | "initialize" | null;
  /** Terms the resource itself published on the latest probe that answered payment_required. */
  payment: PaymentFacts | null;
  paymentDate: string | null;
  /** Payment terms per run of probe days and their day-to-day changes (same rules as the MCP server scan). */
  paymentHistory: PaymentPeriod[];
  paymentChanges: PaymentChange[];
  /** payTo values in the latest terms that also appear on other listed resources (resources / hosts counts). */
  payToShared: SharedPayTo[];
}

export interface BazaarPart { part: number; latestRun: string; resources: Record<string, BazaarResource[]> }

export interface BazaarManifest {
  source: string;
  sources: { name: string; url: string }[];
  generated: string;
  latestRun: string;
  /** Catalog read on latestRun: items read and the catalog's own reported total. */
  catalog: { read: number; reportedTotal: number | null; complete: boolean; hosts: number };
  /** Resources tracked (listed now, or listed before and kept with listed: false). */
  tracked: number;
  /** Today's read-only requests. */
  probedToday: number;
  byStatusToday: Record<string, number>;
  parsedToday: number;
  /** Resources never probed yet (they rotate in, least recently probed first, a cap per host per day). */
  neverProbed: number;
  changesToday: (PaymentChange & { url: string; host: string })[];
  /** payTo values on more than one host (top by hosts). */
  sharedPayTo: SharedPayTo[];
  sharedPayToCount: number;
  parts: { count: number; path: string };
  method: string;
}

/** Lookup key of a resource URL; null if it does not parse as http(s). */
export function resourceKey(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw.trim()); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const path = u.pathname.replace(/\/+$/, "");
  return `${u.protocol}//${u.host.toLowerCase()}${path}`;
}

export const bazaarPartOf = (key: string, count = BAZAAR_PARTS) => fnv1a(key) % count;
export const bazaarPartPath = (path: string, n: number) => path.replace("{n}", String(n).padStart(3, "0"));

export function cleanBazaarManifest(raw: unknown): BazaarManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as BazaarManifest;
  if (typeof m.latestRun !== "string" || !m.parts || !Number.isInteger(m.parts.count) || m.parts.count < 1 || m.parts.count > 4096) return null;
  if (typeof m.parts.path !== "string" || !m.parts.path.includes("{n}") || /^[a-z]+:|^\/|\.\./i.test(m.parts.path)) return null;
  return m;
}

export const validResource = (r: unknown): r is BazaarResource =>
  !!r && typeof r === "object" && typeof (r as BazaarResource).url === "string" && typeof (r as BazaarResource).key === "string" && Array.isArray((r as BazaarResource).paymentChanges ?? []);

const STATUS_TEXT: Record<BazaarProbeStatus, string> = {
  payment_required: "payment required (payment offer published)",
  no_payment: "answered without a payment request",
  other: "answered, nothing about payment",
  unreachable: "did not answer",
};

export function formatBazaarResource(r: BazaarResource): string {
  const L: string[] = [];
  L.push(`Payment endpoint: ${r.url}`);
  L.push(`Source: ${BAZAAR_SOURCE_NAME} catalog (${BAZAAR_DOCS_URL}), type ${r.type}${r.method ? `, listed method ${r.method}` : ""}; ${r.listed ? `listed on ${r.lastListed}` : `not listed since ${r.lastListed}`} (first seen ${r.firstListed})`);
  if (r.description) L.push(`Catalog description: ${r.description}`);
  if (r.lastProbed) {
    L.push(`Our read-only check (${r.probeRequest === "initialize" ? "the MCP scan requests: initialize, then tools/list if it answers" : "one GET, no body"}) on ${r.lastProbed}: ${STATUS_TEXT[r.probeStatus ?? "other"]}${r.httpStatus !== null ? `, HTTP ${r.httpStatus}` : ""}${r.probeDetail ? ` (${r.probeDetail})` : ""}`);
  } else {
    L.push("Our read-only check: not yet (resources are checked in rotation, least recently checked first)");
  }
  if (r.payment && r.paymentDate) L.push(...paymentFactsText(r.payment, r.paymentDate).filter((l) => !l.includes("official MCP Registry")));
  if (r.listing) L.push(...paymentFactsText(r.listing, r.lastListed).filter((l) => !l.includes("official MCP Registry")).map((l, i) => (i === 0 ? l.replace(/^Payment requirements published/, "Terms as listed in the catalog") : l)));
  if (r.paymentChanges.length) L.push(`Payment changes seen (day to day): ${r.paymentChanges.slice(-5).map(paymentChangeText).join("; ")}`);
  else if (r.paymentHistory.length) L.push(`Payment changes seen (day to day): none since ${r.paymentHistory[0].from}`);
  for (const s of r.payToShared) L.push(`payTo ${s.payTo} also appears on ${s.resources - 1} other listed resource${s.resources - 1 === 1 ? "" : "s"} across ${s.hosts} host${s.hosts === 1 ? "" : "s"}${s.sampleHosts.length ? ` (e.g. ${s.sampleHosts.join(", ")})` : ""}`);
  L.push("Nothing was paid or signed; no keys are held. Facts only.");
  return L.join("\n");
}
