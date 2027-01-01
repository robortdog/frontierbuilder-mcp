import { describe, expect, it } from "vitest";
import {
  applyResult,
  buildPackageFiles,
  commands,
  emptyState,
  fetchPackage,
  normalizeRepo,
  ownerChanges,
  packageOf,
  packageRefs,
  parseNpm,
  parsePypi,
  refreshOrder,
  syncState,
  type FetchResult,
  type PackageState,
  type Parsed,
} from "../src/packages.ts";
import type { RegistryEntry } from "../src/registry.ts";
import { MAX_OWNER_CHANGES, nameKeyPart, registryIdPart, releasesWithin } from "../../src/packages.ts";

const entry = (name: string, packages: unknown[], meta: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): RegistryEntry => ({
  server: { name, version: "1.0.0", packages, ...extra } as RegistryEntry["server"],
  _meta: { "io.modelcontextprotocol.registry/official": { status: "active", isLatest: true, ...meta } },
});

describe("registry package entries", () => {
  it("reads the current and the 2025 draft schema, public registries only", () => {
    expect(packageOf({ registryType: "npm", identifier: "@acme/mcp", version: "1.2.0", runtimeHint: "npx" })).toEqual({ type: "npm", name: "@acme/mcp", version: "1.2.0", runtimeHint: "npx" });
    expect(packageOf({ registry_name: "pypi", name: "acme-mcp", version: "0.1" })).toMatchObject({ type: "pypi", name: "acme-mcp" });
    expect(packageOf({ registryType: "npm", registryBaseUrl: "https://registry.npmjs.org", identifier: "x" })).not.toBeNull();
    expect(packageOf({ registryType: "npm", registryBaseUrl: "https://npm.internal.example", identifier: "x" })).toBeNull();
    expect(packageOf({ registryType: "pypi", registryBaseUrl: "https://test.pypi.org", identifier: "x" })).toBeNull();
    expect(packageOf({ registryType: "oci", identifier: "docker.io/acme/mcp" })).toBeNull();
    expect(packageOf({ registryType: "npm", identifier: "bad name" })).toBeNull();
    expect(packageOf(null)).toBeNull();
  });

  it("dedupes packages across servers, skips deleted and older versions", () => {
    const { servers, refs } = packageRefs([
      entry("io.github.a/one", [{ registryType: "npm", identifier: "shared-mcp", version: "2.0.0" }, { registryType: "oci", identifier: "x" }], {}, { repository: { url: "https://github.com/a/one.git" } }),
      entry("io.github.b/two", [{ registryType: "npm", identifier: "shared-mcp", version: "1.9.0" }]),
      entry("io.github.c/py", [{ registryType: "pypi", identifier: "Acme_MCP.Server" }]),
      entry("io.github.c/py", [{ registryType: "pypi", identifier: "old-name" }], { isLatest: false }),
      entry("io.github.d/gone", [{ registryType: "npm", identifier: "gone-mcp" }], { status: "deleted" }),
      entry("io.github.e/remote-only", []),
    ]);
    expect(servers).toBe(3);
    expect(refs.map((r) => r.key)).toEqual(["npm:shared-mcp", "pypi:acme-mcp-server"]);
    expect(refs[0]).toMatchObject({ registryIds: ["io.github.a/one", "io.github.b/two"], registryVersion: "2.0.0", registryRepo: "https://github.com/a/one" });
    expect(refs[1].name).toBe("Acme_MCP.Server");
  });

  it("derives install and run commands from the runtime hint", () => {
    expect(commands({ type: "npm", name: "@a/b" })).toEqual({ install: "npm install @a/b", run: "npx -y @a/b" });
    expect(commands({ type: "npm", name: "x", runtimeHint: "bunx" }).run).toBe("bunx x");
    expect(commands({ type: "pypi", name: "y" })).toEqual({ install: "pip install y", run: "uvx y" });
    expect(commands({ type: "pypi", name: "y", runtimeHint: "pipx" }).run).toBe("pipx run y");
    expect(commands({ type: "pypi", name: "y", runtimeHint: "docker" }).run).toBe("uvx y");
  });
});

describe("repository URLs", () => {
  it("normalises git forms", () => {
    expect(normalizeRepo("git+https://github.com/a/b.git")).toBe("https://github.com/a/b");
    expect(normalizeRepo({ type: "git", url: "git://github.com/a/b.git" })).toBe("https://github.com/a/b");
    expect(normalizeRepo("git@github.com:a/b.git")).toBe("https://github.com/a/b");
    expect(normalizeRepo("github:a/b")).toBe("https://github.com/a/b");
    expect(normalizeRepo("a/b")).toBe("https://github.com/a/b");
    expect(normalizeRepo("https://user:tok@gitlab.com/a/b?x=1#y")).toBe("https://gitlab.com/a/b");
    expect(normalizeRepo("file:///tmp/x")).toBeNull();
    expect(normalizeRepo("")).toBeNull();
    expect(normalizeRepo(undefined)).toBeNull();
  });
});

const npmDoc = {
  name: "@acme/mcp",
  "dist-tags": { latest: "1.2.0", next: "2.0.0-rc.1" },
  versions: {
    "1.0.0": {}, "1.1.0": {},
    "1.2.0": { _npmUser: { name: "GitHub Actions", email: "npm-oidc-no-reply@github.com", trustedPublisher: { id: "github" } }, deprecated: "use   @acme/mcp2", repository: { url: "git+https://github.com/acme/mcp.git" } },
    "2.0.0-rc.1": {},
  },
  time: { created: "2025-01-01T00:00:00.000Z", modified: "2026-12-30T00:00:00.000Z", "1.0.0": "2025-01-01T00:00:00.000Z", "1.1.0": "2026-11-01T10:00:00.000Z", "1.2.0": "2026-12-30T12:00:00.000Z", "2.0.0-rc.1": "2026-12-31T00:00:00.000Z", "0.9.0": "2024-12-01T00:00:00.000Z" },
  maintainers: [{ name: "zed", email: "z@example.com" }, { name: "amy", email: "a@example.com" }, "old <old@example.com>"],
  repository: { url: "https://github.com/acme/other" },
};

const pypiDoc = {
  info: { name: "acme-mcp", version: "0.3.0", project_urls: { Homepage: "https://acme.example", "Source Code": "https://github.com/acme/py-mcp" } },
  ownership: { organization: "acme", roles: [{ role: "Owner", user: "amy" }, { role: "Maintainer", user: "bob" }] },
  releases: {
    "0.1.0": [{ upload_time_iso_8601: "2026-01-05T00:00:00.000000Z" }],
    "0.2.0": [{ upload_time_iso_8601: "2026-12-02T00:00:00.000000Z", yanked: true }, { upload_time_iso_8601: "2026-12-01T00:00:00.000000Z" }],
    "0.2.1": [],
    "0.3.0": [{ upload_time_iso_8601: "2026-12-20T08:00:00.000000Z" }],
  },
  urls: [{ upload_time_iso_8601: "2026-12-20T08:00:00.000000Z" }],
};

describe("npm / PyPI parsing", () => {
  it("npm: latest dist-tag, version dates, usernames only (no emails), trusted publisher, deprecation", () => {
    const p = parseNpm(npmDoc, "2027-01-01");
    expect(p).toMatchObject({
      latestVersion: "1.2.0", latestPublished: "2026-12-30T12:00:00.000Z", firstPublished: "2025-01-01T00:00:00.000Z", versionCount: 4,
      maintainers: ["amy", "old", "zed"], publishedBy: "GitHub Actions", trustedPublisher: true, deprecated: "use @acme/mcp2",
      repo: "https://github.com/acme/mcp",
    });
    expect(JSON.stringify(p)).not.toContain("@example.com");
    expect(p.recent).toEqual(["2026-11-01T10:00:00.000Z", "2026-12-30T12:00:00.000Z", "2026-12-31T00:00:00.000Z"]);
    expect(releasesWithin(p.recent, "2027-01-01")).toBe(3);
  });

  it("npm: unpublished package", () => {
    const p = parseNpm({ name: "x", time: { created: "2025-01-01T00:00:00Z", unpublished: { time: "2026-01-01T00:00:00Z" } } }, "2027-01-01");
    expect(p).toMatchObject({ latestVersion: null, versionCount: 0, note: "all versions unpublished" });
  });

  it("PyPI: earliest file per version, ownership roles, organization, source URL", () => {
    const p = parsePypi(pypiDoc, "2027-01-01");
    expect(p).toMatchObject({
      latestVersion: "0.3.0", latestPublished: "2026-12-20T08:00:00.000Z", firstPublished: "2026-01-05T00:00:00.000Z", versionCount: 3,
      maintainers: ["amy (Owner)", "bob (Maintainer)"], organization: "acme", repo: "https://github.com/acme/py-mcp",
    });
    expect(releasesWithin(p.recent, "2027-01-01", 90)).toBe(2);
  });
});

const parsed = (o: Partial<Parsed> = {}): Parsed => ({ latestVersion: "1.0.0", latestPublished: null, firstPublished: null, versionCount: 1, recent: [], maintainers: ["amy"], publishedBy: "amy", trustedPublisher: false, repo: null, ...o });
const pending = (key = "npm:x"): PackageState => ({ key, type: key.startsWith("npm") ? "npm" : "pypi", name: key.split(":")[1], status: "pending", lastRead: null, lastChecked: null, trackedSince: "2026-12-30", ownerChanges: [] });

describe("conditional fetch", () => {
  const res = (status: number, body = "", headers: Record<string, string> = {}) => new Response(status === 304 ? null : body, { status, headers });
  it("sends If-None-Match / If-Modified-Since only when it holds parsed facts; 304 is not_modified", async () => {
    const seen: Record<string, string>[] = [];
    const f = (async (_u: string, init: RequestInit) => { seen.push(init.headers as Record<string, string>); return res(304); }) as unknown as typeof fetch;
    const r = await fetchPackage({ type: "npm", name: "@a/b" }, { etag: '"e1"', lastModified: "Fri, 25 Dec 2026 23:46:45 GMT", parsed: parsed() }, "2027-01-01", { fetch: f, userAgent: "ua" });
    expect(r).toEqual({ kind: "not_modified" });
    expect(seen[0]).toMatchObject({ "if-none-match": '"e1"', "if-modified-since": "Fri, 25 Dec 2026 23:46:45 GMT", "user-agent": "ua" });
    await fetchPackage({ type: "npm", name: "x" }, { etag: '"e1"' }, "2027-01-01", { fetch: f, userAgent: "ua" });
    expect(seen[1]["if-none-match"]).toBeUndefined();
  });

  it("builds the right API URL and keeps ETag / Last-Modified from a 200", async () => {
    const urls: string[] = [];
    const f = (async (u: string) => { urls.push(u); return res(200, JSON.stringify(u.includes("pypi") ? pypiDoc : npmDoc), { etag: '"e2"', "last-modified": "lm" }); }) as unknown as typeof fetch;
    const a = await fetchPackage({ type: "npm", name: "@acme/mcp" }, undefined, "2027-01-01", { fetch: f, userAgent: "ua" });
    const b = await fetchPackage({ type: "pypi", name: "acme-mcp" }, undefined, "2027-01-01", { fetch: f, userAgent: "ua" });
    expect(urls).toEqual(["https://registry.npmjs.org/@acme%2Fmcp", "https://pypi.org/pypi/acme-mcp/json"]);
    expect(a).toMatchObject({ kind: "ok", etag: '"e2"', lastModified: "lm", parsed: { latestVersion: "1.2.0" } });
    expect(b).toMatchObject({ kind: "ok", parsed: { latestVersion: "0.3.0" } });
  });

  it("maps 404, 429 (Retry-After, capped), 5xx, oversize, bad JSON and network errors", async () => {
    const one = (r: Response | Error) => fetchPackage({ type: "npm", name: "x" }, undefined, "2027-01-01", { userAgent: "ua", fetch: (async () => { if (r instanceof Error) throw r; return r; }) as unknown as typeof fetch });
    expect(await one(res(404))).toEqual({ kind: "not_found" });
    expect(await one(res(429, "", { "retry-after": "7" }))).toEqual({ kind: "rate_limited", retryAfterS: 7 });
    expect(await one(res(429, "", { "retry-after": "9999" }))).toEqual({ kind: "rate_limited", retryAfterS: 120 });
    expect(await one(res(503))).toEqual({ kind: "rate_limited", retryAfterS: 30 });
    expect(await one(res(500))).toEqual({ kind: "error", detail: "HTTP 500" });
    expect(await one(res(200, "{}", { "content-length": String(100 * 1024 * 1024) }))).toMatchObject({ kind: "error", detail: expect.stringContaining("too large") });
    expect(await one(res(200, "not json"))).toEqual({ kind: "error", detail: "invalid JSON" });
    expect(await one(new Error("ECONNRESET"))).toEqual({ kind: "error", detail: "ECONNRESET" });
  });
});

describe("state across runs", () => {
  it("records maintainer, publisher and organization changes between reads", () => {
    const a = parsed({ maintainers: ["amy", "bob"], publishedBy: "amy", organization: undefined });
    const b = parsed({ maintainers: ["amy", "eve"], publishedBy: "eve" });
    expect(ownerChanges(a, b, "2027-01-02", "2027-01-01")).toEqual([
      { seen: "2027-01-02", previous: "2027-01-01", field: "maintainers", added: ["eve"], removed: ["bob"] },
      { seen: "2027-01-02", previous: "2027-01-01", field: "publishedBy", from: "amy", to: "eve" },
    ]);
    expect(ownerChanges(parsed({ organization: null, publishedBy: undefined }), parsed({ organization: "acme", publishedBy: undefined }), "d2", "d1")).toEqual([
      { seen: "d2", previous: "d1", field: "organization", from: null, to: "acme" },
    ]);
    // An empty maintainer list (unpublished / broken read) is not reported as everyone being removed.
    expect(ownerChanges(a, parsed({ maintainers: [], publishedBy: "amy" }), "d2", "d1")).toEqual([]);
    expect(ownerChanges(a, a, "d2", "d1")).toEqual([]);
  });

  it("folds results: first read, 304, change, error keeps facts, 404, cap on changes", () => {
    let s = applyResult(pending(), { kind: "ok", parsed: parsed(), etag: '"1"' }, "2027-01-01");
    expect(s).toMatchObject({ status: "ok", lastRead: "2027-01-01", lastChecked: "2027-01-01", etag: '"1"', ownerChanges: [] });
    s = applyResult(s, { kind: "not_modified" }, "2027-01-02");
    expect(s).toMatchObject({ status: "ok", lastRead: "2027-01-02" });
    s = applyResult(s, { kind: "ok", parsed: parsed({ maintainers: ["amy", "eve"] }) }, "2027-01-03");
    expect(s.ownerChanges).toEqual([{ seen: "2027-01-03", previous: "2027-01-02", field: "maintainers", added: ["eve"] }]);
    s = applyResult(s, { kind: "error", detail: "timeout" }, "2027-01-04");
    expect(s).toMatchObject({ status: "ok", statusDetail: "timeout", lastRead: "2027-01-03", lastChecked: "2027-01-04", parsed: { maintainers: ["amy", "eve"] } });
    expect(applyResult(pending(), { kind: "error", detail: "timeout" }, "2027-01-04").status).toBe("error");
    expect(applyResult(s, { kind: "not_found" }, "2027-01-05")).toMatchObject({ status: "not_found", etag: undefined });
    for (let i = 0; i < MAX_OWNER_CHANGES + 5; i++) s = applyResult(s, { kind: "ok", parsed: parsed({ maintainers: ["amy", `u${i}`] }) }, `2027-02-${String(i + 1).padStart(2, "0")}`);
    expect(s.ownerChanges).toHaveLength(MAX_OWNER_CHANGES);
    expect(s.ownerChanges.at(-1)!.seen).toBe(`2027-02-${MAX_OWNER_CHANGES + 5}`);
  });

  it("resumes: never checked first, then least recently checked; packages no longer listed are dropped", () => {
    const st = emptyState();
    st.packages["npm:a"] = { ...pending("npm:a"), lastChecked: "2027-01-02", status: "ok" };
    st.packages["npm:b"] = { ...pending("npm:b"), lastChecked: "2027-01-01", status: "ok" };
    st.packages["npm:gone"] = { ...pending("npm:gone"), lastChecked: "2026-12-01" };
    const refs = ["npm:a", "npm:b", "npm:c"].map((key) => ({ key, type: "npm" as const, name: key.slice(4), registryIds: [`io.x/${key.slice(4)}`] }));
    const synced = syncState(st, refs, "2027-01-03");
    expect(Object.keys(synced.packages).sort()).toEqual(["npm:a", "npm:b", "npm:c"]);
    expect(synced.packages["npm:c"]).toMatchObject({ status: "pending", trackedSince: "2027-01-03" });
    expect(refreshOrder(synced).map((s) => s.key)).toEqual(["npm:c", "npm:b", "npm:a"]);
  });
});

describe("published files", () => {
  it("parts by registry ID, name table, counts, cadence counted to the run date", () => {
    const { servers, refs } = packageRefs([
      entry("io.github.a/one", [{ registryType: "npm", identifier: "@acme/mcp", version: "1.1.0", runtimeHint: "npx" }, { registryType: "pypi", identifier: "acme-mcp" }]),
      entry("io.github.b/two", [{ registryType: "npm", identifier: "@acme/mcp" }]),
      entry("io.github.c/new", [{ registryType: "npm", identifier: "never-read" }]),
    ]);
    const st = syncState(emptyState(), refs, "2026-12-30");
    const ok = (r: FetchResult, key: string, day: string) => { st.packages[key] = applyResult(st.packages[key], r, day); };
    ok({ kind: "ok", parsed: parseNpm(npmDoc, "2027-01-01") }, "npm:@acme/mcp", "2027-01-01");
    ok({ kind: "ok", parsed: parsePypi(pypiDoc, "2027-01-01") }, "pypi:acme-mcp", "2027-01-01");
    // 91 days later without a new release: the cadence recount drops the old ones (304, no refetch).
    const files = buildPackageFiles(refs, st, "2027-01-01", servers, "g", 8, 4);
    expect(files.manifest.counts).toEqual({ registryServers: 3, packages: 3, npm: 2, pypi: 1, ok: 2, notFound: 0, error: 1, neverRead: 1 });
    expect(files.manifest.parts).toEqual({ count: 8, path: "packages/part-{n}.json" });
    const inPart = (id: string) => files.parts[registryIdPart(id, 8)].servers[id];
    expect(inPart("io.github.a/one").map((p) => p.name)).toEqual(["@acme/mcp", "acme-mcp"]);
    expect(inPart("io.github.b/two")[0]).toMatchObject({
      registryType: "npm", registryIds: ["io.github.a/one", "io.github.b/two"], registryVersion: "1.1.0", latestVersion: "1.2.0", releases90d: 3,
      publishedBy: "GitHub Actions", trustedPublisher: true, install: "npm install @acme/mcp", run: "npx -y @acme/mcp",
      repository: { url: "https://github.com/acme/mcp", source: "npm" }, packageUrl: "https://www.npmjs.com/package/@acme/mcp", asOf: "2027-01-01",
    });
    expect(inPart("io.github.c/new")[0]).toMatchObject({ status: "error", statusDetail: "not read yet", latestVersion: null, releases90d: null, lastRead: null });
    const rows = files.names[nameKeyPart("ACME_MCP", 4)].rows;
    expect(rows).toContainEqual(["pypi", "acme-mcp", ["io.github.a/one"]]);
    const later = buildPackageFiles(refs, st, "2027-04-15", servers, "g", 8, 4);
    expect(later.all.find((p) => p.name === "@acme/mcp")!.releases90d).toBe(0);
  });
});
