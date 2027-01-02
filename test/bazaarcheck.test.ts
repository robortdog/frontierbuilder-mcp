import { gzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { bazaarPartOf, bazaarPartPath, type BazaarManifest, type BazaarResource } from "../src/bazaar";
import { checkPaymentEndpoint, checkPaymentEndpointOutput, cleanResourceQuery } from "../src/bazaarcheck";
import { handleCheck } from "../src/http";

const SERVERS = "https://data.example.test/latest/servers.json";
const URL_ = "https://weather.example-b.test/v1/weather";
const res: BazaarResource = {
  url: URL_, key: URL_, host: "weather.example-b.test", type: "http", method: "GET", description: "Weather by city.",
  listed: true, firstListed: "2027-01-01", lastListed: "2027-01-02", catalogUpdated: "2026-12-30T10:00:00.000Z",
  listing: { protocol: "x402", version: 2, source: "catalog", error: null, resource: URL_, optionCount: 1, options: [{ scheme: "exact", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", assetName: null, amountRaw: "10000", amountField: "amount", decimals: 6, decimalsSource: "known_asset", amount: "0.01", assetSymbol: "USDC", payTo: "0xAAA", resource: null, description: null, mimeType: null, maxTimeoutSeconds: 60 }] },
  lastProbed: "2027-01-02", probeStatus: "payment_required", httpStatus: 402, probeDetail: null, probeRequest: "GET",
  payment: { protocol: "x402", version: 2, source: "header", error: null, resource: URL_, optionCount: 1, options: [{ scheme: "exact", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", assetName: "USD Coin", amountRaw: "15000", amountField: "amount", decimals: 6, decimalsSource: "known_asset", amount: "0.015", assetSymbol: "USDC", payTo: "0xBBB", resource: URL_, description: null, mimeType: null, maxTimeoutSeconds: 60 }] },
  paymentDate: "2027-01-02",
  paymentHistory: [{ from: "2027-01-01", to: "2027-01-01", required: true, facts: null }, { from: "2027-01-02", to: "2027-01-02", required: true, facts: null }],
  paymentChanges: [{ date: "2027-01-02", previousDate: "2027-01-01", kind: "pay_to_changed", from: ["0xAAA"], to: ["0xBBB"] }, { date: "2027-01-02", previousDate: "2027-01-01", kind: "amount_changed", network: "eip155:8453", asset: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", scheme: "exact", amountRawFrom: "10000", amountRawTo: "15000", amountFrom: "0.01", amountTo: "0.015", percent: 50 }],
  payToShared: [{ payTo: "0xBBB", resources: 12, hosts: 7, sampleHosts: ["a.test", "b.test"] }],
  knownFrom: ["catalog", "mcp_scan"],
  scan402: "2027-01-02",
  payToOnchain: [{ payTo: "0xBBB", network: "eip155:8453", firstSeen: "2026-11-03", lastInbound: "2027-01-01", inbound7d: 12, isContract: false, historyFrom: "2026-10-01", historyComplete: false, source: "Base public JSON-RPC", checked: "2027-01-02" }],
};
const manifest: Partial<BazaarManifest> = { source: "Coinbase x402 Bazaar", latestRun: "2027-01-02", catalog: { read: 59800, reportedTotal: 59802, complete: true, hosts: 3735 }, parts: { count: 16, path: "bazaar/part-{n}.json.gz" } };

function fetcher(): typeof fetch {
  const part = bazaarPartPath(manifest.parts!.path, bazaarPartOf(URL_, 16));
  return (async (u: string) => {
    if (u.endsWith("/latest/bazaar.json")) return new Response(JSON.stringify(manifest));
    if (u.endsWith(`/latest/${part}`)) return new Response(gzipSync(JSON.stringify({ part: 0, latestRun: "2027-01-02", resources: { [URL_]: [res] } })));
    return new Response("nope", { status: 404 });
  }) as typeof fetch;
}

describe("check_payment_endpoint", () => {
  it("returns the published terms, the catalog terms, dated changes and the shared payTo fact", async () => {
    const r = await checkPaymentEndpoint(URL_ + "/", { serversUrl: SERVERS, fetcher: fetcher(), now: () => 1 });
    expect(r.found).toBe(true);
    expect(checkPaymentEndpointOutput.safeParse(r.structuredContent).success).toBe(true);
    const o = r.structuredContent.resources[0];
    expect(o).toMatchObject({ check_status: "payment_required", check_request: "GET", http_status: 402, payment: { source: "header", options: [{ pay_to: "0xBBB", amount: "0.015" }] }, listing: { source: "catalog", options: [{ pay_to: "0xAAA" }] } });
    expect(o.payment_changes.map((c) => c.kind)).toEqual(["pay_to_changed", "amount_changed"]);
    expect(o.pay_to_shared[0]).toEqual({ pay_to: "0xBBB", resources: 12, hosts: 7, sample_hosts: ["a.test", "b.test"] });
    expect(r.structuredContent.catalog).toMatchObject({ source: "Coinbase x402 Bazaar", resources_read: 59800 });
    expect(o.known_from).toEqual(["catalog", "mcp_scan"]);
    expect(o.payto_onchain[0]).toEqual({ pay_to: "0xBBB", network: "eip155:8453", first_seen: "2026-11-03", last_inbound: "2027-01-01", inbound_7d: 12, is_contract: false, history_from: "2026-10-01", history_complete: false, source: "Base public JSON-RPC", checked: "2027-01-02" });
    expect(r.text).toContain("On-chain (eip155:8453) payTo 0xBBB: received 12 USDC transfers in the 7 days to 2027-01-02; last inbound USDC transfer 2027-01-01; first inbound USDC transfer 2026-11-03 (blocks read since 2026-10-01; older history not read yet); address holds no contract code.");
    expect(r.text).toContain("payTo changed between 2027-01-01 and 2027-01-02: 0xAAA -> 0xBBB");
    expect(r.text).toContain("amount changed between 2027-01-01 and 2027-01-02 (eip155:8453 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913): 0.01 -> 0.015 (+50%)");
    expect(r.text).toContain("payTo 0xBBB also appears on 11 other listed resources across 7 hosts");
    expect(r.text).toContain("separate from the official MCP Registry");
    expect(r.text).not.toMatch(/\b(scam|safe|unsafe|risky|dangerous|score|fraud)\b/i);
  });

  it("says plainly when a URL is not in the catalog", async () => {
    const r = await checkPaymentEndpoint("https://other.test/x", { serversUrl: SERVERS, fetcher: fetcher(), now: () => 2 });
    expect(r.found).toBe(false);
    expect(r.text).toContain("is not in the Coinbase x402 Bazaar catalog as of 2027-01-02");
    expect(r.text).toContain("not a signal either way");
  });

  it("drops credentials, query and fragment from the input", () => {
    expect(cleanResourceQuery("https://u:p@Weather.example-b.test/v1/weather?key=secret#x")).toEqual({ value: "https://weather.example-b.test/v1/weather", key: URL_, removed: ["credentials", "query", "fragment"] });
    expect(cleanResourceQuery("not a url").key).toBeNull();
  });

  it("GET /check?resource= answers with the same facts; a bad value is a 400", async () => {
    const orig = globalThis.fetch;
    globalThis.fetch = fetcher();
    try {
      const r = await handleCheck(new Request(`https://mcp.example.test/check?resource=${encodeURIComponent(URL_ + "?k=1")}`), { serversUrl: SERVERS, now: () => 3 });
      expect(r.status).toBe(200);
      const j = await r.json() as { found: boolean; mcp_tool: string; removed_from_input: string[] };
      expect(j).toMatchObject({ found: true, mcp_tool: "check_payment_endpoint", removed_from_input: ["query"] });
      const bad = await handleCheck(new Request("https://mcp.example.test/check?resource=nope"), { serversUrl: SERVERS });
      expect(bad.status).toBe(400);
    } finally { globalThis.fetch = orig; }
  });
});
