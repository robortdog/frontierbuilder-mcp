import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataPointWriter } from "../src/counter";
import {
  cleanDeadlines,
  daysBetween,
  deadlinesForServer,
  deadlinesForTool,
  formatUpcoming,
  toolMatches,
  upcoming,
  vendorMatches,
  type Deadline,
} from "../src/deadlines";
import { createServer } from "../src/server";
import snapshot from "../src/deadlines-snapshot.json";

const ATTRIBUTION = "Source: Frontier Builder — https://frontierbuilder.ai";
const dl = (o: Partial<Deadline>): Deadline => ({
  id: "x",
  tool: "X",
  vendor: "V",
  change_type: "model-retirement",
  date: "2027-01-10",
  summary: "s",
  agent_impact: "a",
  source_url: "https://vendor.example/changelog",
  evidence: "docs",
  checked_on: "2026-12-27",
  ...o,
});

const E: Deadline[] = [
  dl({ id: "openai-gpt-4o-shutdown", tool: "OpenAI gpt-4o, gpt-4o-mini, gpt-4.1", vendor: "OpenAI", date: "2027-01-14" }),
  dl({ id: "stripe-mcp-secret-key-cutoff", tool: "Stripe MCP", vendor: "Stripe", change_type: "auth-change", date: "2027-01-11" }),
  dl({ id: "bedrock-claude-opus-4-5-eol", tool: "Claude Opus 4.5 on Amazon Bedrock", vendor: "Amazon Web Services", date: "2027-05-23" }),
  dl({ id: "vertex-flash", tool: "Vertex AI gemini-3.6-flash", vendor: "Google Cloud", date: "2027-01-28" }),
  dl({ id: "past", tool: "Old thing", vendor: "OpenAI", date: "2026-12-01" }),
  dl({ id: "copilot", tool: "GitHub Copilot code review", vendor: "GitHub", change_type: "pricing-change", date: "2026-12-30" }),
];
const TODAY = "2026-12-27";

describe("matching", () => {
  it("matches tools fuzzily by words, compact form and typos", () => {
    expect(toolMatches("gpt-4o", E[0])).toBe(true);
    expect(toolMatches("GPT4o", E[0])).toBe(true);
    expect(toolMatches("stripe mcp", E[1])).toBe(true);
    expect(toolMatches("Strpie MCP", E[1])).toBe(true); // transposition = 1 edit
    expect(toolMatches("Stroke MCP", E[1])).toBe(false);
    expect(toolMatches("Stripee", E[1])).toBe(true);
    expect(toolMatches("claude opus 4.5", E[2])).toBe(true);
    expect(toolMatches("claude code", E[2])).toBe(false);
  });

  it("matches vendors by word, initials and spelling", () => {
    expect(vendorMatches("google", E[3])).toBe(true);
    expect(vendorMatches("AWS", E[2])).toBe(true);
    expect(vendorMatches("OpenAl", E[0])).toBe(true);
    expect(vendorMatches("Anthropic", E[0])).toBe(false);
  });
});

describe("upcoming", () => {
  it("returns today..today+within_days, soonest first, with days_left", () => {
    const r = upcoming(E, {}, TODAY);
    expect(r.from).toBe(TODAY);
    expect(r.to).toBe("2027-03-27");
    expect(r.entries.map((d) => d.id)).toEqual(["copilot", "stripe-mcp-secret-key-cutoff", "openai-gpt-4o-shutdown", "vertex-flash"]);
    expect(r.entries[0].days_left).toBe(3);
    expect(r.entries[0].source_url).toBe("https://vendor.example/changelog");
    expect(r.later).toEqual({ count: 1, next: "2027-05-23" });
  });

  it("filters by vendor / change_type and applies limit", () => {
    expect(upcoming(E, { vendor: "openai" }, TODAY).entries.map((d) => d.id)).toEqual(["openai-gpt-4o-shutdown"]);
    expect(upcoming(E, { change_type: "auth-change" }, TODAY).entries.map((d) => d.id)).toEqual(["stripe-mcp-secret-key-cutoff"]);
    const r = upcoming(E, { limit: 1 }, TODAY);
    expect(r.entries).toHaveLength(1);
    expect(r.inWindow).toBe(4);
    expect(upcoming(E, { within_days: 0 }, "2027-01-11").entries.map((d) => d.days_left)).toEqual([0]);
  });

  it("formats a reply that ends with the data date and the source line", () => {
    const file = { updated: "2026-12-27", page: "https://frontierbuilder.ai/deadlines/", entries: E };
    const text = formatUpcoming({ vendor: "Stripe" }, upcoming(E, { vendor: "Stripe" }, TODAY), file);
    expect(text).toContain("2027-01-11 (in 15 days): Stripe MCP [Stripe, auth-change]");
    expect(text).toContain("Vendor source: https://vendor.example/changelog (docs, checked 2026-12-27)");
    expect(text).toContain("re-check source_url");
    expect(text.split("\n").slice(-2)).toEqual(["Data date: 2026-12-27 (deadline calendar last updated).", ATTRIBUTION]);
    const none = formatUpcoming({ vendor: "Nobody" }, upcoming(E, { vendor: "Nobody" }, TODAY), file);
    expect(none).toContain("none found");
    expect(none).toContain("not a signal");
  });

  it("finds deadlines for a radar tool and for an MCP server brand", () => {
    expect(deadlinesForTool(E, "Stripe MCP", TODAY).map((d) => d.id)).toEqual(["stripe-mcp-secret-key-cutoff"]);
    expect(deadlinesForTool(E, "GitHub Copilot (agent mode)", TODAY).map((d) => d.id)).toEqual(["copilot"]);
    expect(deadlinesForTool(E, "Claude Code", TODAY)).toEqual([]);
    expect(deadlinesForServer(E, ["stripe"], TODAY).map((d) => d.id)).toEqual(["stripe-mcp-secret-key-cutoff"]);
    // OpenAI model retirements are not about an MCP server.
    expect(deadlinesForServer(E, ["openai"], TODAY)).toEqual([]);
  });

  it("date helpers", () => {
    expect(daysBetween("2026-12-27", "2027-01-01")).toBe(5);
  });
});

describe("cleanDeadlines and the bundled snapshot", () => {
  it("rejects unusable input and drops malformed entries", () => {
    expect(cleanDeadlines(null)).toBeNull();
    expect(cleanDeadlines({ entries: [] })).toBeNull();
    const f = cleanDeadlines({ updated: "2026-12-27", entries: [{ tool: "A", date: "2027-01-01" }, { tool: "B", date: "soon" }, "x"] });
    expect(f!.entries.map((e) => e.tool)).toEqual(["A"]);
  });
  it("loads the bundled snapshot", () => {
    const f = cleanDeadlines(snapshot)!;
    expect(f.entries.length).toBeGreaterThan(10);
    expect(f.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const e of f.entries) expect(e.source_url).toMatch(/^https:\/\//);
  });
});

describe("MCP tool upcoming_deadlines (bundled snapshot, clock pinned to 2026-12-27)", () => {
  type Point = Parameters<DataPointWriter["writeDataPoint"]>[0];
  const points: Point[] = [];
  let client: Client;
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const now = () => Date.parse("2026-12-27T12:00:00Z");
    await createServer("http://127.0.0.1:9/r.json", { writeDataPoint: (p) => void points.push(p) }, "http://127.0.0.1:9/s.json", "http://127.0.0.1:9/d.json", now).connect(st);
    client = new Client({ name: "deadlines-test", version: "0.0.0" });
    await client.connect(ct);
  });
  afterAll(async () => {
    await client.close();
    vi.restoreAllMocks();
  });
  beforeEach(() => void (points.length = 0));
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as any;

  it("returns structured deadlines with days_left and source_url", async () => {
    const r = await call("upcoming_deadlines", { vendor: "OpenAI", within_days: 30 });
    const sc = r.structuredContent;
    expect(sc.window).toEqual({ from: "2026-12-27", to: "2027-01-26", within_days: 30 });
    expect(sc.deadlines.length).toBeGreaterThan(0);
    for (const d of sc.deadlines) {
      expect(d.vendor).toBe("OpenAI");
      expect(d.days_left).toBeGreaterThanOrEqual(0);
      expect(d.days_left).toBeLessThanOrEqual(30);
      expect(d.source_url).toMatch(/^https:\/\//);
    }
    expect(sc.source).toBe(ATTRIBUTION);
    expect(r.content[0].text.endsWith(ATTRIBUTION)).toBe(true);
  });

  it("rejects an unknown change_type and counts ok / not_found without query text", async () => {
    const bad = await call("upcoming_deadlines", { change_type: "rumor" });
    expect(bad.isError).toBe(true);
    await call("upcoming_deadlines", { tool: "Stripe MCP" });
    await call("upcoming_deadlines", { tool: "zzqx-secret-tool" });
    expect(points.map((p) => p.blobs!.slice(0, 2))).toEqual([
      ["upcoming_deadlines", "ok"],
      ["upcoming_deadlines", "not_found"],
    ]);
    expect(JSON.stringify(points)).not.toMatch(/stripe|secret/i);
  });

  it("check_tool and check_mcp_server append matching deadlines", async () => {
    const srv = await call("check_mcp_server", { server: "https://mcp.stripe.com" });
    expect(srv.structuredContent.upcoming_deadlines.map((d: any) => d.id)).toContain("stripe-mcp-secret-key-cutoff");
    const text: string = srv.content[0].text;
    expect(text).toContain("Upcoming deadlines (next 90 days");
    expect(text.endsWith(ATTRIBUTION)).toBe(true);
    // The block sits before the footer, so the reply still ends with the scan date and the source line.
    expect(text.indexOf("Upcoming deadlines")).toBeLessThan(text.lastIndexOf("Scan date:"));
    expect(text).toMatch(/Scan date: \d{4}-\d{2}-\d{2}\. Method: \S+\nSource: Frontier Builder/);
    const tool = await call("check_tool", { name: "Claude Code" });
    expect(tool.structuredContent.upcoming_deadlines).toEqual([]);
    expect(tool.content[0].text).not.toContain("Upcoming deadlines");
  });
});
