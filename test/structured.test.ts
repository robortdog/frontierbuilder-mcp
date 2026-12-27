import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createServer } from "../src/server";

const SOURCE = "Source: Frontier Builder — https://frontierbuilder.ai";
const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Unreachable data URLs: every loader falls back to its bundled snapshot, no network needed.
let client: Client;
beforeAll(async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const [clientT, serverT] = InMemoryTransport.createLinkedPair();
  await createServer("http://127.0.0.1:9/radar.json", undefined, "http://127.0.0.1:9/servers.json").connect(serverT);
  client = new Client({ name: "structured-test", version: "0.0.0" });
  await client.connect(clientT);
});
afterAll(async () => {
  await client.close();
  vi.restoreAllMocks();
});

const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as any;

describe("structured output", () => {
  it("every tool publishes an object outputSchema with source and data_date", async () => {
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThanOrEqual(4);
    for (const t of tools) {
      const s = t.outputSchema as any;
      expect(s, t.name).toBeTruthy();
      expect(s.type).toBe("object");
      expect(s.properties.source.const).toBe(SOURCE);
      expect(s.properties.data_date.type).toBe("string");
      expect(s.required).toEqual(expect.arrayContaining(["source", "data_date"]));
    }
  });

  it("check_tool: fields for a match and for a miss", async () => {
    const hit = await call("check_tool", { name: "Claude Code" });
    expect(hit.structuredContent).toMatchObject({ query: "Claude Code", found: true, source: SOURCE, loaded_from: "snapshot" });
    expect(hit.structuredContent.data_date).toMatch(DATE);
    expect(hit.structuredContent.tool.pitfall_count).toBe(hit.structuredContent.tool.pain_points.length);
    expect(hit.structuredContent.tool).toHaveProperty("source_url");
    const miss = await call("check_tool", { name: "zzqx-not-a-real-tool-9431" });
    expect(miss.structuredContent).toMatchObject({ found: false, tool: null, match_confidence: null, source: SOURCE });
  });

  it("check_tool without a name stays a plain tool error", async () => {
    const bad = await call("check_tool", {});
    expect(bad.isError).toBe(true);
    expect(bad.structuredContent).toBeUndefined();
  });

  it("search_radar and list_categories", async () => {
    const s = await call("search_radar", { limit: 2 });
    expect(s.structuredContent.count).toBe(s.structuredContent.results.length);
    expect(s.structuredContent.count).toBeLessThanOrEqual(2);
    expect(s.structuredContent.query).toBeNull();
    const c = await call("list_categories", {});
    expect(c.structuredContent.categories.reduce((n: number, x: any) => n + x.count, 0)).toBe(c.structuredContent.total_tracked);
  });

  it("check_mcp_server: risk-relevant fields", async () => {
    const r = await call("check_mcp_server", { server: "https://mcp.stripe.com" });
    const sc = r.structuredContent;
    expect(sc).toMatchObject({ found: true, source: SOURCE });
    expect(sc.data_date).toMatch(DATE);
    for (const k of ["auth_seen", "tool_count", "write_tools", "destructive_tools", "suspicious_rules", "recent_changes", "last_scanned"]) {
      expect(sc.server).toHaveProperty(k);
    }
    const miss = await call("check_mcp_server", { server: "zzqx-no-such-server.example/mcp" });
    expect(miss.structuredContent).toMatchObject({ found: false, server: null, other_matches: [] });
  });
});
