import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { factsFrom, foldPayment, observe, parsePaymentRequired, paymentChanges, paymentsMarkdown, paymentsReport, percentChange, toUnits, withSection, PAYMENTS_SECTION, type PaymentObservation } from "../src/payments.ts";
import { probe } from "../src/probe.ts";
import { mergeDay, type DayRecord } from "../src/expand.ts";
import { buildServerIndex } from "../src/serverindex.ts";
import { cleanIndex, formatServer, METHOD_URL } from "../../src/servers.ts";
import { serverFactsOut, serverFactsSchema } from "../../src/structured.ts";
import type { PaymentFacts, PaymentPeriod } from "../../src/paymentfacts.ts";

const fx = (f: string) => readFileSync(join(import.meta.dirname, "fixtures", "payments", f), "utf8");
const V1 = fx("x402-v1-body.json");
const V2 = fx("x402-v2-payment-required.json");
const RPC = fx("x402-jsonrpc-error.json");
const b64 = (s: string) => Buffer.from(JSON.stringify(JSON.parse(s))).toString("base64");
const h = (o: Record<string, string>) => new Headers(o);

describe("parsePaymentRequired", () => {
  it("reads an x402 v1 JSON body with its accepts list, as published", () => {
    const f = parsePaymentRequired(h({}), V1)!;
    expect(f).toMatchObject({ protocol: "x402", version: 1, source: "body", error: "X-PAYMENT header is required", optionCount: 2 });
    expect(f.options[0]).toEqual({
      scheme: "exact", network: "base", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", assetName: "USD Coin",
      amountRaw: "10000", amountField: "maxAmountRequired", decimals: 6, decimalsSource: "known_asset", amount: "0.01", assetSymbol: "USDC",
      payTo: "0x209693Bc6afc0C5328bA36FaF03C514EF312287C", resource: "https://api.example.com/mcp", description: "Access to premium market data",
      mimeType: "application/json", maxTimeoutSeconds: 60,
    });
    expect(f.options[1]).toMatchObject({ network: "solana", amountRaw: "12500", amount: "0.0125", assetSymbol: "USDC", payTo: "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", maxTimeoutSeconds: 120 });
  });

  it("reads an x402 v2 PAYMENT-REQUIRED header (base64) before the body, with the top-level resource", () => {
    const f = parsePaymentRequired(h({ "payment-required": b64(V2) }), "{}")!;
    expect(f).toMatchObject({ protocol: "x402", version: 2, source: "header", resource: "https://api.example.com/mcp", optionCount: 2 });
    expect(f.options[0]).toMatchObject({
      scheme: "exact", network: "eip155:84532", amountRaw: "10000", amountField: "amount", decimals: 6, amount: "0.01", assetSymbol: "USDC", assetName: "USDC",
      payTo: "0x209693Bc6afc0C5328bA36FaF03C514EF312287C", resource: "https://api.example.com/mcp", description: "Access to premium market data", maxTimeoutSeconds: 60,
    });
    // Unknown contract: raw amount only, no decimals guessed.
    expect(f.options[1]).toMatchObject({ network: "eip155:999999", amountRaw: "5", decimals: null, decimalsSource: null, amount: null, assetSymbol: null });
    // base64url and a plain JSON header value are read too.
    expect(parsePaymentRequired(h({ "payment-required": b64(V2).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") }), "")?.version).toBe(2);
    expect(parsePaymentRequired(h({ "payment-required": V2.replace(/\r?\n/g, "") }), "")?.source).toBe("header");
  });

  it("falls back to the body when the header does not decode, and reads a v2 body with v1 field names", () => {
    const body = '{"x402Version":2,"error":"Payment Required","accepts":[{"scheme":"exact","network":"eip155:8453","maxAmountRequired":"50000","asset":"0x833589fcd6edb6e08f4c7c32d4f71b54bda02913","payTo":"0xabc","extra":{"decimals":6}}]}';
    const f = parsePaymentRequired(h({ "payment-required": "not base64 json" }), body)!;
    expect(f).toMatchObject({ version: 2, source: "body" });
    expect(f.options[0]).toMatchObject({ amountRaw: "50000", amountField: "maxAmountRequired", decimals: 6, decimalsSource: "published", amount: "0.05" });
  });

  it("reads the x402 MCP transport JSON-RPC error (data.x402, then data; codes -32042 and 402)", () => {
    const f = parsePaymentRequired(h({}), RPC)!;
    expect(f).toMatchObject({ protocol: "x402", version: 2, source: "jsonrpc_error", resource: "mcp://server/initialize" });
    expect(f.options[0]).toMatchObject({ network: "eip155:8453", amountRaw: "250000", amount: "0.25", payTo: "0x1111111111111111111111111111111111111111", maxTimeoutSeconds: 300 });
    const flat = JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: 402, message: "x", data: JSON.parse(V2) } });
    expect(parsePaymentRequired(h({}), flat)?.source).toBe("jsonrpc_error");
    expect(parsePaymentRequired(h({}), JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32600, data: JSON.parse(V2) } }))).toBeNull();
  });

  it("records an accepts list without x402Version as protocol other, a single accepts object as one option, and nothing for other 402s", () => {
    expect(parsePaymentRequired(h({}), '{"error":"payment required","accepts":[{"scheme":"exact","network":"base","maxAmountRequired":"1"}]}')).toMatchObject({ protocol: "other", version: null, optionCount: 1 });
    expect(parsePaymentRequired(h({}), '{"error":"Payment Required","accepts":{"scheme":"exact","network":"solana"}}')?.options[0]).toMatchObject({ network: "solana", amountRaw: null, amountField: null });
    expect(parsePaymentRequired(h({}), '{"error": {"code": "402", "message": "Payment required"}}')).toBeNull();
    expect(parsePaymentRequired(h({}), "<html>402</html>")).toBeNull();
  });

  it("keeps at most 10 options and clips long or control-character strings", () => {
    const many = { x402Version: 1, accepts: Array.from({ length: 15 }, (_, i) => ({ scheme: "exact", network: "base", maxAmountRequired: String(i), payTo: `0x${i}`, description: "a\u0000b".repeat(200) })) };
    const f = factsFrom(many, "body")!;
    expect(f.optionCount).toBe(15);
    expect(f.options).toHaveLength(10);
    expect(f.options[0].description!.length).toBeLessThanOrEqual(200);
    expect(f.options[0].description).not.toMatch(/\u0000/);
  });

  it("converts raw amounts to units only for integers", () => {
    expect(toUnits("10000", 6)).toBe("0.01");
    expect(toUnits("1000000", 6)).toBe("1");
    expect(toUnits("1234567", 6)).toBe("1.234567");
    expect(toUnits("7", 0)).toBe("7");
    expect(toUnits("0.5", 6)).toBeNull();
    expect(percentChange("10000", "12500")).toBe(25);
    expect(percentChange("30000", "10000")).toBe(-66.67);
    expect(percentChange("0", "5")).toBeNull();
  });
});

// A public IP literal: fetch is stubbed, so nothing leaves the machine.
const URL_ = "https://93.184.216.34/mcp";
afterEach(() => vi.unstubAllGlobals());

describe("probe keeps the parsed requirements (read-only: one initialize, nothing paid)", () => {
  const stub = (res: () => Response) => {
    const calls: { method?: string; body?: string }[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => { calls.push({ method: init.method, body: String(init.body ?? "") }); return res(); });
    return calls;
  };
  it("x402 v2 header", async () => {
    const calls = stub(() => new Response("{}", { status: 402, headers: { "payment-required": b64(V2), "content-type": "application/json" } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p).toMatchObject({ status: "payment_required", httpStatus: 402, payment: { scheme: "x402", requirements: { version: 2, source: "header" } } });
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body!).method).toBe("initialize");
    expect(calls[0].body).not.toMatch(/PAYMENT|signature/i);
  });
  it("x402 v1 body", async () => {
    stub(() => new Response(V1, { status: 402, headers: { "content-type": "application/json" } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p.payment?.requirements).toMatchObject({ version: 1, source: "body", optionCount: 2 });
  });
  it("x402 JSON-RPC error on HTTP 200", async () => {
    stub(() => new Response(RPC, { status: 200, headers: { "content-type": "application/json" } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p).toMatchObject({ status: "payment_required", httpStatus: 200, payment: { scheme: "x402", requirements: { source: "jsonrpc_error" } } });
    expect(p.reason).toMatch(/^initialize: JSON-RPC -32042 payment required/);
  });
  it("a 402 with a payment offer and a WWW-Authenticate challenge is payment_required, not auth_required", async () => {
    stub(() => new Response(V1, { status: 402, headers: { "www-authenticate": 'x402 realm="mcp-edge", network="eip155:8453"', "payment-required": b64(V2) } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p).toMatchObject({ status: "payment_required", payment: { scheme: "x402", requirements: { source: "header", version: 2, challenge: { scheme: "x402", params: { realm: "mcp-edge", network: "eip155:8453" } } } } });
    expect(p.auth).toBeUndefined();
  });
  it("records the HTTP Payment authentication scheme challenge when nothing else is published", async () => {
    stub(() => new Response('{"error":"payment_required","depositUrl":"https://pay.example/deposit"}', { status: 402, headers: { "www-authenticate": 'Payment realm="pay.example", depositUrl="https://pay.example/deposit"' } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p).toMatchObject({ status: "payment_required", payment: { scheme: "other", requirements: { protocol: "other", source: "www_authenticate", optionCount: 0, error: "payment_required", challenge: { scheme: "Payment", params: { realm: "pay.example", depositurl: "https://pay.example/deposit" } } } } });
  });
  it("a 402 with a Bearer challenge and no offer stays auth_required", async () => {
    stub(() => new Response('{"error":"out of credits"}', { status: 402, headers: { "www-authenticate": 'Bearer realm="x"' } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p.status).toBe("auth_required");
    expect(p.payment).toBeUndefined();
  });
  it("a hosting platform's 402 stays an error without requirements", async () => {
    stub(() => new Response('{"error": {"code": "402", "message": "Payment required"}}', { status: 402, headers: { "x-vercel-error": "DEPLOYMENT_DISABLED" } }));
    const p = await probe(URL_, "streamable-http", { retries: 0, fallback: false, modern: false });
    expect(p.status).toBe("error");
    expect(p.payment).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// History and changes
// ---------------------------------------------------------------------------

const v1 = parsePaymentRequired(h({}), V1)!;
const variant = (f: PaymentFacts, edit: (o: PaymentFacts["options"][number], i: number) => Partial<PaymentFacts["options"][number]>): PaymentFacts =>
  ({ ...f, options: f.options.map((o, i) => ({ ...o, ...edit(o, i) })) });
const req = (facts: PaymentFacts | null): PaymentObservation => ({ required: true, facts });
const free: PaymentObservation = { required: false };

describe("foldPayment / paymentChanges", () => {
  it("starts a history only when payment is seen, seeded with the previous answered day", () => {
    expect(foldPayment(undefined, "2027-01-01", free)).toBeUndefined();
    expect(foldPayment(undefined, "2027-01-01", null)).toBeUndefined();
    const p = foldPayment(undefined, "2027-01-02", req(v1), { date: "2027-01-01", obs: free })!;
    expect(p.map((x) => [x.from, x.to, x.required])).toEqual([["2027-01-01", "2027-01-01", false], ["2027-01-02", "2027-01-02", true]]);
    expect(paymentChanges(p)).toEqual([{ date: "2027-01-02", previousDate: "2027-01-01", kind: "payment_newly_required" }]);
  });

  it("extends a period while the terms stay the same; unreachable days say nothing", () => {
    let p = foldPayment(undefined, "2027-01-01", req(v1));
    p = foldPayment(p, "2027-01-02", null);
    p = foldPayment(p, "2027-01-03", req(variant(v1, () => ({ description: "new text" }))));
    expect(p).toHaveLength(1);
    expect(p![0]).toMatchObject({ from: "2027-01-01", to: "2027-01-03" });
    expect(p![0].facts!.options[0].description).toBe("new text");
    expect(paymentChanges(p)).toEqual([]);
  });

  it("reports payTo, network/asset and amount changes with dates and percent, and payment no longer required", () => {
    let p = foldPayment(undefined, "2027-01-01", req(v1));
    p = foldPayment(p, "2027-01-02", req(variant(v1, (o, i) => (i === 0 ? { payTo: "0xNEW" } : {}))));
    p = foldPayment(p, "2027-01-03", req(variant(v1, (o, i) => (i === 0 ? { payTo: "0xNEW", amountRaw: "12500", amount: "0.0125" } : {}))));
    p = foldPayment(p, "2027-01-04", req(variant(v1, (o, i) => (i === 0 ? { payTo: "0xNEW", amountRaw: "12500", amount: "0.0125", network: "base-sepolia" } : {}))));
    p = foldPayment(p, "2027-01-06", free);
    const c = paymentChanges(p);
    expect(c.map((x) => [x.kind, x.previousDate, x.date])).toEqual([
      ["pay_to_changed", "2027-01-01", "2027-01-02"],
      ["amount_changed", "2027-01-02", "2027-01-03"],
      ["network_or_asset_changed", "2027-01-03", "2027-01-04"],
      ["payment_no_longer_required", "2027-01-04", "2027-01-06"],
    ]);
    expect(c[0]).toMatchObject({ from: ["0x209693Bc6afc0C5328bA36FaF03C514EF312287C", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"], to: ["0xNEW", "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin"] });
    expect(c[1]).toMatchObject({ network: "base", amountRawFrom: "10000", amountRawTo: "12500", amountFrom: "0.01", amountTo: "0.0125", percent: 25 });
    expect(c[2].to).toContain("base-sepolia 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  });

  it("replaces a same-day period and merges it back when it matches the one before", () => {
    let p = foldPayment(undefined, "2027-01-01", req(v1));
    p = foldPayment(p, "2027-01-02", req(variant(v1, () => ({ payTo: "0xX" }))));
    p = foldPayment(p, "2027-01-02", req(v1));
    expect(p!.map((x) => [x.from, x.to])).toEqual([["2027-01-01", "2027-01-02"]]);
    expect(paymentChanges(p)).toEqual([]);
  });

  it("does not report a change against a period whose answer could not be parsed", () => {
    let p = foldPayment(undefined, "2027-01-01", req(null));
    p = foldPayment(p, "2027-01-02", req(v1));
    expect(p).toHaveLength(2);
    expect(paymentChanges(p)).toEqual([]);
    expect(observe("unreachable")).toBeNull();
    expect(observe("ok")).toEqual({ required: false });
  });
});

// ---------------------------------------------------------------------------
// Registry-wide state, cohort index, servers.json, check_mcp_server and the report
// ---------------------------------------------------------------------------

const day = (o: Partial<DayRecord>): DayRecord => ({ url: "https://pay.example/mcp", transport: "streamable-http", registryId: "com.example/pay", name: "Pay", status: "ok", ...o });
const payDay = (facts: PaymentFacts): Partial<DayRecord> => ({ status: "payment_required", httpStatus: 402, reason: "initialize: HTTP 402 (x402)", payment: { scheme: "x402", requirements: facts } });

describe("daily history end to end", () => {
  let s = mergeDay(null, [day({ status: "ok", sha: "A", toolCount: 1, httpStatus: 200 })], "2027-01-01");
  s = mergeDay(s, [day(payDay(v1))], "2027-01-02");
  s = mergeDay(s, [day(payDay(variant(v1, (o, i) => (i === 0 ? { payTo: "0xNEW", amountRaw: "20000", amount: "0.02" } : {}))))], "2027-01-03");
  s = mergeDay(s, [day({ status: "unreachable", reason: "timeout" })], "2027-01-04");
  const idx = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: () => [{ name: "t", inputSchema: { type: "object" } }], expanded: s, generated: "g" });

  it("keeps the registry list's periods in the state and the latest facts and changes in servers.json", () => {
    const st = s.servers["https://pay.example/mcp"];
    expect(st.paymentHistory!.map((p: PaymentPeriod) => [p.from, p.to, p.required])).toEqual([["2027-01-01", "2027-01-01", false], ["2027-01-02", "2027-01-02", true], ["2027-01-03", "2027-01-03", true]]);
    const f = idx.servers[0];
    expect(f.lastStatus).toBe("unreachable");
    expect(f.payment).toBeUndefined();
    expect(f.paymentChanges!.map((c) => c.kind)).toEqual(["payment_newly_required", "pay_to_changed", "amount_changed"]);
    expect(f.paymentChanges![2]).toMatchObject({ percent: 100, previousDate: "2027-01-02", date: "2027-01-03" });
    expect(cleanIndex(JSON.parse(JSON.stringify(idx)))?.servers.length).toBe(1);
  });

  it("builds the cohort history from the stored daily runs", () => {
    const base = { url: "https://c.example/mcp", name: "C", registryId: "com.example/c", transport: "streamable-http" };
    const i2 = buildServerIndex({
      baselineDate: "2026-12-19",
      baseline: [{ ...base, version: "1", alsoListedAs: [], status: "ok", ms: 1, flags: [] } as never],
      runs: [
        { run: "2027-01-01", servers: { "https://c.example/mcp": { ...base, status: "auth_required", httpStatus: 401 } } },
        { run: "2027-01-02", servers: { "https://c.example/mcp": { ...base, status: "payment_required", httpStatus: 402, payment: { scheme: "x402", requirements: v1 } } } },
      ],
      tools: () => [],
      generated: "g",
    });
    const c = i2.servers[0];
    expect(c.payment).toMatchObject({ version: 1 });
    expect(c.paymentChanges).toEqual([{ date: "2027-01-02", previousDate: "2027-01-01", kind: "payment_newly_required" }]);

    const t = formatServer(c, METHOD_URL);
    expect(t).toContain("Payment requirements published on 2027-01-02 (x402 v1, from the 402 response body; read only, nothing was paid or signed): 2 options");
    expect(t).toContain("1. exact, network base, asset 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 (USD Coin), 0.01 USDC (raw 10000, 6 decimals), payTo 0x209693Bc6afc0C5328bA36FaF03C514EF312287C, max timeout 60 s");
    expect(t).toContain("official MCP Registry (https://registry.modelcontextprotocol.io)");
    expect(t).toContain("Payment changes seen (day to day): 2027-01-02: payment newly required (answered without a payment request on 2027-01-01)");
    expect(t).not.toMatch(/\b(scam|safe|unsafe|risky|dangerous|score)\b/i);

    const out = serverFactsOut(c);
    expect(serverFactsSchema.safeParse(out).success).toBe(true);
    expect(out.payment).toMatchObject({ protocol: "x402", version: 1, source: "body", option_count: 2 });
    expect(out.payment!.options[0]).toMatchObject({ pay_to: "0x209693Bc6afc0C5328bA36FaF03C514EF312287C", amount_raw: "10000", amount: "0.01", decimals: 6, max_timeout_seconds: 60 });
    expect(out.payment_changes[0]).toMatchObject({ kind: "payment_newly_required", date: "2027-01-02", previous_date: "2027-01-01" });
    expect(out.payment_history.map((p) => p.required)).toEqual([false, true]);
  });

  it("writes the daily payments report and its drift-summary section", () => {
    const today = mergeDay(s, [day(payDay(variant(v1, (o, i) => (i === 0 ? { payTo: "0xNEWER", amountRaw: "20000", amount: "0.02" } : {}))))], "2027-01-05");
    const i3 = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: () => [], expanded: today, generated: "g" });
    const r = paymentsReport(i3.servers, i3.latestScan, "g");
    expect(r).toMatchObject({ latestScan: "2027-01-05", paymentRequiredToday: 1, http402Today: 1, parsedToday: 1, byProtocol: { "x402 v1": 1 }, bySource: { body: 1 } });
    expect(r.changesToday).toHaveLength(1);
    expect(r.changesToday[0]).toMatchObject({ kind: "pay_to_changed", previousDate: "2027-01-03", date: "2027-01-05", from: expect.arrayContaining(["0xNEW"]), url: "https://pay.example/mcp" });
    expect(r.sources[0].url).toBe("https://registry.modelcontextprotocol.io");
    const md = paymentsMarkdown(r);
    expect(md).toContain("Payment required on 2027-01-05: 1 servers (HTTP 402: 1; x402 JSON-RPC error: 0)");
    expect(md).toContain("| Pay | https://pay.example/mcp | pay_to_changed | 2027-01-03 |");
    expect(md).not.toMatch(/\b(scam|safe|unsafe|risky|dangerous|score)\b/i);
    const doc = withSection(withSection("# Report\n\n## Other\n\nx\n", PAYMENTS_SECTION, md), PAYMENTS_SECTION, md);
    expect(doc.split(PAYMENTS_SECTION)).toHaveLength(2);
    expect(doc).toContain("## Other");
  });
});
