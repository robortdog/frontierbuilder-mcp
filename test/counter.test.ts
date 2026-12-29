import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { clientName, countCall, dailyCountsSql, formatCounts, trafficOf, type DataPointWriter } from "../src/counter";
import worker, { countInitialize } from "../src/index";
import { createServer } from "../src/server";

type Point = Parameters<DataPointWriter["writeDataPoint"]>[0];

function fakeDataset() {
  const points: Point[] = [];
  return { points, writeDataPoint: (p: Point) => void points.push(p) };
}

describe("countCall", () => {
  it("writes only tool name, outcome, traffic and coarse client", () => {
    const ds = fakeDataset();
    countCall(ds, "check_tool", "not_found");
    countCall(ds, "check_tool", "ok", { traffic: "test", client: "claude-code" });
    expect(ds.points).toEqual([
      { blobs: ["check_tool", "not_found", "real", "unknown"], doubles: [1], indexes: ["check_tool"] },
      { blobs: ["check_tool", "ok", "test", "claude-code"], doubles: [1], indexes: ["check_tool"] },
    ]);
  });

  it("is a no-op without a binding and never throws", () => {
    expect(() => countCall(undefined, "search_radar", "ok")).not.toThrow();
    const broken = {
      writeDataPoint: () => {
        throw new Error("boom");
      },
    };
    expect(() => countCall(broken, "search_radar", "ok")).not.toThrow();
  });
});

describe("trafficOf", () => {
  it("is test only with X-FB-Test: 1/true or ?fb_test=1", () => {
    expect(trafficOf(new Request("https://x.test/mcp", { headers: { "X-FB-Test": "1" } }))).toBe("test");
    expect(trafficOf(new Request("https://x.test/mcp", { headers: { "x-fb-test": "true" } }))).toBe("test");
    expect(trafficOf(new Request("https://x.test/mcp?fb_test=1"))).toBe("test");
    expect(trafficOf(new Request("https://x.test/mcp", { headers: { "x-fb-test": "0" } }))).toBe("real");
    expect(trafficOf(new Request("https://x.test/mcp?fb_test=no"))).toBe("real");
    expect(trafficOf(new Request("https://x.test/mcp"))).toBe("real");
    expect(trafficOf(undefined)).toBe("real");
  });
});

describe("clientName", () => {
  it("keeps a coarse name only: no version, no odd characters, capped", () => {
    expect(clientName("Claude Code")).toBe("claude-code");
    expect(clientName("cursor-vscode 1.2.3")).toBe("cursor-vscode");
    expect(clientName("my-agent v12.0.1-beta")).toBe("my-agent-beta");
    expect(clientName("Foo/Bar <me@example.com>")).toBe("foo-bar-me-example.com");
    expect(clientName("x".repeat(80))).toHaveLength(32);
    expect(clientName("  ")).toBe("unknown");
    expect(clientName("1.0.0")).toBe("unknown");
    expect(clientName(undefined)).toBe("unknown");
    expect(clientName(42)).toBe("unknown");
  });
});

describe("dailyCountsSql", () => {
  it("groups by UTC day, tool and outcome over the window", () => {
    const sql = dailyCountsSql(7);
    expect(sql).toContain("FROM frontierbuilder_mcp_calls");
    expect(sql).toContain("INTERVAL '7' DAY");
    expect(sql).toContain("SUM(_sample_interval * double1) AS calls");
    expect(sql).toContain("blob3 AS traffic");
    expect(sql).toContain("blob4 AS client");
    expect(sql).toContain("GROUP BY day, tool, outcome, traffic, client");
  });

  it("rejects bad input", () => {
    expect(() => dailyCountsSql(0)).toThrow();
    expect(() => dailyCountsSql(1.5)).toThrow();
    expect(() => dailyCountsSql(7, "x; DROP")).toThrow();
  });
});

describe("formatCounts", () => {
  it("pivots outcomes into one line per day and tool", () => {
    const out = formatCounts([
      { day: "2026-12-27 00:00:00", tool: "check_tool", outcome: "ok", calls: "3" },
      { day: "2026-12-27 00:00:00", tool: "check_tool", outcome: "not_found", calls: 2 },
      { day: "2026-12-27 00:00:00", tool: "search_radar", outcome: "error", calls: 1 },
    ]);
    const lines = out.split("\n");
    expect(lines[1]).toMatch(/^2026-12-27\s+check_tool\s+5\s+3\s+2\s+0$/);
    expect(lines[2]).toMatch(/^2026-12-27\s+search_radar\s+1\s+0\s+0\s+1$/);
    // Rows without traffic / client blobs predate the marker.
    expect(out).toMatch(/^2026-12-27\s+0\s+0\s+6\s+0\s+0$/m);
    expect(out).toMatch(/^\(not recorded\)\s+0\s+0\s+6\s+0\s+0$/m);
  });

  it("splits real vs test per day and counts per client, initialize kept out of the tool table", () => {
    const out = formatCounts([
      { day: "2026-12-31 00:00:00", tool: "check_tool", outcome: "ok", traffic: "real", client: "claude-code", calls: 4 },
      { day: "2026-12-31 00:00:00", tool: "check_tool", outcome: "ok", traffic: "test", client: "counter-test", calls: 2 },
      { day: "2026-12-31 00:00:00", tool: "search_radar", outcome: "ok", traffic: "real", client: "unknown", calls: 3 },
      { day: "2026-12-31 00:00:00", tool: "initialize", outcome: "ok", traffic: "real", client: "cursor", calls: 5 },
      { day: "2026-12-31 00:00:00", tool: "initialize", outcome: "ok", traffic: "test", client: "frontierbuilder-audit", calls: 1 },
    ]);
    expect(out).toMatch(/^2026-12-31\s+check_tool\s+6\s+6\s+0\s+0$/m);
    expect(out).not.toMatch(/^2026-12-31\s+initialize/m);
    expect(out).toMatch(/^2026-12-31\s+7\s+2\s+0\s+5\s+1$/m);
    expect(out).toMatch(/^claude-code\s+4\s+0\s+0\s+0\s+0$/m);
    expect(out).toMatch(/^cursor\s+0\s+0\s+0\s+5\s+0$/m);
    expect(out).toMatch(/^counter-test\s+0\s+2\s+0\s+0\s+0$/m);
    expect(out).toMatch(/^frontierbuilder-audit\s+0\s+0\s+0\s+0\s+1$/m);
  });

  it("says so when there are no rows", () => {
    expect(formatCounts([])).toContain("no calls recorded");
  });
});

describe("server counts each tool call once", () => {
  // Unreachable URL: loadRadar falls back to the bundled snapshot, no network needed.
  const ds = fakeDataset();
  let client: Client;

  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await createServer("http://127.0.0.1:9/radar.json", ds, "http://127.0.0.1:9/servers.json").connect(serverT);
    client = new Client({ name: "counter-test", version: "0.0.0" });
    await client.connect(clientT);
  });
  afterAll(async () => {
    await client.close();
    vi.restoreAllMocks();
  });
  beforeEach(() => {
    ds.points.length = 0;
  });

  const outcomes = () => ds.points.map((p) => p.blobs!.slice(0, 2));

  it("check_tool: ok, not_found and missing name as error", async () => {
    await client.callTool({ name: "check_tool", arguments: { name: "Claude Code" } });
    await client.callTool({ name: "check_tool", arguments: { name: "zzqx-not-a-real-tool-9431" } });
    await client.callTool({ name: "check_tool", arguments: {} });
    expect(outcomes()).toEqual([
      ["check_tool", "ok"],
      ["check_tool", "not_found"],
      ["check_tool", "error"],
    ]);
  });

  it("check_mcp_server: ok, not tracked as not_found, missing server as error; no query text counted", async () => {
    await client.callTool({ name: "check_mcp_server", arguments: { server: "https://mcp.stripe.com" } });
    await client.callTool({ name: "check_mcp_server", arguments: { server: "zzqx-secret-server.example/mcp" } });
    await client.callTool({ name: "check_mcp_server", arguments: {} });
    expect(outcomes()).toEqual([
      ["check_mcp_server", "ok"],
      ["check_mcp_server", "not_found"],
      ["check_mcp_server", "error"],
    ]);
    const counted = JSON.stringify(ds.points);
    expect(counted).not.toContain("stripe");
    expect(counted).not.toContain("secret");
    for (const p of ds.points) expect(p).toEqual({ blobs: [p.blobs![0], p.blobs![1], "real", "counter-test"], doubles: [1], indexes: ["check_mcp_server"] });
  });

  it("check_mcp_server does not leak the internal not_found marker", async () => {
    const res = await client.callTool({ name: "check_mcp_server", arguments: { server: "zzqx-secret-server.example/mcp" } });
    expect(Object.getOwnPropertySymbols(res)).toHaveLength(0);
    expect(JSON.stringify(res)).not.toContain("not_found");
  });

  it("search_radar and list_categories: ok", async () => {
    await client.callTool({ name: "search_radar", arguments: { query: "secret query text" } });
    await client.callTool({ name: "list_categories", arguments: {} });
    expect(outcomes()).toEqual([
      ["search_radar", "ok"],
      ["list_categories", "ok"],
    ]);
    expect(JSON.stringify(ds.points)).not.toContain("secret");
  });

  it("does not leak the internal not_found marker into the result", async () => {
    const res = await client.callTool({ name: "check_tool", arguments: { name: "zzqx-not-a-real-tool-9431" } });
    expect(Object.getOwnPropertySymbols(res)).toHaveLength(0);
    expect(JSON.stringify(res)).not.toContain("not_found");
  });
});

describe("server records test traffic and the coarse client name", () => {
  it("marks calls test when createServer gets traffic 'test'; client name from initialize, no version", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const ds = fakeDataset();
    const [clientT, serverT] = InMemoryTransport.createLinkedPair();
    await createServer("http://127.0.0.1:9/radar.json", ds, "http://127.0.0.1:9/servers.json", undefined, Date.now, undefined, undefined, undefined, "test").connect(serverT);
    const client = new Client({ name: "Claude Code", version: "2.3.4" });
    await client.connect(clientT);
    await client.callTool({ name: "list_categories", arguments: {} });
    await client.close();
    vi.restoreAllMocks();
    expect(ds.points).toEqual([{ blobs: ["list_categories", "ok", "test", "claude-code"], doubles: [1], indexes: ["list_categories"] }]);
    expect(JSON.stringify(ds.points)).not.toContain("2.3");
  });
});

describe("Worker counts initialize handshakes", () => {
  const init = (headers: Record<string, string> = {}, url = "https://mcp.test/mcp") =>
    new Request(url, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": "2025-06-18", ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "Cursor", version: "1.7.2" } } }),
    });

  it("records one point with coarse name and traffic; body still reaches the MCP handler", async () => {
    const ds = fakeDataset();
    const res = await worker.fetch(init({ "x-fb-test": "1" }), { CALLS: ds as never });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain("serverInfo");
    expect(ds.points).toEqual([{ blobs: ["initialize", "ok", "test", "cursor"], doubles: [1], indexes: ["initialize"] }]);
  });

  it("real without the marker; ignores other methods and non-JSON bodies", async () => {
    const ds = fakeDataset();
    await countInitialize(init(), ds);
    await countInitialize(new Request("https://mcp.test/mcp", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }) }), ds);
    await countInitialize(new Request("https://mcp.test/mcp", { method: "POST", body: "not json \"initialize\"" }), ds);
    await countInitialize(new Request("https://mcp.test/mcp", { method: "GET" }), ds);
    expect(ds.points.map((p) => p.blobs)).toEqual([["initialize", "ok", "real", "cursor"]]);
  });

  it("CORS allows the test header", async () => {
    const res = await worker.fetch(new Request("https://mcp.test/mcp", { method: "OPTIONS" }), {});
    expect(res.headers.get("access-control-allow-headers")).toContain("x-fb-test");
  });
});
