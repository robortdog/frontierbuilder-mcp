import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupServer } from "../src/data";
import { partOf, type ServerFacts, type ServersIndex } from "../src/servers";

const f = (slug: string, name: string, url: string, o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug, name, registryId: `com.example/${slug}`, url, transport: "streamable-http", tracking: "daily", lastScanned: "2026-12-29",
  lastStatus: "ok", lastOk: "2026-12-29", auth: "none", authEvidence: "", toolCount: 1, writeTools: [], destructiveTools: [],
  suspiciousRules: [], recent: null, ...o,
});

const COUNT = 8;
const BASE = "http://parts.test/latest/servers.json";
const index: ServersIndex = {
  generated: "g", latestRun: "r", latestScan: "2026-12-29", baselineScan: "2026-12-19", methodUrl: "m",
  servers: [f("cohort-thing", "Cohort Thing", "https://cohort.example/mcp")],
  parts: { count: COUNT, path: "servers/part-{n}.json", total: 2 }, lookup: "servers/lookup.json",
};
const reg = [f("io-acme-weather", "Acme Weather", "https://mcp.acme.example/weather", { scanList: "registry" }), f("io-zeta-notes", "Zeta Notes", "https://zeta.example/mcp", { scanList: "registry" })];

function stub(fail = false) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const u = String(input);
    calls.push(u);
    if (fail) return new Response("nope", { status: 500 });
    if (u.endsWith("/latest/servers/lookup.json")) return new Response(JSON.stringify({ rows: reg.map((s) => [s.name, s.registryId, new URL(s.url).hostname]) }));
    const lm = /lookup-(\d{2})\.json$/.exec(u);
    if (lm) return new Response(JSON.stringify({ rows: reg.filter((s) => partOf(s.url, COUNT) % 4 === Number(lm[1])).map((s) => [s.name, s.registryId, new URL(s.url).hostname]) }));
    const m = /part-(\d{3})\.json$/.exec(u);
    if (m) return new Response(JSON.stringify({ part: Number(m[1]), servers: reg.filter((s) => partOf(s.url, COUNT) === Number(m[1])) }));
    return new Response("missing", { status: 404 });
  });
  return calls;
}

afterEach(() => vi.unstubAllGlobals());

describe("lookupServer over the split layout", () => {
  it("answers an exact cohort match without fetching anything", async () => {
    const calls = stub();
    expect((await lookupServer(BASE, index, "https://cohort.example/mcp", 1_000_000))?.server.slug).toBe("cohort-thing");
    expect(calls).toEqual([]);
  });
  it("loads only the URL's part for a URL query", async () => {
    const calls = stub();
    const m = await lookupServer(BASE, index, "https://mcp.acme.example/weather", 2_000_000);
    expect(m?.server.slug).toBe("io-acme-weather");
    expect(m?.server.scanList).toBe("registry");
    expect(calls).toEqual([`http://parts.test/latest/servers/part-${String(partOf("mcp.acme.example", COUNT)).padStart(3, "0")}.json`]);
  });
  it("uses the name table, then the candidate's part, for a name query", async () => {
    const calls = stub();
    const m = await lookupServer(BASE, index, "zeta notes", 3_000_000);
    expect(m?.server.slug).toBe("io-zeta-notes");
    expect(m?.server.toolCount).toBe(1);
    expect(calls[0]).toBe("http://parts.test/latest/servers/lookup.json");
    expect(calls.length).toBe(2);
  });
  it("reads the split name table (lookupParts) in parallel instead of lookup.json", async () => {
    const calls = stub();
    const split: ServersIndex = { ...index, lookupParts: { count: 4, path: "servers/lookup-{n}.json", total: 2 } };
    const m = await lookupServer(BASE, split, "zeta notes", 7_000_000);
    expect(m?.server.slug).toBe("io-zeta-notes");
    expect(calls.filter((c) => c.includes("/lookup-")).sort()).toEqual([0, 1, 2, 3].map((n) => `http://parts.test/latest/servers/lookup-0${n}.json`));
    expect(calls.some((c) => c.endsWith("/lookup.json"))).toBe(false);
  });
  it("returns the cohort-only answer when parts cannot be fetched", async () => {
    stub(true);
    expect(await lookupServer(BASE, index, "zeta notes", 40_000_000)).toBeNull();
    expect((await lookupServer(BASE, index, "cohort thing", 50_000_000))?.server.slug).toBe("cohort-thing");
  });
  it("behaves like findServer on an index without parts", async () => {
    const calls = stub();
    const { parts: _p, lookup: _l, ...plain } = index;
    expect(await lookupServer(BASE, plain, "zeta notes", 6_000_000)).toBeNull();
    expect(calls).toEqual([]);
  });
  it("finds a registry-wide server by its dotted registry ID (looks like a URL without a scheme)", async () => {
    stub();
    const dotted = f("trade-coil-scanner", "Coil Live", "https://mcp.coil.example/mcp", { scanList: "registry", registryId: "trade.coil/stock-market-scanner" });
    reg.push(dotted);
    try {
      const idx: ServersIndex = { ...index, parts: { ...index.parts!, total: reg.length } };
      expect(partOf("trade.coil/stock-market-scanner", COUNT) === partOf(dotted.url, COUNT)).toBe(false);
      const m = await lookupServer(BASE, idx, "trade.coil/stock-market-scanner", 8_000_000);
      expect(m?.server.slug).toBe("trade-coil-scanner");
      expect((await lookupServer(BASE, idx, "https://mcp.coil.example/mcp", 9_000_000))?.server.slug).toBe("trade-coil-scanner");
    } finally { reg.pop(); }
  });
  it("does not stop at a cohort tail match when the registry has the server named exactly so (Hugging Face)", async () => {
    stub();
    const official = f("co-huggingface-hf-mcp-server", "Hugging Face", "https://huggingface.co/mcp", { scanList: "registry", registryId: "co.huggingface/hf-mcp-server", lastStatus: "auth_required", lastOk: null });
    reg.push(official);
    try {
      const third = f("io-usefulapi-huggingface", "Hugging Face MCP by usefulapi", "https://huggingface.usefulapi.io/mcp", { registryId: "io.usefulapi/huggingface" });
      const idx: ServersIndex = { ...index, servers: [...index.servers, third], parts: { ...index.parts!, total: reg.length } };
      const m = await lookupServer(BASE, idx, "Hugging Face", 10_000_000);
      expect(m?.server.registryId).toBe("co.huggingface/hf-mcp-server");
      expect(m?.others.map((s) => s.registryId)).toContain("io.usefulapi/huggingface");
      // The cohort server's own URL or registry ID still answers from the cohort.
      expect((await lookupServer(BASE, idx, "io.usefulapi/huggingface", 11_000_000))?.server.slug).toBe("io-usefulapi-huggingface");
    } finally { reg.pop(); }
  });
});
