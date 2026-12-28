import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataPointWriter } from "../src/counter";
import { ATTRIBUTION } from "../src/radar";
import { bundledDeepTests, cleanDeepTest, cleanDeepTests, deepTestKey, deepTestsFor, formatDeepTestAppendix, labelFromTitle } from "../src/deeptests";
import { createServer } from "../src/server";

describe("deep-test matching", () => {
  const tests = bundledDeepTests();

  it("loads the bundled snapshot with labels, packages and findings", () => {
    const ids = tests.map((t) => t.id);
    expect(ids).toContain("001-playwright-mcp");
    expect(ids).toContain("002-filesystem-mcp");
    const pw = tests.find((t) => t.id === "001-playwright-mcp")!;
    expect(pw.label).toBe("Playwright MCP");
    expect(pw.package).toMatchObject({ name: "@playwright/mcp", version: "0.0.88" });
    expect(pw.findings.map((f) => f.id)).toContain("run-code-unsafe-default-on");
    expect(pw.keys).toEqual(expect.arrayContaining(["playwrightmcp", "microsoftplaywrightmcp"]));
    const fs = tests.find((t) => t.id === "002-filesystem-mcp")!;
    expect(fs.label).toBe("Filesystem MCP");
    // modelcontextprotocol/servers is a monorepo: it must not identify the filesystem server.
    expect(fs.keys).not.toContain("modelcontextprotocolservers");
  });

  it("normalises names, npx lines, URLs and versions", () => {
    expect(deepTestKey("@playwright/mcp@latest")).toBe("playwrightmcp");
    expect(deepTestKey("npx -y @playwright/mcp")).toBe("playwrightmcp");
    expect(deepTestKey("https://www.npmjs.com/package/@playwright/mcp")).toBe("playwrightmcp");
    expect(deepTestKey("https://github.com/microsoft/playwright-mcp.git")).toBe("microsoftplaywrightmcp");
    expect(deepTestKey("Filesystem MCP server")).toBe("filesystemmcp");
    expect(labelFromTitle("Deep Test #002: We Tried to Break Out of Filesystem MCP (1.2 Million Weekly Downloads)")).toBe("Filesystem MCP");
  });

  it("matches the same server only", () => {
    const ids = (...names: string[]) => deepTestsFor(tests, names).map((t) => t.id);
    expect(ids("Playwright MCP")).toEqual(["001-playwright-mcp"]);
    expect(ids("playwright-mcp")).toEqual(["001-playwright-mcp"]);
    expect(ids("Playwright MCP (network tools)")).toEqual(["001-playwright-mcp"]);
    expect(ids("@modelcontextprotocol/server-filesystem")).toEqual(["002-filesystem-mcp"]);
    expect(ids("Filesystem MCP server (@modelcontextprotocol/server-filesystem)")).toEqual(["002-filesystem-mcp"]);
    expect(ids("Reverse API Engineer (rae-playwright-mcp)")).toEqual([]);
    expect(ids("Playwright")).toEqual([]);
    expect(ids("modelcontextprotocol/servers")).toEqual([]);
    expect(ids("Cursor")).toEqual([]);
  });

  it("drops unusable records and keeps optional finding fields", () => {
    expect(cleanDeepTest({ id: "x" })).toBeNull();
    expect(cleanDeepTests("nope")).toEqual([]);
    const d = cleanDeepTest({
      id: "009-x",
      title: "Deep Test #009: We Ran Every Tool in Foo Bar MCP",
      url: "https://frontierbuilder.ai/deep-tests/009-x/",
      date: "2027-01-01",
      aliases: ["foo-bar"],
      package: { name: "foo-bar-mcp", version: "1.0.0" },
      findings: [{ id: "a", title: "A", summary: "S", workaround: "W" }, { id: "bad" }],
    })!;
    expect(d.label).toBe("Foo Bar MCP");
    expect(d.keys).toEqual(expect.arrayContaining(["foobarmcp", "foobar"]));
    expect(d.findings).toEqual([{ id: "a", title: "A", summary: "S", workaround: "W", evidence: [] }]);
    expect(formatDeepTestAppendix([d])).toContain("- A: S Workaround: W");
    expect(formatDeepTestAppendix([])).toBe("");
  });
});

describe("check_tool / check_mcp_server attach deep tests (bundled data)", () => {
  type Point = Parameters<DataPointWriter["writeDataPoint"]>[0];
  const points: Point[] = [];
  let client: Client;
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const now = () => Date.parse("2026-12-28T12:00:00Z");
    await createServer("http://127.0.0.1:9/r.json", { writeDataPoint: (p) => void points.push(p) }, "http://127.0.0.1:9/s.json", "http://127.0.0.1:9/d.json", now).connect(st);
    client = new Client({ name: "deeptests-test", version: "0.0.0" });
    await client.connect(ct);
  });
  afterAll(async () => {
    await client.close();
    vi.restoreAllMocks();
  });
  beforeEach(() => void (points.length = 0));
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as any;

  it("check_mcp_server: an untracked local server still gets its deep test; outcome stays not_found", async () => {
    const r = await call("check_mcp_server", { server: "@playwright/mcp" });
    expect(r.isError).toBeFalsy();
    const sc = r.structuredContent;
    expect(sc.found).toBe(false);
    expect(sc.deep_tests).toHaveLength(1);
    const dt = sc.deep_tests[0];
    expect(dt).toMatchObject({ id: "001-playwright-mcp", server: "Playwright MCP", package: { name: "@playwright/mcp", version: "0.0.88" } });
    const unsafe = dt.findings.find((f: any) => f.id === "run-code-unsafe-default-on");
    expect(unsafe.readme_quotes.join(" ")).toContain("RCE-equivalent");
    expect(unsafe.workaround).toMatch(/browser_run_code_unsafe/);
    const text: string = r.content[0].text;
    expect(text).toContain("Deep test by Frontier Builder: @playwright/mcp 0.0.88");
    expect(text).toContain("browser_run_code_unsafe");
    expect(text).not.toMatch(/vulnerab/i);
    // The block sits before the footer.
    expect(text.indexOf("Deep test by")).toBeLessThan(text.lastIndexOf("Scan date:"));
    expect(text.endsWith(ATTRIBUTION)).toBe(true);
    expect(points.map((p) => p.blobs)).toEqual([["check_mcp_server", "not_found"]]);
  });

  it("check_tool: attaches on the query whether or not the bundled radar has the tool", async () => {
    const r = await call("check_tool", { name: "Playwright MCP" });
    const sc = r.structuredContent;
    expect(sc.deep_tests.map((d: any) => d.id)).toEqual(["001-playwright-mcp"]);
    const text: string = r.content[0].text;
    expect(text.indexOf("Deep test by")).toBeGreaterThan(0);
    expect(text.indexOf("Deep test by")).toBeLessThan(text.lastIndexOf(ATTRIBUTION));
    expect(text.endsWith(ATTRIBUTION)).toBe(true);
    const fs = await call("check_tool", { name: "Filesystem MCP" });
    expect(fs.structuredContent.deep_tests.map((d: any) => d.id)).toEqual(["002-filesystem-mcp"]);
    // Outcome is the radar match only, as before deep tests existed.
    expect(points.map((p) => p.blobs?.[0])).toEqual(["check_tool", "check_tool"]);
    expect(points.map((p) => p.blobs?.[1])).toEqual([sc.found ? "ok" : "not_found", fs.structuredContent.found ? "ok" : "not_found"]);
  });

  it("no deep test: empty list and no block", async () => {
    const r = await call("check_tool", { name: "Claude Code" });
    expect(r.structuredContent.deep_tests).toEqual([]);
    expect(r.content[0].text).not.toContain("Deep test by");
    const s = await call("check_mcp_server", { server: "https://mcp.stripe.com" });
    expect(s.structuredContent.deep_tests).toEqual([]);
    expect(s.content[0].text).not.toContain("Deep test by");
  });
});
