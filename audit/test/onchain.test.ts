import { describe, expect, it } from "vitest";
import { basePayTo, CHUNK, isContractCode, payToOnchain, runOnchain, RpcError, USDC_START, WEEK_BLOCKS, type Rpc } from "../src/onchain.ts";
import { knownFrom, mergeScan402, planProbes, publish, basePayTos, type BazaarState } from "../src/bazaar.ts";
import type { ExpandState } from "../src/expand.ts";

const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40);
const topic = (a: string) => "0x" + a.slice(2).padStart(64, "0");

/** Fake Base RPC: transfers to A at the given blocks; refuses ranges over CHUNK blocks like the public endpoint. */
function fakeRpc(head: number, transfers: [string, number][], codes: Record<string, string> = {}) {
  const ranges: [number, number][] = [];
  const rpc = (async (method: string, params: any[]) => {
    if (method === "eth_blockNumber") return "0x" + (head + 30).toString(16);
    if (method === "eth_getBlockByNumber") return { timestamp: "0x" + (1_800_000_000).toString(16) };
    if (method === "batch") return params.map(([, [a]]: any) => codes[a] ?? "0x");
    if (method === "eth_getLogs") {
      const { fromBlock, toBlock, topics } = params[0];
      const lo = parseInt(fromBlock, 16), hi = parseInt(toBlock, 16);
      if (hi - lo + 1 > CHUNK) throw new RpcError("exceed maximum block range: 50000");
      ranges.push([lo, hi]);
      return transfers.filter(([a, b]) => b >= lo && b <= hi && topics[2].includes(topic(a))).map(([a, b]) => ({ topics: ["t", "f", topic(a)], blockNumber: "0x" + b.toString(16) }));
    }
    throw new Error(method);
  }) as Rpc;
  return { rpc, ranges };
}

describe("on-chain payTo facts", () => {
  it("only Base EVM payTo addresses are read", () => {
    expect(basePayTo("eip155:8453", A.toUpperCase().replace("0X", "0x"))).toBe(A);
    expect(basePayTo("base", A)).toBe(A);
    expect(basePayTo("eip155:1", A)).toBeNull();
    expect(basePayTo("solana:5eykt", "So1ana")).toBeNull();
    expect(isContractCode("0x")).toBe(false);
    expect(isContractCode("0xef0100" + "1".repeat(40))).toBe(false);
    expect(isContractCode("0x6080604052")).toBe(true);
  });

  it("first run reads the last 7 days first, counts inbound transfers, dates them from 2 s blocks; next run reads forward only", async () => {
    const head = 10_000_000;
    const tr: [string, number][] = [[A, head - 10], [A, head - 100], [A, head - WEEK_BLOCKS - 5], [B, head - 50]];
    let t = 0;
    const f = fakeRpc(head, tr, { [A]: "0x6080" });
    // Budget: about 19 backfill ranges (7 days is ~7.6 chunks), then stop.
    const { state, run } = await runOnchain(null, [A], "2027-01-02", { rpc: f.rpc, budgetMs: 20, now: () => t++ });
    expect(run.error).toBeUndefined();
    expect(f.ranges.every(([lo, hi]) => hi - lo + 1 <= CHUNK)).toBe(true);
    const o = payToOnchain(state, A)!;
    expect(o).toMatchObject({ network: "eip155:8453", inbound7d: 2, isContract: true, historyComplete: false, checked: "2027-01-02" });
    expect(o.lastInbound).toBe(new Date((1_800_000_000 - 20) * 1000).toISOString().slice(0, 10));
    expect(o.firstSeen).toBe(new Date((1_800_000_000 - 2 * (WEEK_BLOCKS + 5)) * 1000).toISOString().slice(0, 10));
    expect(payToOnchain(state, B)).toBeNull();

    // Next day: B is new; A gets the new blocks only (forward), B its own backfill.
    const head2 = head + 43_200;
    const f2 = fakeRpc(head2, [...tr, [A, head2 - 1], [B, head2 - 3]]);
    const next = await runOnchain(state, [A, B], "2027-01-03", { rpc: f2.rpc, budgetMs: 1, now: () => 0 });
    expect(f2.ranges[0]).toEqual([head + 1, head + CHUNK]);
    expect(next.state.addrs[A].recent.length).toBe(3);
    expect(next.state.addrs[B].from).toBeLessThan(head2);
  });

  it("a backfill reaches the USDC deployment and marks history complete; a failed forward read keeps yesterday", async () => {
    const head = USDC_START + 3 * CHUNK + 7;
    const f = fakeRpc(head, [[A, USDC_START + 5]]);
    const { state } = await runOnchain(null, [A], "2027-01-02", { rpc: f.rpc, budgetMs: 100, now: () => 0 });
    expect(payToOnchain(state, A)).toMatchObject({ historyComplete: true, inbound7d: 1 });
    const broken = (async () => { throw new Error("down"); }) as Rpc;
    const r = await runOnchain(state, [A], "2027-01-03", { rpc: broken, budgetMs: 100, now: () => 0 });
    expect(r.state).toBe(state);
    expect(r.run.error).toMatch(/forward read: down/);
  });
});

describe("known 402 union", () => {
  const terms = (payTo: string) => ({ protocol: "x402", version: 2, source: "header", error: null, resource: null, optionCount: 1, options: [{ scheme: "exact", network: "eip155:8453", asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", assetName: null, amountRaw: "1", amountField: "amount", decimals: 6, decimalsSource: "known_asset", amount: "0.000001", assetSymbol: "USDC", payTo, resource: null, description: null, mimeType: null, maxTimeoutSeconds: 60 }] }) as any;
  it("adds MCP scan 402 URLs and earlier-offer resources to the plan and publishes on-chain facts", async () => {
    const state: BazaarState = { version: 1, run: "2027-01-02", catalog: { read: 1, reportedTotal: 1, complete: true, hosts: 1 }, resources: {
      "https://old.test/x": { url: "https://old.test/x", key: "https://old.test/x", host: "old.test", type: "http", method: "GET", description: null, listed: false, firstListed: "2027-01-01", lastListed: "2027-01-01", catalogUpdated: null, listing: null, lastProbed: "2027-01-01", probeStatus: "payment_required", httpStatus: 402, probeDetail: null, probeRequest: "GET", payment: terms(A), paymentDate: "2027-01-01", paymentHistory: [{ from: "2027-01-01", to: "2027-01-01", required: true, facts: null }] },
      "https://gone.test/y": { url: "https://gone.test/y", key: "https://gone.test/y", host: "gone.test", type: "http", method: "GET", description: null, listed: false, firstListed: "2027-01-01", lastListed: "2027-01-01", catalogUpdated: null, listing: null, lastProbed: null, probeStatus: null, httpStatus: null, probeDetail: null, probeRequest: null, payment: null, paymentDate: null, paymentHistory: [] },
    } };
    const scan = { version: 1, run: "2027-01-02", servers: {
      "https://mcp.paid.test/mcp": { url: "https://mcp.paid.test/mcp", status: "payment_required", payment: { scheme: "x402" }, lastScanned: "2027-01-02" },
      "https://free.test/mcp": { url: "https://free.test/mcp", status: "ok", lastScanned: "2027-01-02" },
    } } as unknown as ExpandState;
    mergeScan402(state, scan);
    const mcp = state.resources["https://mcp.paid.test/mcp"];
    expect(mcp).toMatchObject({ type: "mcp", listed: false, scan402: "2027-01-02", firstListed: "" });
    expect(knownFrom(mcp)).toEqual(["mcp_scan"]);
    expect(planProbes(state, 10).map((r) => r.host).sort()).toEqual(["mcp.paid.test", "old.test"]);
    expect(basePayTos(state)).toEqual([A]);
    const { state: chain } = await runOnchain(null, [A], "2027-01-02", { rpc: fakeRpc(10_000_000, [[A, 9_999_990]]).rpc, budgetMs: 20, now: (() => { let t = 0; return () => t++; })() });
    const { manifest, parts } = publish(state, "2027-01-02T06:00:00Z", 1, chain);
    expect(manifest.union).toEqual({ catalog: 0, mcpScan: 1, mcpScanOnly: 1, paymentHistoryOnly: 1, total: 2 });
    expect(manifest.onchain).toMatchObject({ addresses: 1, with7d: 1, inbound7dAny: 1 });
    expect(parts[0].resources["https://old.test/x"][0].payToOnchain![0]).toMatchObject({ payTo: A, inbound7d: 1 });
  });
});
