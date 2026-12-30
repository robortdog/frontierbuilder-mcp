import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { LABEL, formatServerAlternatives, serverKeywords, similarServers, similarTools } from "../src/alternatives";
import type { DataPointWriter } from "../src/counter";
import { cleanRecords, type RadarRecord } from "../src/radar";
import { METHOD_URL, type ServerFacts, type ServersIndex } from "../src/servers";
import { createServer } from "../src/server";

const ATTRIBUTION = "Source: Frontier Builder — https://frontierbuilder.ai";

const srv = (slug: string, url: string, toolNames: string[], o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug,
  name: slug,
  registryId: `com.${slug}/mcp`,
  url,
  transport: "streamable-http",
  tracking: "daily",
  lastScanned: "2026-12-27",
  lastStatus: "ok",
  lastOk: "2026-12-27",
  auth: "none",
  authEvidence: "tools/list answered without credentials on 2026-12-27",
  toolCount: toolNames.length,
  writeTools: [],
  destructiveTools: [],
  suspiciousRules: [],
  recent: null,
  snapshot: "full",
  toolNames,
  ...o,
});

const SERVERS: ServerFacts[] = [
  srv("sanctiona", "https://a.example/mcp", ["screen_sanctions", "ofac_lookup", "get_watchlist", "kyb_check"]),
  srv("sanctionb", "https://b.example/mcp", ["sanctions_screening", "ofac_search", "watchlist_add"], { writeTools: ["watchlist_add"] }),
  srv("sanctionmirror", "https://a.example/other", ["screen_sanctions", "ofac_lookup"]), // same host as sanctiona
  srv("weather", "https://w.example/mcp", ["get_forecast", "get_weather_alerts", "city_search"]),
  srv("weather2", "https://w2.example/mcp", ["forecast_daily", "weather_alerts"]),
  srv("lonely", "https://l.example/mcp", ["quantum_flux_capacitor"]),
  srv("oneword", "https://o.example/mcp", ["get_forecast_pdf"]),
  srv("closed", "https://c.example/mcp", [], { snapshot: "none", toolCount: null, lastStatus: "auth_required", lastOk: null, auth: "unknown" }),
  // Filler so that IDF has a real denominator.
  ...Array.from({ length: 20 }, (_, i) => srv(`filler${i}`, `https://f${i}.example/mcp`, [`get_thing${i}`, `list_widgets`, `search_docs`])),
];
const INDEX: ServersIndex = { generated: "", latestRun: "2026-12-27.0757", latestScan: "2026-12-27", baselineScan: "2026-12-19", methodUrl: METHOD_URL, servers: SERVERS };
const by = (slug: string) => SERVERS.find((s) => s.slug === slug)!;

describe("similarServers", () => {
  it("keywords drop verbs, stop words and the server's own brand", () => {
    const k = serverKeywords(srv("acme", "https://mcp.acme.com/mcp", ["acme_create_invoice", "get_invoices", "list_all"]));
    expect([...k]).toEqual(["invoice"]);
  });

  it("finds same-kind servers by shared distinctive keywords, excluding the same host", () => {
    const alts = similarServers(INDEX, by("sanctiona"));
    expect(alts.map((a) => a.server.slug)).toEqual(["sanctionb"]);
    expect(alts[0].shared).toEqual(expect.arrayContaining(["sanction", "ofac", "watchlist"]));
    expect(similarServers(INDEX, by("weather")).map((a) => a.server.slug)).toEqual(["weather2"]);
  });

  it("returns nothing rather than weak matches", () => {
    expect(similarServers(INDEX, by("lonely"))).toEqual([]);
    expect(similarServers(INDEX, by("oneword"))).toEqual([]); // shares only "forecast"
    expect(similarServers(INDEX, by("closed"))).toEqual([]);
    expect(similarServers(INDEX, by("filler1"))).toEqual([]); // only common words shared
  });

  it("formats facts side by side with the label and footer", () => {
    const t = by("sanctiona");
    const text = formatServerAlternatives("sanctiona", t, similarServers(INDEX, t), () => [], INDEX, 1);
    expect(text).toContain(LABEL);
    expect(text).toContain("write/delete-type: 1 (watchlist_add)");
    expect(text).toContain("auth seen: none");
    expect(text).toMatch(/Scan date: 2026-12-27\. Method: \S+\nSource: Frontier Builder — https:\/\/frontierbuilder\.ai$/);
    const none = formatServerAlternatives("lonely", by("lonely"), [], () => [], INDEX, 1);
    expect(none).toContain("We return nothing rather than weak matches.");
  });
});

describe("similarTools", () => {
  const recs: RadarRecord[] = cleanRecords([
    { id: "1", date: "2026-12-27", name: "Claude Code", category: "coding-agent", pain_points: ["a"] },
    { id: "2", date: "2026-12-27", name: "Claude Code (headless / CI)", category: "coding-agent", pain_points: ["b"] },
    { id: "3", date: "2026-12-26", name: "Cursor Cloud Agents", category: "coding-agent", pain_points: ["c"] },
    { id: "4", date: "2026-12-27", name: "Elyx", category: "coding-agent", tier: "watch", claim: "x" },
    { id: "5", date: "2026-12-27", name: "OpenAI Codex", category: "coding-agent", pain_points: ["d"] },
    { id: "6", date: "2026-12-27", name: "OpenAI Codex CLI", category: "coding-agent", pain_points: ["e"] },
    { id: "7", date: "2026-12-27", name: "Smithery", category: "mcp", pain_points: ["f"] },
    { id: "8", date: "2026-12-27", name: "Lonely", category: "", pain_points: ["g"] },
  ]);
  it("same category, other products only, one per family, confirmed first", () => {
    expect(similarTools(recs, recs[0], 5).map((r) => r.name)).toEqual(["OpenAI Codex", "Cursor Cloud Agents", "Elyx"]);
    expect(similarTools(recs, recs[6])).toEqual([]);
    expect(similarTools(recs, recs[7])).toEqual([]);
  });
});

describe("MCP tool alternatives", () => {
  type Point = Parameters<DataPointWriter["writeDataPoint"]>[0];
  const points: Point[] = [];
  let client: Client;
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const realFetch = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "http://alt-fixture.test/servers.json" ? new Response(JSON.stringify(INDEX)) : realFetch(input, init),
    );
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await createServer("http://127.0.0.1:9/r.json", { writeDataPoint: (p) => void points.push(p) }, "http://alt-fixture.test/servers.json", "http://127.0.0.1:9/d.json").connect(st);
    client = new Client({ name: "alt-test", version: "0.0.0" });
    await client.connect(ct);
  });
  afterAll(async () => {
    await client.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  beforeEach(() => void (points.length = 0));
  const call = async (args: Record<string, unknown>) => (await client.callTool({ name: "alternatives", arguments: args })) as any;

  it("server mode: structured side-by-side facts", async () => {
    const r = await call({ server_or_tool: "https://a.example/mcp" });
    const sc = r.structuredContent;
    expect(sc).toMatchObject({ kind: "mcp_server", label: LABEL, count: 1, source: ATTRIBUTION });
    expect(sc.target_server.slug).toBe("sanctiona");
    expect(sc.server_alternatives[0]).toMatchObject({ slug: "sanctionb", auth_seen: "none", tool_count: 3, write_tools: ["watchlist_add"] });
    expect(sc.server_alternatives[0].similarity).toBeGreaterThanOrEqual(0.35);
    expect(r.content[0].text.endsWith(ATTRIBUTION)).toBe(true);
  });

  it("tool mode uses the radar (bundled snapshot here)", async () => {
    const r = await call({ server_or_tool: "Claude Code", kind: "ai_tool" });
    expect(r.structuredContent.kind).toBe("ai_tool");
    expect(r.structuredContent.target_tool.name).toBe("Claude Code");
    for (const t of r.structuredContent.tool_alternatives) {
      expect(t.category).toBe("coding-agent");
      expect(t.name).not.toMatch(/^Claude Code/);
    }
  });

  it("not found, bad input, counter has no query text", async () => {
    const miss = await call({ server_or_tool: "zzqx-secret-thing" });
    expect(miss.structuredContent).toMatchObject({ kind: "not_found", count: 0 });
    const bad = await call({});
    expect(bad.isError).toBe(true);
    const badKind = await call({ server_or_tool: "x", kind: "plugin" });
    expect(badKind.isError).toBe(true);
    await call({ server_or_tool: "https://l.example/mcp" });
    expect(points.map((p) => p.blobs!.slice(0, 2))).toEqual([
      ["alternatives", "not_found"],
      ["alternatives", "error"],
      ["alternatives", "error"],
      ["alternatives", "ok"],
    ]);
    expect(JSON.stringify(points)).not.toMatch(/zzqx|example/);
  });
});
