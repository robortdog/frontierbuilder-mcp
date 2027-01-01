// Agent payment facts (added 2027-01-01): what a remote MCP server published when it answered our read-only scan with a
// payment-required response (HTTP 402 with an x402 PAYMENT-REQUIRED header or body, or an x402 JSON-RPC error), and
// how that changed from day to day. Pure types + formatting, shared by the Worker (check_mcp_server, /check) and the
// audit index builder (audit/src/payments.ts parses and folds the history).
//
// Facts only, exactly as published: no scores, no judgements. Nothing is ever paid or signed and no keys are held;
// the scanner only reads the answer to its initialize / tools/list request.

/** One payment option from the published `accepts` list. Strings are as published (trimmed, at most 200 characters). */
export interface PaymentOption {
  scheme: string | null;
  /** As published: x402 v1 names ("base", "solana") or CAIP-2 ids ("eip155:8453"). */
  network: string | null;
  /** Token contract / mint address (or other asset id) as published. */
  asset: string | null;
  /** `extra.name` as published (e.g. "USDC"), if any. */
  assetName: string | null;
  /** Amount in the asset's smallest unit, as published (x402 v1 `maxAmountRequired`, v2 `amount`). */
  amountRaw: string | null;
  /** Field the amount came from. */
  amountField: "amount" | "maxAmountRequired" | null;
  /** Token decimals when known: published in `extra.decimals`, or from our short list of known stablecoin contracts. */
  decimals: number | null;
  decimalsSource: "published" | "known_asset" | null;
  /** amountRaw in asset units (decimal string), only when decimals are known. */
  amount: string | null;
  /** Symbol from our known-asset list (e.g. "USDC"), only for a known contract. */
  assetSymbol: string | null;
  payTo: string | null;
  /** Resource URL (v1 per option; v2 top-level `resource.url`). */
  resource: string | null;
  description: string | null;
  mimeType: string | null;
  maxTimeoutSeconds: number | null;
}

export interface PaymentFacts {
  /** "x402": x402Version published or the PAYMENT-REQUIRED header used; "other": an `accepts` list without x402Version. */
  protocol: "x402" | "other";
  /** x402Version as published; null when not published. */
  version: number | null;
  /**
   * Where the requirements were read: PAYMENT-REQUIRED header (x402 v2 HTTP transport), the 402 response body, a
   * JSON-RPC error's data (x402 MCP transport codes 402 / -32042), or only a payment challenge in WWW-Authenticate
   * (HTTP "Payment" authentication scheme, or an x402 / L402 challenge) when nothing else was published.
   */
  source: "header" | "body" | "jsonrpc_error" | "www_authenticate" | "catalog";
  /** The payment challenge from WWW-Authenticate on the 402, if any: scheme and its parameters as published (names lower-cased, as they are case-insensitive; at most 10, values at most 200 characters). */
  challenge?: { scheme: string; params: Record<string, string> } | null;
  /** `error` text as published, if any. */
  error: string | null;
  /** Top-level resource URL (x402 v2 `resource.url`), if any. */
  resource: string | null;
  /** Options published (the list below keeps at most MAX_PAYMENT_OPTIONS). */
  optionCount: number;
  options: PaymentOption[];
}

export const MAX_PAYMENT_OPTIONS = 10;

/** A run of consecutive scan days with the same payment terms (payTo, network, asset, scheme, amount). */
export interface PaymentPeriod {
  /** First and last scan date (YYYY-MM-DD) with these terms. */
  from: string;
  to: string;
  /** true = answered with a payment-required response; false = answered (tools/list or a credentials challenge) without one. */
  required: boolean;
  /** Latest parsed requirements seen in this period (required only; null if the answer could not be parsed). */
  facts?: PaymentFacts | null;
}

export type PaymentChangeKind =
  | "payment_newly_required"
  | "payment_no_longer_required"
  | "pay_to_changed"
  | "network_or_asset_changed"
  | "amount_changed";

export interface PaymentChange {
  /** First scan date with the new terms. */
  date: string;
  /** Last scan date with the previous terms (the change happened between the two). */
  previousDate: string;
  kind: PaymentChangeKind;
  /** pay_to_changed: payTo values; network_or_asset_changed: "network asset" pairs. */
  from?: string[];
  to?: string[];
  /** amount_changed: the option (scheme, network, asset) and both amounts. */
  scheme?: string | null;
  network?: string | null;
  asset?: string | null;
  amountRawFrom?: string;
  amountRawTo?: string;
  amountFrom?: string | null;
  amountTo?: string | null;
  /** (to - from) / from * 100, two decimals; null when from is 0 or not an integer. */
  percent?: number | null;
}

/** Periods and changes kept per server (newest last). */
export const MAX_PAYMENT_PERIODS = 20;
export const MAX_PAYMENT_CHANGES = 20;

export const MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io";
export const X402_SPEC_URL = "https://github.com/x402-foundation/x402/blob/main/specs/x402-specification-v2.md";

const opt = (o: PaymentOption) => {
  const amt = o.amountRaw === null ? "amount not published" : o.amount !== null ? `${o.amount} ${o.assetSymbol ?? o.assetName ?? "units"} (raw ${o.amountRaw}, ${o.decimals} decimals)` : `raw ${o.amountRaw} (decimals not known)`;
  return [
    o.scheme ?? "scheme ?",
    `network ${o.network ?? "?"}`,
    `asset ${o.asset ?? "?"}${o.assetName && o.assetSymbol !== o.assetName ? ` (${o.assetName})` : ""}`,
    amt,
    `payTo ${o.payTo ?? "?"}`,
    ...(o.maxTimeoutSeconds !== null ? [`max timeout ${o.maxTimeoutSeconds} s`] : []),
  ].join(", ");
};

export function paymentFactsText(f: PaymentFacts, date: string): string[] {
  const from = f.source === "header" ? "PAYMENT-REQUIRED header" : f.source === "body" ? "402 response body" : f.source === "jsonrpc_error" ? "JSON-RPC error data" : f.source === "catalog" ? "Coinbase x402 Bazaar catalog listing" : "WWW-Authenticate challenge only";
  const proto = f.protocol === "x402" ? `x402${f.version !== null ? ` v${f.version}` : ""}` : f.source === "www_authenticate" ? `${f.challenge?.scheme ?? "payment"} challenge` : "accepts list, no x402Version";
  const L = [`Payment requirements published on ${date} (${proto}, from the ${from}; read only, nothing was paid or signed): ${f.optionCount} option${f.optionCount === 1 ? "" : "s"}`];
  if (f.challenge) L.push(`  WWW-Authenticate: ${f.challenge.scheme}${Object.keys(f.challenge.params).length ? ` ${Object.entries(f.challenge.params).map(([k, v]) => `${k}="${v}"`).join(", ")}` : ""}`);
  f.options.forEach((o, i) => L.push(`  ${i + 1}. ${opt(o)}`));
  if (f.optionCount > f.options.length) L.push(`  (${f.optionCount - f.options.length} more not shown)`);
  const res = f.resource ?? f.options.find((o) => o.resource)?.resource;
  if (res) L.push(`  resource: ${res}`);
  const desc = f.options.find((o) => o.description)?.description;
  if (desc) L.push(`  description: ${desc}`);
  L.push(`  source: the server's own answer to our scan; server listed in the official MCP Registry (${MCP_REGISTRY_URL})`);
  return L;
}

export function paymentChangeText(c: PaymentChange): string {
  const span = `between ${c.previousDate} and ${c.date}`;
  switch (c.kind) {
    case "payment_newly_required": return `${c.date}: payment newly required (answered without a payment request on ${c.previousDate})`;
    case "payment_no_longer_required": return `${c.date}: payment no longer required (payment-required response last seen ${c.previousDate})`;
    case "pay_to_changed": return `payTo changed ${span}: ${(c.from ?? []).join(", ") || "none"} -> ${(c.to ?? []).join(", ") || "none"}`;
    case "network_or_asset_changed": return `network or asset changed ${span}: ${(c.from ?? []).join("; ") || "none"} -> ${(c.to ?? []).join("; ") || "none"}`;
    case "amount_changed": return `amount changed ${span} (${c.network ?? "?"} ${c.asset ?? "?"}): ${c.amountFrom ?? `raw ${c.amountRawFrom}`} -> ${c.amountTo ?? `raw ${c.amountRawTo}`}${c.percent !== null && c.percent !== undefined ? ` (${c.percent > 0 ? "+" : ""}${c.percent}%)` : ""}`;
  }
}

// Snake_case output for check_mcp_server / GET /check (read defensively: published data).
const s = (v: unknown) => (typeof v === "string" ? v : null);
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function paymentFactsOut(f: PaymentFacts | null | undefined) {
  if (!f || typeof f !== "object" || !Array.isArray(f.options)) return null;
  return {
    protocol: f.protocol === "x402" ? "x402" as const : "other" as const,
    version: n(f.version),
    source: f.source === "header" || f.source === "jsonrpc_error" || f.source === "www_authenticate" || f.source === "catalog" ? f.source : "body" as const,
    error: s(f.error),
    challenge: f.challenge && typeof f.challenge.scheme === "string" && f.challenge.params && typeof f.challenge.params === "object"
      ? { scheme: f.challenge.scheme, params: Object.fromEntries(Object.entries(f.challenge.params).filter(([, v]) => typeof v === "string")) }
      : null,
    resource: s(f.resource),
    option_count: n(f.optionCount) ?? f.options.length,
    options: f.options.map((o) => ({
      scheme: s(o.scheme), network: s(o.network), asset: s(o.asset), asset_name: s(o.assetName), asset_symbol: s(o.assetSymbol),
      amount_raw: s(o.amountRaw), amount_field: o.amountField === "amount" || o.amountField === "maxAmountRequired" ? o.amountField : null,
      decimals: n(o.decimals), decimals_source: o.decimalsSource === "published" || o.decimalsSource === "known_asset" ? o.decimalsSource : null,
      amount: s(o.amount), pay_to: s(o.payTo), resource: s(o.resource), description: s(o.description), mime_type: s(o.mimeType),
      max_timeout_seconds: n(o.maxTimeoutSeconds),
    })),
  };
}

export function paymentChangeOut(c: PaymentChange) {
  return {
    date: String(c.date), previous_date: String(c.previousDate), kind: c.kind,
    from: Array.isArray(c.from) ? c.from.map(String) : null, to: Array.isArray(c.to) ? c.to.map(String) : null,
    scheme: s(c.scheme), network: s(c.network), asset: s(c.asset),
    amount_raw_from: s(c.amountRawFrom), amount_raw_to: s(c.amountRawTo), amount_from: s(c.amountFrom), amount_to: s(c.amountTo),
    percent: n(c.percent),
  };
}

export function paymentPeriodOut(p: PaymentPeriod) {
  return {
    from: String(p.from), to: String(p.to), required: p.required === true,
    pay_to: p.facts ? [...new Set(p.facts.options.map((o) => o.payTo).filter((x): x is string => !!x))] : [],
    options: p.facts ? p.facts.options.map((o) => ({ scheme: s(o.scheme), network: s(o.network), asset: s(o.asset), amount_raw: s(o.amountRaw), amount: s(o.amount), pay_to: s(o.payTo) })) : [],
  };
}
