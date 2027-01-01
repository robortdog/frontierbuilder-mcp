import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { applyProbe, bazaarMarkdown, catalogItem, classifyGet, mergeCatalog, planProbes, probeResource, publish, readCatalog, sharedPayTo, type BazaarState, type ProbeOutcome } from "../src/bazaar.ts";
import { parsePaymentRequired } from "../src/payments.ts";
import { formatBazaarResource, resourceKey } from "../../src/bazaar.ts";

const PAGE = readFileSync(join(import.meta.dirname, "fixtures", "bazaar", "page.json"), "utf8");
const V2 = readFileSync(join(import.meta.dirname, "fixtures", "payments", "x402-v2-payment-required.json"), "utf8");
const b64 = (s: string) => Buffer.from(JSON.stringify(JSON.parse(s))).toString("base64");
const items = (JSON.parse(PAGE).items as unknown[]).map((x) => catalogItem(x)!);

afterEach(() => vi.unstubAllGlobals());

describe("catalog", () => {
  it("keeps the resource, its listed method and the listed terms (parsed like a 402, source catalog)", () => {
    expect(items[0]).toMatchObject({ url: "https://console.example-a.test/api/verdict", host: "console.example-a.test", type: "http", method: "POST", catalogUpdated: "2027-01-01T06:31:59.429Z" });
    expect(items[0].listing).toMatchObject({ protocol: "x402", version: 2, source: "catalog", optionCount: 2 });
    expect(items[0].listing!.options[0]).toMatchObject({ network: "eip155:8453", amountRaw: "20000", amount: "0.02", assetSymbol: "USDC", payTo: "0x7284D41b5b852F2bd4c99bDf95043D84452d299C", resource: "https://console.example-a.test/api/verdict" });
    expect(items[2]).toMatchObject({ type: "mcp", method: null });
    expect(items[2].listing!.options[0]).toMatchObject({ network: "base", amountRaw: "5000", amountField: "maxAmountRequired", amount: "0.005" });
    expect(resourceKey("https://Weather.example-b.test/v1/weather/?city=x#f")).toBe("https://weather.example-b.test/v1/weather");
    expect(catalogItem({ resource: "ftp://x" })).toBeNull();
  });

  it("pages through the catalog politely and retries a 429", async () => {
    const calls: string[] = [];
    let n = 0;
    const fetcher = (async (u: string) => {
      calls.push(u);
      if (n++ === 0) return new Response("slow", { status: 429, headers: { "retry-after": "0.01" } });
      const off = Number(new URL(u).searchParams.get("offset"));
      const all = JSON.parse(PAGE).items;
      return new Response(JSON.stringify({ items: all.slice(off, off + 2), pagination: { limit: 2, offset: off, total: 3 } }));
    }) as typeof fetch;
    const r = await readCatalog({ pageSize: 2, pauseMs: 1, fetcher });
    expect(r).toMatchObject({ reportedTotal: 3, complete: true, pages: 2 });
    expect(r.items.map((i) => i.host)).toEqual(["console.example-a.test", "weather.example-b.test", "mcp.example-c.test"]);
    expect(calls.map((u) => new URL(u).search)).toEqual(["?limit=2&offset=0", "?limit=2&offset=0", "?limit=2&offset=2"]);
  });
});

describe("one read-only request", () => {
  it("classifies a GET answer: 402 offer, 2xx on a GET resource, and 404/405 on a POST resource", () => {
    const pay = classifyGet(402, new Headers({ "payment-required": b64(V2) }), "{}", "GET");
    expect(pay).toMatchObject({ status: "payment_required", httpStatus: 402, facts: { version: 2, source: "header" } });
    expect(classifyGet(200, new Headers(), "", "GET")).toMatchObject({ status: "no_payment", obs: { required: false } });
    expect(classifyGet(200, new Headers(), "", "POST")).toMatchObject({ status: "other", obs: null });
    expect(classifyGet(405, new Headers(), "", "POST")).toMatchObject({ status: "other", detail: "our GET got 405 (listed method POST)", obs: null });
    expect(classifyGet(429, new Headers(), "", "GET")).toMatchObject({ status: "other", rateLimited: true });
    expect(classifyGet(402, new Headers({ "x-vercel-error": "DEPLOYMENT_DISABLED" }), "{}", "GET")).toMatchObject({ status: "other", detail: "HTTP 402 without a payment offer" });
  });

  it("sends one GET with no body and no payment header", async () => {
    const calls: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => { calls.push(init); return new Response("{}", { status: 402, headers: { "payment-required": b64(V2) } }); });
    const o = await probeResource({ url: "https://93.184.216.34/paid", type: "http", method: "POST" }, "2027-01-02");
    expect(o).toMatchObject({ status: "payment_required", request: "GET", facts: { optionCount: 2 } });
    expect(calls).toHaveLength(1);
    expect(calls[0].method).toBe("GET");
    expect(calls[0].body).toBeUndefined();
    expect(Object.keys(calls[0].headers as object).map((h) => h.toLowerCase())).not.toContain("payment-signature");
  });
});

const v2 = parsePaymentRequired(new Headers({ "payment-required": b64(V2) }), "")!;
const out = (date: string, facts = v2, status: ProbeOutcome["status"] = "payment_required"): ProbeOutcome =>
  status === "payment_required" ? { date, status, httpStatus: 402, detail: null, request: "GET", facts, obs: { required: true, facts } } : { date, status, httpStatus: 200, detail: null, request: "GET", facts: null, obs: status === "no_payment" ? { required: false } : null };

describe("state, history and publishing", () => {
  const cat = { items, reportedTotal: 3, complete: true, pages: 1 };
  it("plans never-checked first, then least recently checked, with a cap per host", () => {
    let s = mergeCatalog(null, cat, "2027-01-01");
    s.resources[items[0].url] = applyProbe(s.resources[items[0].url], out("2027-01-01"));
    const plan = planProbes(s, 100).map((r) => r.host);
    expect(plan).toEqual(["mcp.example-c.test", "weather.example-b.test", "console.example-a.test"]);
    expect(planProbes(s, 0)).toHaveLength(3);
    const many = { ...s, resources: Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`https://h.test/${i}`, { ...s.resources[items[1].url], url: `https://h.test/${i}`, host: "h.test" }])) } as BazaarState;
    expect(planProbes(many, 2)).toHaveLength(2);
  });

  it("keeps daily history with dated payTo / amount changes and newly / no longer required", () => {
    const moved = { ...v2, options: v2.options.map((o, i) => (i === 0 ? { ...o, payTo: "0xNEW", amountRaw: "15000", amount: "0.015" } : o)) };
    let s: BazaarState = mergeCatalog(null, cat, "2027-01-01");
    const u = items[1].url;
    s.resources[u] = applyProbe(s.resources[u], out("2027-01-01", v2, "no_payment"));
    s.resources[u] = applyProbe(s.resources[u], out("2027-01-02"));
    s.resources[u] = applyProbe(s.resources[u], out("2027-01-03", moved));
    s.resources[u] = applyProbe(s.resources[u], out("2027-01-04", v2, "other"));
    s.resources[u] = applyProbe(s.resources[u], out("2027-01-05", v2, "no_payment"));
    s = { ...s, run: "2027-01-05" };
    const { manifest, parts } = publish(s, "g", 8);
    const r = parts.flatMap((p) => Object.values(p.resources).flat()).find((x) => x.url === u)!;
    expect(r.paymentChanges.map((c) => [c.kind, c.previousDate, c.date])).toEqual([
      ["payment_newly_required", "2027-01-01", "2027-01-02"],
      ["pay_to_changed", "2027-01-02", "2027-01-03"],
      ["amount_changed", "2027-01-02", "2027-01-03"],
      ["payment_no_longer_required", "2027-01-03", "2027-01-05"],
    ]);
    expect(r.paymentChanges[2]).toMatchObject({ amountRawFrom: "10000", amountRawTo: "15000", percent: 50 });
    // Latest payment facts stay the last published ones; the 2027-01-04 "other" answer said nothing.
    expect(r).toMatchObject({ probeStatus: "no_payment", paymentDate: "2027-01-03" });
    expect(manifest.changesToday.map((c) => c.kind)).toEqual(["payment_no_longer_required"]);
    expect(manifest.parts).toEqual({ count: 8, path: "bazaar/part-{n}.json.gz" });
  });

  it("states when the same payTo appears on other resources and hosts (EVM addresses case-insensitive)", () => {
    const s = mergeCatalog(null, cat, "2027-01-01");
    const sh = sharedPayTo(s);
    const k = "0x7284d41b5b852f2bd4c99bdf95043d84452d299c";
    expect(sh.get(k)).toMatchObject({ resources: 2, hosts: 2, sampleHosts: ["console.example-a.test", "weather.example-b.test"] });
    const { manifest, parts } = publish(s, "g", 4);
    expect(manifest).toMatchObject({ source: "Coinbase x402 Bazaar", tracked: 3, neverProbed: 3, sharedPayToCount: 1, catalog: { read: 3, reportedTotal: 3, complete: true, hosts: 3 } });
    const r = parts.flatMap((p) => Object.values(p.resources).flat()).find((x) => x.host === "weather.example-b.test")!;
    expect(r.payToShared).toEqual([{ payTo: "0x7284D41b5b852F2bd4c99bDf95043D84452d299C", resources: 2, hosts: 2, sampleHosts: ["console.example-a.test", "weather.example-b.test"] }]);
    const t = formatBazaarResource(r);
    expect(t).toContain("Source: Coinbase x402 Bazaar catalog (https://docs.cdp.coinbase.com/x402/bazaar)");
    expect(t).toContain("also appears on 1 other listed resource across 2 hosts");
    expect(t).toContain("Our read-only check: not yet");
    expect(t).not.toMatch(/\b(scam|safe|unsafe|risky|dangerous|score|fraud)\b/i);
    const md = bazaarMarkdown(manifest);
    expect(md).toContain("separate from the official MCP Registry counts");
    expect(md).toContain("Catalog on 2027-01-01: 3 resources read (catalog total 3), 3 hosts.");
    expect(md).not.toMatch(/\b(scam|safe|unsafe|risky|dangerous|score)\b/i);
  });

  it("marks resources that left the catalog only after a complete read", () => {
    const s = mergeCatalog(null, cat, "2027-01-01");
    const partial = mergeCatalog(s, { items: items.slice(0, 1), reportedTotal: 3, complete: false, pages: 1 }, "2027-01-02");
    expect(Object.values(partial.resources).every((r) => r.listed)).toBe(true);
    const full = mergeCatalog(s, { items: items.slice(0, 1), reportedTotal: 1, complete: true, pages: 1 }, "2027-01-02");
    expect(full.resources[items[1].url]).toMatchObject({ listed: false, lastListed: "2027-01-01" });
    expect(full.resources[items[0].url]).toMatchObject({ listed: true, lastListed: "2027-01-02", firstListed: "2027-01-01" });
  });
});
