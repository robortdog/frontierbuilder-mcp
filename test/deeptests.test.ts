import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DataPointWriter } from "../src/counter";
import { ATTRIBUTION } from "../src/radar";
import snapshot from "../src/deeptests-snapshot.json";
import {
  applyVersions,
  bundledDeepTests,
  cleanDeepTest,
  cleanDeepTests,
  cleanVersionRow,
  cleanVersionsFile,
  deepTestKey,
  deepTestOut,
  deepTestSchema,
  deepTestsFor,
  formatDeepTestAppendix,
  labelFromTitle,
  loadDeepTestVersions,
  versionNote,
} from "../src/deeptests";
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

describe("deep-test version check", () => {
  const pending = { id: "003-chrome-devtools-mcp", registry: "npm", tested_version: "1.17.0", latest_version: "1.18.0", newer_since: "2026-12-30", retest_pending: true };
  const current = { id: "001-playwright-mcp", registry: "npm", tested_version: "0.0.88", latest_version: "0.0.88", newer_since: null, retest_pending: false };

  it("cleans rows: pending needs a latest version and a day", () => {
    expect(cleanVersionRow(pending)).toEqual({ registry: "npm", tested_version: "1.17.0", latest_version: "1.18.0", newer_since: "2026-12-30", retest_pending: true });
    expect(cleanVersionRow({ ...pending, newer_since: "soon" })).toMatchObject({ retest_pending: false, newer_since: null });
    expect(cleanVersionRow({ ...pending, latest_version: null })).toMatchObject({ retest_pending: false, latest_version: null });
    expect(cleanVersionRow({ latest_version: "1" })).toBeNull();
    expect(cleanVersionsFile({ nope: 1 })).toBeNull();
    expect([...cleanVersionsFile({ tests: [pending, current, { id: "x" }, "junk"] })!.keys()]).toEqual(["003-chrome-devtools-mcp", "001-playwright-mcp"]);
  });

  it("notes use the site's words", () => {
    expect(versionNote(cleanVersionRow(pending)!)).toBe("tested 1.17.0, latest 1.18.0 on npm (since 2026-12-30), re-test pending");
    expect(versionNote(cleanVersionRow(current)!)).toBe("tested 0.0.88, still the latest on npm (checked daily)");
    expect(versionNote(cleanVersionRow({ tested_version: "2.6.0" })!)).toBe("tested 2.6.0");
  });

  it("applies live rows only for the version the test ran on", () => {
    const tests = bundledDeepTests();
    const rows = cleanVersionsFile({ tests: [current, { ...pending, id: "002-filesystem-mcp", tested_version: "2.5.0" }] });
    const out = applyVersions(tests, rows);
    expect(out.find((t) => t.id === "001-playwright-mcp")!.version).toMatchObject({ latest_version: "0.0.88", retest_pending: false });
    // stale row (tested 2.5.0, test is 2.6.0): ignored
    expect(out.find((t) => t.id === "002-filesystem-mcp")!.version).toBe(tests.find((t) => t.id === "002-filesystem-mcp")!.version);
    expect(applyVersions(tests, null)).toBe(tests);
  });

  it("reads version_watch from a snapshot record when it matches the tested version", () => {
    const base = { id: "009-x", title: "Deep Test #009: We Ran Every Tool in Foo MCP", url: "https://frontierbuilder.ai/deep-tests/009-x/", package: { name: "foo-mcp", version: "1.0.0" } };
    expect(cleanDeepTest({ ...base, version_watch: { ...pending, tested_version: "1.0.0" } })!.version).toMatchObject({ retest_pending: true, latest_version: "1.18.0" });
    expect(cleanDeepTest({ ...base, version_watch: pending })!.version).toBeNull();
    expect(cleanDeepTest(base)!.version).toBeNull();
  });

  it("output and text: pending says which version the findings are for", () => {
    const t = applyVersions(bundledDeepTests().filter((d) => d.id === "001-playwright-mcp"), cleanVersionsFile({ tests: [{ ...current, latest_version: "0.0.89", newer_since: "2026-12-30", retest_pending: true }] }));
    const out = deepTestOut(t[0]);
    expect(deepTestSchema.parse(out).version_check).toEqual({
      registry: "npm",
      tested_version: "0.0.88",
      latest_version: "0.0.89",
      newer_since: "2026-12-30",
      retest_pending: true,
      note: "tested 0.0.88, latest 0.0.89 on npm (since 2026-12-30), re-test pending",
    });
    const text = formatDeepTestAppendix(t);
    expect(text.split("\n")[1]).toBe("Version: tested 0.0.88, latest 0.0.89 on npm (since 2026-12-30), re-test pending. The findings below are for 0.0.88; 0.0.89 is not tested yet.");
    const cur = formatDeepTestAppendix(applyVersions(bundledDeepTests().filter((d) => d.id === "001-playwright-mcp"), cleanVersionsFile({ tests: [current] })));
    expect(cur.split("\n")[1]).toBe("Version: tested 0.0.88, still the latest on npm (checked daily).");
    expect(deepTestOut({ ...t[0], version: null }).version_check).toBeNull();
  });

  it("loadDeepTestVersions: null (fallback) on HTTP errors and bad bodies, never throws", async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const fetchMock = vi.fn(async (url: string) =>
      url.endsWith("/bad.json") ? new Response("{}", { status: 200 }) : url.endsWith("/ok.json") ? Response.json({ tests: [pending] }) : new Response("no", { status: 503 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    try {
      expect(await loadDeepTestVersions("https://v.test/503.json", 1)).toBeNull();
      expect(await loadDeepTestVersions("https://v.test/bad.json", 1)).toBeNull();
      expect((await loadDeepTestVersions("https://v.test/ok.json", 1))!.get("003-chrome-devtools-mcp")!.retest_pending).toBe(true);
      // memoised for the cache TTL
      await loadDeepTestVersions("https://v.test/ok.json", 2);
      expect(fetchMock.mock.calls.filter((c) => c[0] === "https://v.test/ok.json")).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
});

describe("check_tool / check_mcp_server show the live version check", () => {
  let client: Client;
  beforeAll(async () => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    const versions = {
      tests: [
        { id: "001-playwright-mcp", registry: "npm", tested_version: "0.0.88", latest_version: "0.0.90", newer_since: "2026-12-30", retest_pending: true },
        { id: "002-filesystem-mcp", registry: "npm", tested_version: "2.6.0", latest_version: "2.6.0", newer_since: null, retest_pending: false },
      ],
    };
    vi.stubGlobal("fetch", async (url: string) => (String(url) === "https://v.test/versions.json" ? Response.json(versions) : new Response("no", { status: 404 })));
    const [ct, st] = InMemoryTransport.createLinkedPair();
    const now = () => Date.parse("2026-12-30T12:00:00Z");
    await createServer("https://v.test/r.json", undefined, "https://v.test/s.json", "https://v.test/d.json", now, undefined, undefined, "https://v.test/versions.json").connect(st);
    client = new Client({ name: "deeptests-versions-test", version: "0.0.0" });
    await client.connect(ct);
  });
  afterAll(async () => {
    await client.close();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const call = async (name: string, args: Record<string, unknown>) => (await client.callTool({ name, arguments: args })) as any;

  it("check_mcp_server: re-test pending in text and structuredContent", async () => {
    const r = await call("check_mcp_server", { server: "@playwright/mcp" });
    const dt = r.structuredContent.deep_tests[0];
    expect(dt.version_check).toMatchObject({ tested_version: "0.0.88", latest_version: "0.0.90", retest_pending: true, newer_since: "2026-12-30" });
    expect(r.content[0].text).toContain("Version: tested 0.0.88, latest 0.0.90 on npm (since 2026-12-30), re-test pending.");
  });

  it("check_tool: current version says so; tests without a live row fall back to the bundled version_watch", async () => {
    const r = await call("check_tool", { name: "Filesystem MCP" });
    expect(r.structuredContent.deep_tests[0].version_check).toMatchObject({ latest_version: "2.6.0", retest_pending: false });
    expect(r.content[0].text).toContain("Version: tested 2.6.0, still the latest on npm (checked daily).");
    const c = await call("check_mcp_server", { server: "chrome-devtools-mcp" });
    const bundled = snapshot.deep_tests.find((t: any) => t.id === "003-chrome-devtools-mcp")?.version_watch;
    if (bundled && bundled.tested_version === snapshot.deep_tests.find((t: any) => t.id === "003-chrome-devtools-mcp")?.package.version) {
      expect(c.structuredContent.deep_tests[0].version_check).toMatchObject(bundled);
    } else {
      expect(c.structuredContent.deep_tests[0].version_check).toBeNull();
      expect(c.content[0].text).not.toContain("Version: ");
    }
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
    await createServer("http://127.0.0.1:9/r.json", { writeDataPoint: (p) => void points.push(p) }, "http://127.0.0.1:9/s.json", "http://127.0.0.1:9/d.json", now, undefined, undefined, "http://127.0.0.1:9/v.json").connect(st);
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
    expect(points.map((p) => p.blobs!.slice(0, 2))).toEqual([["check_mcp_server", "not_found"]]);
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
