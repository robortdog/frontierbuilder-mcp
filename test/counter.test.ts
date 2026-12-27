import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { countCall, dailyCountsSql, formatCounts, type DataPointWriter } from "../src/counter";
import { createServer } from "../src/server";

type Point = Parameters<DataPointWriter["writeDataPoint"]>[0];

function fakeDataset() {
  const points: Point[] = [];
  return { points, writeDataPoint: (p: Point) => void points.push(p) };
}

describe("countCall", () => {
  it("writes only tool name and outcome", () => {
    const ds = fakeDataset();
    countCall(ds, "check_tool", "not_found");
    expect(ds.points).toEqual([{ blobs: ["check_tool", "not_found"], doubles: [1], indexes: ["check_tool"] }]);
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

describe("dailyCountsSql", () => {
  it("groups by UTC day, tool and outcome over the window", () => {
    const sql = dailyCountsSql(7);
    expect(sql).toContain("FROM frontierbuilder_mcp_calls");
    expect(sql).toContain("INTERVAL '7' DAY");
    expect(sql).toContain("SUM(_sample_interval * double1) AS calls");
    expect(sql).toContain("GROUP BY day, tool, outcome");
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
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^2026-12-27\s+check_tool\s+5\s+3\s+2\s+0$/);
    expect(lines[2]).toMatch(/^2026-12-27\s+search_radar\s+1\s+0\s+0\s+1$/);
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

  const outcomes = () => ds.points.map((p) => p.blobs);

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
    for (const p of ds.points) expect(p).toEqual({ blobs: [p.blobs![0], p.blobs![1]], doubles: [1], indexes: ["check_mcp_server"] });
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
