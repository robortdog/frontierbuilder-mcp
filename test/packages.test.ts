import { afterEach, describe, expect, it, vi } from "vitest";
import { lookupPackages, packagesUrlFor } from "../src/data";
import {
  cleanManifest,
  formatPackage,
  nameKeyPart,
  packageKey,
  packagePageUrl,
  packageQueryKeys,
  registryIdPart,
  releasesWithin,
  type PackageFacts,
  type PackagesManifest,
} from "../src/packages";
import { checkMcpServer, checkMcpServerOutputWithDeadlines } from "../src/server";
import type { ServerFacts, ServersIndex } from "../src/servers";

const srv: ServerFacts = {
  slug: "io-github-acme-notes", name: "Acme Notes", registryId: "io.github.acme/notes", url: "https://notes.acme.example/mcp", transport: "streamable-http",
  tracking: "daily", lastScanned: "2027-01-01", lastStatus: "ok", lastOk: "2027-01-01", auth: "none", authEvidence: "tools/list answered without credentials on 2027-01-01",
  toolCount: 1, writeTools: [], destructiveTools: [], suspiciousRules: [], recent: null,
};
const index: ServersIndex = { generated: "g", latestRun: "2027-01-01", latestScan: "2027-01-01", baselineScan: "2026-12-19", methodUrl: "https://frontierbuilder.ai/mcp/servers/#method", servers: [srv] };

const pkg = (o: Partial<PackageFacts>): PackageFacts => ({
  registryType: "npm", name: "@acme/notes-mcp", registryIds: ["io.github.acme/notes"], registryVersion: "1.1.0", status: "ok",
  latestVersion: "1.2.0", latestPublished: "2026-12-30T12:00:00.000Z", firstPublished: "2025-01-01T00:00:00.000Z", versionCount: 12, releases90d: 3,
  maintainers: ["amy", "eve"], publishedBy: "GitHub Actions", trustedPublisher: true,
  ownerChanges: [{ seen: "2027-01-01", previous: "2026-12-31", field: "maintainers", added: ["eve"] }],
  install: "npm install @acme/notes-mcp", run: "npx -y @acme/notes-mcp", repository: { url: "https://github.com/acme/notes", source: "mcp-registry" },
  packageUrl: packagePageUrl("npm", "@acme/notes-mcp"), lastRead: "2027-01-01", lastChecked: "2027-01-01", trackedSince: "2026-12-30", asOf: "2027-01-01", ...o,
});
const notes = pkg({});
const pyOnly = pkg({
  registryType: "pypi", name: "Weather_MCP", registryIds: ["io.github.wx/weather"], registryVersion: undefined, maintainers: ["wx (Owner)"], publishedBy: undefined,
  trustedPublisher: undefined, organization: null, ownerChanges: [], install: "pip install Weather_MCP", run: "uvx Weather_MCP", repository: null,
  packageUrl: packagePageUrl("pypi", "Weather_MCP"),
});

const P = 8, N = 4;
const manifest: PackagesManifest = {
  generated: "g", latestRun: "2027-01-01", methodUrl: "https://frontierbuilder.ai/mcp/servers/#packages", sources: [], cadenceDays: 90,
  counts: { registryServers: 2, packages: 2, npm: 1, pypi: 1, ok: 2, notFound: 0, error: 0, neverRead: 0 },
  parts: { count: P, path: "packages/part-{n}.json" }, names: { count: N, path: "packages/names-{n}.json" },
};

let n = 0;
function stub(opts: { manifest?: boolean } = {}) {
  const base = `http://pk-${++n}.test/latest/`;
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const u = String(input);
    calls.push(u);
    if (u === `${base}servers.json`) return new Response(JSON.stringify(index));
    if (u === `${base}packages.json`) return opts.manifest === false ? new Response("no", { status: 404 }) : new Response(JSON.stringify(manifest));
    let m = /packages\/part-(\d{3})\.json$/.exec(u);
    if (m) {
      const servers: Record<string, PackageFacts[]> = {};
      for (const p of [notes, pyOnly]) for (const id of p.registryIds) if (registryIdPart(id, P) === Number(m[1])) (servers[id] ??= []).push(p);
      return new Response(JSON.stringify({ part: Number(m[1]), latestRun: "2027-01-01", servers }));
    }
    m = /packages\/names-(\d{2})\.json$/.exec(u);
    if (m) {
      const rows = [notes, pyOnly].filter((p) => nameKeyPart(p.name, N) === Number(m![1])).map((p) => [p.registryType, p.name, p.registryIds]);
      return new Response(JSON.stringify({ part: Number(m[1]), rows }));
    }
    return new Response("missing", { status: 404 });
  });
  return { serversUrl: `${base}servers.json`, calls };
}
afterEach(() => vi.unstubAllGlobals());
const deps = (serversUrl: string) => ({ serversUrl, deadlinesUrl: "http://none.test/d.json", deepTests: () => [], deepTestVersionsUrl: "http://none.test/v.json" });

describe("package keys and helpers", () => {
  it("normalises names and recognises registry IDs / package names in a query", () => {
    expect(packageKey("pypi", "Weather_MCP.x")).toBe("pypi:weather-mcp-x");
    expect(packageKey("npm", "@a/B")).toBe("npm:@a/B");
    expect(packageQueryKeys("io.github.acme/notes")).toEqual({ registryId: "io.github.acme/notes", name: null });
    expect(packageQueryKeys("@acme/notes-mcp")).toEqual({ registryId: null, name: "@acme/notes-mcp" });
    expect(packageQueryKeys("weather_mcp")).toEqual({ registryId: null, name: "weather_mcp" });
    expect(packageQueryKeys("https://x.example/mcp")).toEqual({ registryId: null, name: null });
    expect(packageQueryKeys("acme notes")).toEqual({ registryId: null, name: null });
    expect(packagePageUrl("pypi", "Weather_MCP")).toBe("https://pypi.org/project/weather-mcp/");
    expect(packagesUrlFor("http://x.test/latest/servers.json")).toBe("http://x.test/latest/packages.json");
    expect(releasesWithin(["2026-10-04T00:00:00Z", "2026-10-03T00:00:00Z", "2027-01-01T23:00:00Z", "2027-01-02T00:00:00Z"], "2027-01-01")).toBe(2);
  });
  it("rejects unsafe manifest paths", () => {
    expect(cleanManifest(manifest)).not.toBeNull();
    expect(cleanManifest({ ...manifest, parts: { count: 8, path: "https://evil.example/{n}" } })).toBeNull();
    expect(cleanManifest({ ...manifest, names: { count: 4, path: "../x-{n}.json" } })).toBeNull();
    expect(cleanManifest(null)).toBeNull();
  });
  it("formats facts with sources and no scores", () => {
    const t = formatPackage(notes);
    expect(t).toContain("npm @acme/notes-mcp <https://www.npmjs.com/package/@acme/notes-mcp>");
    expect(t).toContain("Latest version 1.2.0, published 2026-12-30 (the MCP Registry entry names 1.1.0).");
    expect(t).toContain("Releases in the 90 days to 2027-01-01: 3");
    expect(t).toContain("maintainers added eve, seen 2027-01-01 (previous read 2026-12-31)");
    expect(t).toContain("published by GitHub Actions (trusted publishing)");
    expect(t).toContain("Install: npm install @acme/notes-mcp (run: npx -y @acme/notes-mcp)");
    expect(t).not.toMatch(/score|rating|safe to/i);
  });
});

describe("check_mcp_server packages", () => {
  it("attaches the matched server's packages (text + structured, valid against the output schema)", async () => {
    const { serversUrl } = stub();
    const r = await checkMcpServer("io.github.acme/notes", deps(serversUrl));
    expect(r.found).toBe(true);
    expect(r.structuredContent.packages).toHaveLength(1);
    expect(r.structuredContent.packages[0]).toMatchObject({ registry_type: "npm", name: "@acme/notes-mcp", latest_version: "1.2.0", releases_90d: 3, trusted_publisher: true, organization: null });
    expect(r.structuredContent.packages_data_date).toBe("2027-01-01");
    expect(r.structuredContent.packages_sources.map((s) => s.url)).toEqual(["https://registry.modelcontextprotocol.io", "https://registry.npmjs.org", "https://pypi.org"]);
    expect(checkMcpServerOutputWithDeadlines.safeParse(r.structuredContent).success).toBe(true);
    expect(r.text).toContain("Packages (npm / PyPI), as reported by the official MCP Registry and npm / PyPI (read 2027-01-01)");
    // Inserted before the footer.
    expect(r.text.indexOf("Packages (npm / PyPI)")).toBeLessThan(r.text.lastIndexOf("Scan date: "));
  });

  it("finds a package-only server by registry ID or by package name (not in the remote scan)", async () => {
    const { serversUrl } = stub();
    const byId = await checkMcpServer("io.github.wx/weather", deps(serversUrl));
    expect(byId.found).toBe(false);
    expect(byId.structuredContent.packages.map((p) => p.name)).toEqual(["Weather_MCP"]);
    expect(byId.text).toContain("PyPI Weather_MCP <https://pypi.org/project/weather-mcp/>");
    const byName = await checkMcpServer("weather-mcp", deps(serversUrl));
    expect(byName.structuredContent.packages.map((p) => p.registry_ids)).toEqual([["io.github.wx/weather"]]);
    expect(byName.structuredContent.packages[0]).toMatchObject({ published_by: null, trusted_publisher: null });
    expect(checkMcpServerOutputWithDeadlines.safeParse(byName.structuredContent).success).toBe(true);
  });

  it("no packages data yet (404): empty list, reply unchanged otherwise", async () => {
    const { serversUrl } = stub({ manifest: false });
    const r = await checkMcpServer("io.github.acme/notes", deps(serversUrl));
    expect(r.found).toBe(true);
    expect(r.structuredContent).toMatchObject({ packages: [], packages_data_date: null });
    expect(r.text).not.toContain("Packages (npm / PyPI)");
    expect(checkMcpServerOutputWithDeadlines.safeParse(r.structuredContent).success).toBe(true);
  });

  it("lookupPackages dedupes and survives a broken part", async () => {
    const { serversUrl } = stub();
    const url = packagesUrlFor(serversUrl);
    const a = await lookupPackages(url, ["io.github.acme/notes", "IO.GITHUB.ACME/NOTES"], "@acme/notes-mcp");
    expect(a.packages.map((p) => p.name)).toEqual(["@acme/notes-mcp"]);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) => (String(input).endsWith("packages.json") ? new Response(JSON.stringify(manifest)) : new Response("{bad", { status: 200 })));
    const b = await lookupPackages(`http://pk-broken.test/latest/packages.json`, ["io.github.acme/notes"], "x");
    expect(b.packages).toEqual([]);
  });
});
