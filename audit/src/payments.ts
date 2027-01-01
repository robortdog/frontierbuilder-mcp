/**
 * Agent payment facts (added 2027-01-01): parse the payment requirements a server publishes in a payment-required
 * answer to our read-only scan, keep a per-server history of daily terms and list the day-to-day changes.
 *
 * Forms read (x402 spec: https://github.com/x402-foundation/x402, specs/x402-specification-v2.md, transports-v2/):
 *   - x402 v2 HTTP transport: HTTP 402 + `PAYMENT-REQUIRED` header, base64-encoded PaymentRequired JSON
 *     { x402Version: 2, error?, resource: { url, description, mimeType }, accepts: [{ scheme, network (CAIP-2), amount,
 *       asset, payTo, maxTimeoutSeconds, extra? }] }
 *   - x402 v1: HTTP 402 with the JSON body { x402Version: 1, error?, accepts: [{ scheme, network, maxAmountRequired,
 *       resource, description, mimeType, payTo, maxTimeoutSeconds, asset, extra? }] }
 *     (v2 bodies and mixed bodies, e.g. v2 with maxAmountRequired, are read the same way, field by field)
 *   - x402 MCP transport JSON-RPC error: code 402 or -32042 with `data` (or `data.x402`) = PaymentRequired
 *   - an `accepts` list without x402Version (recorded as protocol "other")
 * Nothing is paid or signed and no keys are held: this only reads an answer the scan already received.
 */
import {
  MAX_PAYMENT_CHANGES,
  MAX_PAYMENT_OPTIONS,
  MAX_PAYMENT_PERIODS,
  MCP_REGISTRY_URL,
  type PaymentChange,
  type PaymentFacts,
  type PaymentOption,
  type PaymentPeriod,
} from "../../src/paymentfacts.ts";

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------

/** Known stablecoin contracts (network in CAIP-2 form -> asset, lower-cased for EVM, exact for Solana -> symbol, decimals). Used only for decimals. */
const KNOWN_ASSETS: Record<string, Record<string, { symbol: string; decimals: number }>> = {
  "eip155:1": { "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": { symbol: "USDC", decimals: 6 } },
  "eip155:8453": { "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": { symbol: "USDC", decimals: 6 } },
  "eip155:84532": { "0x036cbd53842c5426634e7929541ec2318f3dcf7e": { symbol: "USDC", decimals: 6 } },
  "eip155:137": { "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": { symbol: "USDC", decimals: 6 } },
  "eip155:10": { "0x0b2c639c533813f4aa9d7837caf62653d097ff85": { symbol: "USDC", decimals: 6 } },
  "eip155:42161": { "0xaf88d065e77c8cc2239327c5edb3a432268e5831": { symbol: "USDC", decimals: 6 } },
  "eip155:43114": { "0xb97ef9ef8734c71904d8002f8b6bc66dd9c48a6e": { symbol: "USDC", decimals: 6 } },
  "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp": { EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v: { symbol: "USDC", decimals: 6 } },
  "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1": { "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU": { symbol: "USDC", decimals: 6 } },
};
/** x402 v1 network names -> CAIP-2, for the known-asset lookup only (the published name is what we record). */
const V1_NETWORKS: Record<string, string> = {
  ethereum: "eip155:1", mainnet: "eip155:1", base: "eip155:8453", "base-sepolia": "eip155:84532", polygon: "eip155:137",
  optimism: "eip155:10", arbitrum: "eip155:42161", avalanche: "eip155:43114",
  solana: "solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp", "solana-devnet": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
};

export function knownAsset(network: string | null, asset: string | null): { symbol: string; decimals: number } | null {
  if (!network || !asset) return null;
  const caip = network.includes(":") ? network : V1_NETWORKS[network.toLowerCase()];
  return (caip && KNOWN_ASSETS[caip]?.[caip.startsWith("eip155:") ? asset.toLowerCase() : asset]) || null;
}

/** "10000", 6 -> "0.01". Integers only; null otherwise. */
export function toUnits(raw: string, decimals: number): string | null {
  if (!/^\d+$/.test(raw) || !Number.isInteger(decimals) || decimals < 0 || decimals > 36) return null;
  const digits = raw.replace(/^0+(?=\d)/, "").padStart(decimals + 1, "0");
  const int = digits.slice(0, digits.length - decimals), frac = digits.slice(digits.length - decimals).replace(/0+$/, "");
  return frac ? `${int}.${frac}` : int;
}

// eslint-disable-next-line no-control-regex
const clean = (v: unknown, max = 200): string | null => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max) : null);
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null);
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

function parseOption(o: Record<string, unknown>, top: Record<string, unknown>): PaymentOption {
  const network = clean(o.network, 120), asset = clean(o.asset, 120);
  const extra = isObj(o.extra) ? o.extra : {};
  const field = o.amount !== undefined ? "amount" : o.maxAmountRequired !== undefined ? "maxAmountRequired" : null;
  const rawV = field ? o[field] : undefined;
  const amountRaw = typeof rawV === "number" && Number.isFinite(rawV) ? String(rawV) : clean(rawV, 80);
  const pubDec = typeof extra.decimals === "number" && Number.isInteger(extra.decimals) && extra.decimals >= 0 && extra.decimals <= 36 ? extra.decimals : null;
  const known = knownAsset(network, asset);
  const decimals = pubDec ?? known?.decimals ?? null;
  const res = isObj(top.resource) ? top.resource : {};
  return {
    scheme: clean(o.scheme, 60),
    network,
    asset,
    assetName: clean(extra.name, 60),
    amountRaw,
    amountField: amountRaw !== null ? field : null,
    decimals,
    decimalsSource: pubDec !== null ? "published" : known ? "known_asset" : null,
    amount: amountRaw !== null && decimals !== null ? toUnits(amountRaw, decimals) : null,
    assetSymbol: known?.symbol ?? null,
    payTo: clean(o.payTo, 128),
    resource: clean(o.resource, 300) ?? clean(res.url, 300) ?? clean(top.resource, 300),
    description: clean(o.description) ?? clean(res.description),
    mimeType: clean(o.mimeType, 80) ?? clean(res.mimeType, 80),
    maxTimeoutSeconds: num(o.maxTimeoutSeconds),
  };
}

/** A PaymentRequired-like object -> facts; null when it has no `accepts`. */
export function factsFrom(obj: unknown, source: PaymentFacts["source"]): PaymentFacts | null {
  if (!isObj(obj)) return null;
  const acc = Array.isArray(obj.accepts) ? obj.accepts : isObj(obj.accepts) ? [obj.accepts] : null;
  if (!acc) return null;
  const opts = acc.filter(isObj);
  const v = obj.x402Version;
  const version = typeof v === "number" && Number.isInteger(v) ? v : typeof v === "string" && /^\d{1,3}$/.test(v.trim()) ? Number(v) : null;
  const res = isObj(obj.resource) ? obj.resource : {};
  return {
    protocol: version !== null || source === "header" ? "x402" : "other",
    version,
    source,
    error: clean(obj.error),
    resource: clean(res.url, 300) ?? clean(obj.resource, 300),
    optionCount: opts.length,
    options: opts.slice(0, MAX_PAYMENT_OPTIONS).map((o) => parseOption(o, obj)),
  };
}

function decodeHeader(h: string): unknown {
  const t = h.trim();
  if (t.startsWith("{")) { try { return JSON.parse(t); } catch { return null; } }
  try {
    const b64 = t.replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(Buffer.from(b64, "base64").toString("utf8"));
  } catch { return null; }
}

const JSONRPC_PAYMENT_CODES = new Set([402, -32042]);

/** JSON-RPC error data of the x402 MCP transport: `data.x402` first, else `data`. */
export function factsFromRpcError(err: unknown): PaymentFacts | null {
  if (!isObj(err) || !JSONRPC_PAYMENT_CODES.has(Number(err.code))) return null;
  const d = err.data;
  return (isObj(d) && factsFrom(d.x402, "jsonrpc_error")) || factsFrom(d, "jsonrpc_error");
}

/** WWW-Authenticate challenge schemes that ask for a payment (HTTP "Payment" authentication scheme, x402, L402 / LSAT). */
export const PAYMENT_CHALLENGE_SCHEMES = new Set(["payment", "x402", "l402", "lsat"]);

type Challenge = { scheme: string; params: Record<string, string> };

/** First payment challenge among parsed WWW-Authenticate challenges, parameters as published (at most 10, clipped). */
export function paymentChallenge(challenges: Challenge[]): Challenge | null {
  const c = challenges.find((x) => PAYMENT_CHALLENGE_SCHEMES.has(x.scheme.toLowerCase()));
  if (!c) return null;
  const params = Object.fromEntries(Object.entries(c.params).slice(0, 10).map(([k, v]) => [k.slice(0, 40), clean(v) ?? ""]));
  return { scheme: c.scheme.slice(0, 20), params };
}

/**
 * Payment requirements in an HTTP answer (headers + body text): the PAYMENT-REQUIRED header first (the canonical x402
 * v2 location), then the body (x402 v1, or a JSON-RPC error with the x402 MCP transport codes), then a payment
 * challenge in WWW-Authenticate alone (`challenges`: the parsed header, passed by the caller). null when none parse.
 */
export function parsePaymentRequired(headers: Headers, body: string, challenges: Challenge[] = []): PaymentFacts | null {
  const challenge = paymentChallenge(challenges);
  const withChallenge = (f: PaymentFacts | null) => (f && challenge ? { ...f, challenge } : f);
  const h = headers.get("payment-required") ?? headers.get("x-payment-required");
  if (h) {
    const f = factsFrom(decodeHeader(h), "header");
    if (f) return withChallenge(f);
  }
  let j: unknown = null;
  try { j = JSON.parse(body); } catch { /* not JSON */ }
  if (Array.isArray(j)) j = j[0];
  const f = isObj(j) && isObj(j.error) && j.jsonrpc ? factsFromRpcError(j.error) : factsFrom(j, "body");
  if (f) return withChallenge(f);
  if (!challenge) return null;
  const x402 = challenge.scheme.toLowerCase() === "x402";
  return { protocol: x402 ? "x402" : "other", version: null, source: "www_authenticate", error: isObj(j) ? clean(j.error) : null, resource: null, optionCount: 0, options: [], challenge };
}

// ---------------------------------------------------------------------------
// History and changes
// ---------------------------------------------------------------------------

/** What one scan day says about payment: required (with what it published), answered without it, or nothing known. */
export type PaymentObservation = { required: true; facts: PaymentFacts | null } | { required: false } | null;

/** Observation from a scan status (+ the payment facts the probe kept). Unreachable / error / skipped say nothing. */
export function observe(status: string, payment?: { requirements?: PaymentFacts } | null): PaymentObservation {
  if (status === "payment_required") return { required: true, facts: payment?.requirements ?? null };
  if (status === "ok" || status === "auth_required") return { required: false };
  return null;
}

/** Terms that define a period: required, and per option scheme/network/asset/amount/payTo (not text fields). */
export function termsKey(o: Exclude<PaymentObservation, null>): string {
  if (!o.required) return "none";
  if (!o.facts) return "required:unparsed";
  return JSON.stringify(o.facts.options.map((x) => [x.scheme, x.network, x.asset, x.amountRaw, x.payTo]).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
}

const periodKey = (p: PaymentPeriod) => termsKey(p.required ? { required: true, facts: p.facts ?? null } : { required: false });

/**
 * Fold one day's observation into the periods (oldest first). A history starts only when payment is first seen;
 * `prior` (the server's previous answered day, if any) seeds it so "newly required" has a date. A second scan on the
 * same day with different terms replaces that day's period.
 */
export function foldPayment(periods: PaymentPeriod[] | undefined, date: string, obs: PaymentObservation, prior?: { date: string; obs: PaymentObservation } | null): PaymentPeriod[] | undefined {
  if (!obs) return periods;
  let out = [...(periods ?? [])];
  if (!out.length) {
    if (!obs.required) return periods;
    if (prior?.obs && prior.date < date) out.push(newPeriod(prior.date, prior.obs));
  }
  const last = out[out.length - 1];
  const key = termsKey(obs);
  if (last && periodKey(last) === key) {
    out[out.length - 1] = { ...last, to: date > last.to ? date : last.to, ...(obs.required ? { facts: obs.facts ?? last.facts ?? null } : {}) };
  } else if (last && last.from === date) {
    out[out.length - 1] = newPeriod(date, obs);
    // Same-day replacement may now equal the period before it: merge them back.
    const prev = out[out.length - 2];
    if (prev && periodKey(prev) === key) { out.pop(); out[out.length - 1] = { ...prev, to: date, ...(obs.required ? { facts: obs.facts ?? prev.facts ?? null } : {}) }; }
  } else {
    out.push(newPeriod(date, obs));
  }
  if (out.length > MAX_PAYMENT_PERIODS) out = out.slice(-MAX_PAYMENT_PERIODS);
  return out;
}

const newPeriod = (date: string, o: Exclude<PaymentObservation, null>): PaymentPeriod =>
  o.required ? { from: date, to: date, required: true, facts: o.facts ?? null } : { from: date, to: date, required: false };

const uniq = (xs: (string | null)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort();

export function percentChange(from: string, to: string): number | null {
  if (!/^\d+$/.test(from) || !/^\d+$/.test(to)) return null;
  const a = BigInt(from), b = BigInt(to);
  if (a === 0n) return null;
  // Two decimals, computed in integers: (b - a) * 10000 / a, rounded half away from zero.
  const q = ((b - a) * 20000n) / a;
  const r = q >= 0n ? (q + 1n) / 2n : (q - 1n) / 2n;
  return Number(r) / 100;
}

/** Day-to-day changes between consecutive periods (newest last, at most MAX_PAYMENT_CHANGES). */
export function paymentChanges(periods: PaymentPeriod[] | undefined): PaymentChange[] {
  const out: PaymentChange[] = [];
  const ps = periods ?? [];
  for (let i = 1; i < ps.length; i++) {
    const a = ps[i - 1], b = ps[i];
    const base = { date: b.from, previousDate: a.to };
    if (!a.required && b.required) { out.push({ ...base, kind: "payment_newly_required" }); continue; }
    if (a.required && !b.required) { out.push({ ...base, kind: "payment_no_longer_required" }); continue; }
    if (!a.required || !b.facts || !a.facts) continue;
    const pa = uniq(a.facts.options.map((o) => o.payTo)), pb = uniq(b.facts.options.map((o) => o.payTo));
    if (JSON.stringify(pa) !== JSON.stringify(pb)) out.push({ ...base, kind: "pay_to_changed", from: pa, to: pb });
    const na = uniq(a.facts.options.map((o) => `${o.network ?? "?"} ${o.asset ?? "?"}`)), nb = uniq(b.facts.options.map((o) => `${o.network ?? "?"} ${o.asset ?? "?"}`));
    if (JSON.stringify(na) !== JSON.stringify(nb)) out.push({ ...base, kind: "network_or_asset_changed", from: na, to: nb });
    const k = (o: PaymentOption) => `${o.scheme}|${o.network}|${o.asset}`;
    const before = new Map(a.facts.options.map((o) => [k(o), o]));
    const seen = new Set<string>();
    for (const o of b.facts.options) {
      const p = before.get(k(o));
      if (!p || seen.has(k(o)) || p.amountRaw === null || o.amountRaw === null || p.amountRaw === o.amountRaw) continue;
      seen.add(k(o));
      out.push({
        ...base, kind: "amount_changed", scheme: o.scheme, network: o.network, asset: o.asset,
        amountRawFrom: p.amountRaw, amountRawTo: o.amountRaw, amountFrom: p.amount, amountTo: o.amount,
        percent: percentChange(p.amountRaw, o.amountRaw),
      });
    }
  }
  return out.slice(-MAX_PAYMENT_CHANGES);
}

// ---------------------------------------------------------------------------
// Daily report (latest/payments.json + a section in drift-summary.md)
// ---------------------------------------------------------------------------

export const PAYMENTS_SECTION = "## Agent payment facts";

interface ServerLike {
  slug: string; name: string; registryId: string; url: string; scanList?: string; lastScanned: string; lastStatus: string;
  httpStatus?: number; payment?: PaymentFacts | null; paymentChanges?: PaymentChange[];
}

export interface PaymentsReport {
  latestScan: string;
  generated: string;
  /** Servers whose scan on latestScan got a payment-required answer. */
  paymentRequiredToday: number;
  /** Of those: HTTP 402 answers, and x402 JSON-RPC errors (HTTP 200). */
  http402Today: number;
  jsonRpcToday: number;
  /** Of those: requirements parsed (accepts list read), by protocol/version and by source. */
  parsedToday: number;
  byProtocol: Record<string, number>;
  bySource: Record<string, number>;
  /** Changes first seen on latestScan, one row per change. */
  changesToday: (PaymentChange & { slug: string; name: string; registryId: string; url: string })[];
  /** Latest parsed requirements of every server that answered payment-required on latestScan. */
  servers: { slug: string; name: string; registryId: string; url: string; scanList?: string; httpStatus: number | null; payment: PaymentFacts | null }[];
  method: string;
  sources: { name: string; url: string }[];
}

export function paymentsReport(servers: ServerLike[], latestScan: string, generated = new Date().toISOString()): PaymentsReport {
  const today = servers.filter((s) => s.lastStatus === "payment_required" && s.lastScanned === latestScan);
  const count = (xs: string[]) => xs.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});
  const parsed = today.filter((s) => s.payment);
  const changesToday = servers.flatMap((s) => (s.paymentChanges ?? []).filter((c) => c.date === latestScan).map((c) => ({ ...c, slug: s.slug, name: s.name, registryId: s.registryId, url: s.url })));
  return {
    latestScan,
    generated,
    paymentRequiredToday: today.length,
    http402Today: today.filter((s) => s.httpStatus === 402).length,
    jsonRpcToday: today.filter((s) => s.httpStatus !== 402).length,
    parsedToday: parsed.length,
    byProtocol: count(parsed.map((s) => `${s.payment!.protocol}${s.payment!.version !== null ? ` v${s.payment!.version}` : ""}`)),
    bySource: count(parsed.map((s) => s.payment!.source)),
    changesToday,
    servers: today.map((s) => ({ slug: s.slug, name: s.name, registryId: s.registryId, url: s.url, ...(s.scanList ? { scanList: s.scanList } : {}), httpStatus: s.httpStatus ?? null, payment: s.payment ?? null })),
    method: "Read-only scan (initialize + tools/list) of remote servers listed in the official MCP Registry; payment requirements are read from the payment-required answer as published. Nothing is paid or signed and no keys are held. Facts only.",
    sources: [{ name: "Official MCP Registry", url: MCP_REGISTRY_URL }, { name: "x402 specification", url: "https://github.com/x402-foundation/x402" }],
  };
}

const esc = (v: unknown) => String(v ?? "").replace(/\|/g, "\\|").replace(/@/g, "@\u200b").replace(/\s+/g, " ").slice(0, 160);

export function paymentsMarkdown(r: PaymentsReport): string {
  const L = [
    PAYMENTS_SECTION,
    "",
    `Servers listed in the official MCP Registry (${MCP_REGISTRY_URL}) that answered our read-only scan on ${r.latestScan} with a payment-required response, and the terms they published. Nothing was paid or signed. Facts only.`,
    "",
    `Payment required on ${r.latestScan}: ${r.paymentRequiredToday} servers (HTTP 402: ${r.http402Today}; x402 JSON-RPC error: ${r.jsonRpcToday}). Requirements parsed: ${r.parsedToday} (${Object.entries(r.byProtocol).map(([k, v]) => `${k}: ${v}`).join(", ") || "none"}).`,
    "",
    `Changes first seen on ${r.latestScan}: ${r.changesToday.length}`,
  ];
  if (r.changesToday.length) {
    L.push("", "| server | URL | change | previous scan | from | to |", "|---|---|---|---|---|---|");
    for (const c of r.changesToday.slice(0, 100)) {
      const from = c.kind === "amount_changed" ? `${c.amountFrom ?? c.amountRawFrom}` : (c.from ?? []).join(", ");
      const to = c.kind === "amount_changed" ? `${c.amountTo ?? c.amountRawTo}${c.percent !== null && c.percent !== undefined ? ` (${c.percent > 0 ? "+" : ""}${c.percent}%)` : ""}` : (c.to ?? []).join(", ");
      L.push(`| ${esc(c.name)} | ${c.url} | ${c.kind} | ${c.previousDate} | ${esc(from)} | ${esc(to)} |`);
    }
  }
  L.push("", "Full list with parsed requirements: latest/payments.json", "");
  return L.join("\n");
}

/** Replace (or append) a `## ` section by its heading. */
export function withSection(md: string, heading: string, section: string): string {
  const i = md.indexOf(heading);
  if (i < 0) return `${md.replace(/\s*$/, "")}\n\n${section}`;
  const rest = md.slice(i + heading.length);
  const next = rest.search(/\n## /);
  return `${md.slice(0, i)}${section}${next >= 0 ? rest.slice(next + 1) : ""}`;
}
