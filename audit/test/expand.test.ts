import { describe, expect, it } from "vitest";
import type { McpTool } from "../src/checks.ts";
import type { ServerRecord } from "../src/report.ts";
import type { Target } from "../src/registry.ts";
import { describeAuth, parseWwwAuthenticate } from "../src/probe.ts";
import { buildServerIndex, type DailyIndex } from "../src/serverindex.ts";
import { cleanIndex } from "../../src/servers.ts";
import {
  authKind, authSchemeText, emptyScanList, growScanList, isOptedOut, mergeDay, parseOptOut, publishedAtByName,
  capPerSite, isTimeout, orderByLastScanned, rateKey, rateLimitedRecord, runtimeTable, SiteTimeouts, shardCount, shardOf, splitShards, type DayRecord,
} from "../src/expand.ts";

const target = (url: string, o: Partial<Target> = {}): Target => ({
  name: url, registryId: `com.example/${new URL(url).hostname}${new URL(url).pathname}`, version: "1", url, transport: "streamable-http",
  templated: false, declaresAuthHeader: false, alsoListedAs: [], ...o,
});

describe("parseWwwAuthenticate", () => {
  it("reads schemes and params, quoted or not, several challenges", () => {
    expect(parseWwwAuthenticate('Bearer realm="mcp", error="invalid_token", resource_metadata="https://x.example/.well-known/oauth-protected-resource/mcp", Basic realm=x')).toEqual([
      { scheme: "Bearer", params: { realm: "mcp", error: "invalid_token", resource_metadata: "https://x.example/.well-known/oauth-protected-resource/mcp" } },
      { scheme: "Basic", params: { realm: "x" } },
    ]);
  });
  it("handles bare schemes, escapes and token68", () => {
    expect(parseWwwAuthenticate("Bearer")).toEqual([{ scheme: "Bearer", params: {} }]);
    expect(parseWwwAuthenticate('Bearer realm="a \\"b\\""')[0].params.realm).toBe('a "b"');
    expect(parseWwwAuthenticate("Negotiate abc==, Bearer").map((c) => c.scheme)).toEqual(["Negotiate", "Bearer"]);
    expect(parseWwwAuthenticate("")).toEqual([]);
  });
});

describe("describeAuth (no metadata fetch)", () => {
  it("normalises schemes and keeps the advertised resource_metadata URL", async () => {
    const a = await describeAuth('bearer resource_metadata="https://x.example/.well-known/oauth-protected-resource", bearer', { timeoutMs: 1000 });
    expect(a).toEqual({ schemes: ["Bearer"], resourceMetadata: "https://x.example/.well-known/oauth-protected-resource" });
    expect(await describeAuth(undefined, { timeoutMs: 1000 })).toEqual({ schemes: [] });
  });
  it("words it without claiming OAuth unless the metadata names an authorization server", () => {
    expect(authSchemeText({ schemes: [] })).toBe("no scheme advertised");
    expect(authKind({ schemes: ["Bearer"], resourceMetadata: "https://x" })).toBe("unknown");
    expect(authKind({ schemes: ["Bearer"], authorizationServers: ["https://auth.x"] })).toBe("oauth");
    expect(authSchemeText({ schemes: ["Bearer"], authorizationServers: ["https://auth.x"] })).toBe("Bearer; OAuth protected-resource metadata lists https://auth.x");
    expect(authSchemeText({ schemes: ["Bearer"], resourceMetadata: "https://x", metadataError: "HTTP 404" })).toContain("not readable: HTTP 404");
  });
});

describe("opt-out", () => {
  const o = parseOptOut("# comment\nblocked.example\n*.wild.example\nhttps://one.example/mcp/ # trailing comment\nio.github.someone/server\n\n");
  it("matches hosts with subdomains, exact URLs and registry names", () => {
    expect(isOptedOut(o, { url: "https://blocked.example/mcp", registryId: "a/b" })).toBe(true);
    expect(isOptedOut(o, { url: "https://api.blocked.example/mcp", registryId: "a/b" })).toBe(true);
    expect(isOptedOut(o, { url: "https://notblocked.example/mcp", registryId: "a/b" })).toBe(false);
    expect(isOptedOut(o, { url: "https://x.wild.example/", registryId: "a/b" })).toBe(true);
    expect(isOptedOut(o, { url: "https://one.example/mcp", registryId: "a/b" })).toBe(true);
    expect(isOptedOut(o, { url: "https://one.example/other", registryId: "a/b" })).toBe(false);
    expect(isOptedOut(o, { url: "https://z.example/", registryId: "IO.GITHUB.SOMEONE/SERVER" })).toBe(true);
    expect(isOptedOut(o, { url: "https://z.example/", registryId: "x/y", alsoListedAs: ["io.github.someone/server"] })).toBe(true);
  });
});

describe("growScanList", () => {
  const targets = [
    target("https://a.example/mcp"), target("https://b.example/mcp"), target("https://c.example/mcp"),
    target("https://d.example/mcp"), target("https://{tenant}.t.example/mcp", { templated: true }),
    target("https://cohort.example/mcp"), target("https://blocked.example/mcp"),
  ];
  const publishedAt = new Map([
    [targets[0].registryId, "2026-12-01T00:00:00Z"], [targets[1].registryId, "2026-12-27T00:00:00Z"],
    [targets[2].registryId, "2026-12-15T00:00:00Z"],
  ]);
  const base = { targets, publishedAt, cohort: new Set(["https://cohort.example/mcp"]), optOut: parseOptOut("blocked.example") };

  it("adds up to `add` new servers, newest first, skipping cohort, templated and opted-out URLs", () => {
    const g = growScanList({ ...base, list: emptyScanList(), add: 2, run: "2026-12-28" });
    expect(g.added.map((e) => e.url)).toEqual(["https://b.example/mcp", "https://c.example/mcp"]);
    expect(g.eligible).toBe(4);
    expect(g.pending).toBe(2);
    expect(g.today.length).toBe(2);
  });
  it("keeps growing on later runs until everything is covered, without re-adding", () => {
    const g1 = growScanList({ ...base, list: emptyScanList(), add: 2, run: "2026-12-28" });
    const g2 = growScanList({ ...base, list: g1.list, add: 2, run: "2026-12-29" });
    expect(g2.added.map((e) => e.url)).toEqual(["https://a.example/mcp", "https://d.example/mcp"]);
    expect(g2.list.servers.length).toBe(4);
    expect(g2.pending).toBe(0);
    expect(g2.list.servers.find((s) => s.url === "https://b.example/mcp")?.added).toBe("2026-12-28");
    const g3 = growScanList({ ...base, list: g2.list, add: 2, run: "2026-12-30" });
    expect(g3.added).toEqual([]);
    expect(g3.today.length).toBe(4);
  });
  it("drops servers that opt out later, and leaves delisted ones off today's list", () => {
    const g1 = growScanList({ ...base, list: emptyScanList(), add: 10, run: "2026-12-28" });
    const g2 = growScanList({ ...base, targets: targets.filter((t) => !t.url.includes("a.example")), optOut: parseOptOut("blocked.example\nb.example"), list: g1.list, add: 10, run: "2026-12-29" });
    expect(g2.removedOptOut).toBe(1);
    expect(g2.list.servers.map((s) => s.url)).not.toContain("https://b.example/mcp");
    expect(g2.delisted).toBe(1);
    expect(g2.today.map((s) => s.url).sort()).toEqual(["https://c.example/mcp", "https://d.example/mcp"]);
  });
  it("reads publishedAt from the official registry metadata", () => {
    const m = publishedAtByName([{ server: { name: "x/y", version: "1" }, _meta: { "io.modelcontextprotocol.registry/official": { publishedAt: "2026-12-01T00:00:00Z" } } }]);
    expect(m.get("x/y")).toBe("2026-12-01T00:00:00Z");
  });
});

describe("sharding", () => {
  it("keeps every URL of one site in the same shard and is stable", () => {
    const urls = Array.from({ length: 200 }, (_, i) => ({ url: `https://h${i % 37}.example/mcp/${i}` }));
    const parts = splitShards(urls, 7);
    expect(parts.flat().length).toBe(200);
    for (const p of parts) for (const u of p) expect(shardOf(u.url, 7)).toBe(parts.indexOf(p));
    const byHost = new Map<string, Set<number>>();
    parts.forEach((p, i) => p.forEach((u) => { const h = new URL(u.url).hostname; byHost.set(h, (byHost.get(h) ?? new Set()).add(i)); }));
    for (const s of byHost.values()) expect(s.size).toBe(1);
    expect(shardOf("https://Same.example/a", 7)).toBe(shardOf("https://same.example/b", 7));
  });
  it("groups subdomains of one site, but not tenants of shared platforms", () => {
    expect(rateKey("https://cinc.usefulapi.io/mcp")).toBe("usefulapi.io");
    expect(rateKey("https://mcp.example.co.uk/x")).toBe("example.co.uk");
    expect(rateKey("https://a.b.workers.dev/mcp")).toBe("b.workers.dev");
    expect(rateKey("https://c.workers.dev/mcp")).toBe("c.workers.dev");
    expect(rateKey("https://svc-123.a.run.app/")).toBe("svc-123.a.run.app");
    expect(rateKey("https://1.2.3.4:8080/mcp")).toBe("1.2.3.4");
    expect(shardOf("https://cinc.usefulapi.io/mcp", 9)).toBe(shardOf("https://odoo.usefulapi.io/mcp", 9));
  });
  it("sizes shards", () => {
    expect(shardCount(0)).toBe(1);
    expect(shardCount(1500)).toBe(1);
    expect(shardCount(1501)).toBe(2);
    expect(shardCount(6000)).toBe(4);
    expect(shardCount(78_000)).toBe(52);
    expect(shardCount(100_000)).toBe(60);
    expect(shardCount(10, 4000, 20)).toBe(1);
  });
  it("caps one site per day, keeping order, and leaves other sites alone", () => {
    const items = [
      ...Array.from({ length: 5 }, (_, i) => ({ url: `https://t${i}.big.example/mcp` })),
      { url: "https://other.example/mcp" },
      ...Array.from({ length: 3 }, (_, i) => ({ url: `https://a.workers.dev/${i}` })),
      { url: "https://b.workers.dev/mcp" },
    ];
    const c = capPerSite(items, 2);
    expect(c.kept.map((x) => x.url)).toEqual([
      "https://t0.big.example/mcp", "https://t1.big.example/mcp", "https://other.example/mcp",
      "https://a.workers.dev/0", "https://a.workers.dev/1", "https://b.workers.dev/mcp",
    ]);
    expect(c.deferred).toBe(4);
    expect(c.sites).toEqual([["big.example", 3], ["a.workers.dev", 1]]);
    expect(capPerSite(items, 0).kept).toBe(items);
  });
  it("renders the runtime table", () => {
    const t = runtimeTable([{ shard: 1, shards: 2, planned: 5, scanned: 5, notScanned: 0, seconds: 9, counts: { ok: 3, auth_required: 2 } }, { shard: 0, shards: 2, planned: 4, scanned: 3, notScanned: 1, seconds: 12, counts: { ok: 3 } }]);
    expect(t.split("\n")[2]).toMatch(/^\| 0 \| 4 \| 3 \| 1 \| 12 \| 3 \| 0/);
    expect(t).toContain("2 shards, 8 servers scanned; slowest shard 12 s.");
  });
});

const day = (url: string, o: Partial<DayRecord>): DayRecord => ({ url, transport: "streamable-http", registryId: "com.example/x", name: "X", status: "ok", ...o });

describe("mergeDay", () => {
  it("records per-day facts and keeps one history point per change", () => {
    let s = mergeDay(null, [day("https://x.example/mcp", { sha: "A", toolCount: 2, httpStatus: 200, initializeMs: 120, toolsListMs: 80, serverVersion: "1" })], "2026-12-28");
    s = mergeDay(s, [day("https://x.example/mcp", { sha: "A", toolCount: 2, serverVersion: "1" })], "2026-12-29");
    s = mergeDay(s, [day("https://x.example/mcp", { sha: "B", toolCount: 3, serverVersion: "2" })], "2026-12-30");
    s = mergeDay(s, [day("https://x.example/mcp", { status: "unreachable", reason: "timeout" })], "2026-12-31");
    const e = s.servers["https://x.example/mcp"];
    expect(e.okHistory).toEqual([{ date: "2026-12-28", sha: "A", version: "1" }, { date: "2026-12-30", sha: "B", version: "2" }]);
    expect(e).toMatchObject({ firstScanned: "2026-12-28", lastScanned: "2026-12-31", status: "unreachable", lastOk: "2026-12-30", toolCount: 3, reason: "timeout" });
    expect(e.httpStatus).toBeUndefined();
  });
  it("orders the day's list least recently scanned first", () => {
    const st = mergeDay(null, [day("https://a.example/", {}), day("https://b.example/", {})], "2026-12-28");
    const st2 = mergeDay(st, [day("https://a.example/", {})], "2026-12-29");
    expect(orderByLastScanned([{ url: "https://a.example/" }, { url: "https://b.example/" }, { url: "https://c.example/" }], st2).map((x) => x.url))
      .toEqual(["https://c.example/", "https://b.example/", "https://a.example/"]);
  });
  it("records the refusal and the advertised scheme, and ignores servers not scanned today", () => {
    const s0 = mergeDay(null, [day("https://y.example/mcp", { status: "auth_required", httpStatus: 401, auth: { schemes: ["Bearer"] } })], "2026-12-28");
    const s1 = mergeDay(s0, [day("https://y.example/mcp", { status: "not_scanned" })], "2026-12-29");
    expect(s1.servers["https://y.example/mcp"]).toMatchObject({ status: "auth_required", httpStatus: 401, lastScanned: "2026-12-28", lastOk: null, auth: { schemes: ["Bearer"] } });
    expect(s1.run).toBe("2026-12-29");
  });
  it("counts a payment offer as an answered day and keeps what it offered and the transport that answered", () => {
    let s = mergeDay(null, [day("https://pay.example/mcp", { status: "payment_required", httpStatus: 402, reason: "initialize: HTTP 402 (x402) {}", payment: { scheme: "x402" } })], "2026-12-31");
    s = mergeDay(s, [day("https://pay.example/mcp", { status: "payment_required", httpStatus: 402, payment: { scheme: "x402" }, answeredTransport: "sse" })], "2027-01-01");
    expect(s.servers["https://pay.example/mcp"]).toMatchObject({ status: "payment_required", payment: { scheme: "x402" }, answeredTransport: "sse", lastOk: null, days: [["2026-12-31", 1], ["2027-01-01", 1]] });
  });
  it("leaves a 402 payment offer alone in rateLimitedRecord, and the runtime table has a payment_required column", () => {
    const r = day("https://pay.example/mcp", { status: "payment_required", httpStatus: 402 });
    expect(rateLimitedRecord(r)).toBe(r);
    const t = runtimeTable([{ shard: 0, shards: 1, planned: 3, scanned: 3, notScanned: 0, seconds: 1, counts: { ok: 1, payment_required: 2 } }]);
    const lines = t.split(/\r?\n/);
    expect(lines[0]).toContain("| auth_required | payment_required |");
    expect(lines[2]).toMatch(/^\| 0 \| 3 \| 3 \| 0 \| 1 \| 1 \| 0 \| 2 \|/);
  });
});

describe("buildServerIndex with the registry-wide list", () => {
  const tool = (name: string): McpTool => ({ name, description: `Tool ${name}.`, inputSchema: { type: "object" } });
  const objects: Record<string, McpTool[]> = { A: [tool("get_a"), tool("delete_a")], B: [tool("get_a")], C: [tool("x")] };
  const cohortRec: ServerRecord = { name: "Cohort", registryId: "com.example/cohort", version: "1", url: "https://cohort.example/mcp", transport: "streamable-http", alsoListedAs: [], status: "ok", ms: 1, flags: [] };
  const onceRec: ServerRecord = { name: "Once", registryId: "com.example/once", version: "1", url: "https://once.example/mcp", transport: "streamable-http", alsoListedAs: [], status: "auth_required", reason: "initialize: HTTP 401", ms: 1, flags: [] };
  const runs: DailyIndex[] = [{ run: "2026-12-28", servers: { "https://cohort.example/mcp": { url: cohortRec.url, name: "Cohort", registryId: cohortRec.registryId, transport: "streamable-http", status: "ok", sha: "C", toolCount: 1, httpStatus: 200, initializeMs: 50, toolsListMs: 40 } } }];
  let st = mergeDay(null, [
    day("https://new.example/mcp", { registryId: "com.example/new", name: "New", sha: "A", toolCount: 2, httpStatus: 200, initializeMs: 100, toolsListMs: 90, serverVersion: "1" }),
    day("https://once.example/mcp", { registryId: "com.example/once", name: "Once", status: "auth_required", httpStatus: 401, reason: "initialize: HTTP 401 + WWW-Authenticate", auth: { schemes: ["Bearer"], resourceMetadata: "https://once.example/.well-known/oauth-protected-resource", authorizationServers: ["https://auth.once.example"] } }),
    day("https://cohort.example/mcp", { registryId: "com.example/cohort", sha: "C" }),
  ], "2026-12-20");
  st = mergeDay(st, [day("https://new.example/mcp", { registryId: "com.example/new", name: "New", sha: "B", toolCount: 1, serverVersion: "2" })], "2026-12-28");
  const idx = buildServerIndex({ baselineDate: "2026-12-19", baseline: [cohortRec, onceRec], runs, tools: (h) => objects[h], expanded: st, generated: "g" });
  const by = (u: string) => idx.servers.filter((s) => s.url === u);

  it("appends registry servers with the daily facts and keeps every page unique", () => {
    expect(idx.servers.length).toBe(3);
    expect(new Set(idx.servers.map((s) => s.slug)).size).toBe(3);
    const n = by("https://new.example/mcp")[0];
    expect(n).toMatchObject({
      tracking: "daily", scanList: "registry", trackedSince: "2026-12-20", lastStatus: "ok", lastOk: "2026-12-28", auth: "none",
      toolCount: 1, snapshot: "full", toolsSha: "B", toolNames: ["get_a"], reachable: true, serverVersion: "2",
    });
    expect(n.recent).toMatchObject({ from: "2026-12-20", to: "2026-12-28", removed: ["delete_a"], versionChanged: true });
  });
  it("replaces a once-scanned baseline server by its daily entry, with the advertised auth", () => {
    const o = by("https://once.example/mcp");
    expect(o.length).toBe(1);
    expect(o[0]).toMatchObject({ slug: "com-example-once", scanList: "registry", inSample: true, lastStatus: "auth_required", httpStatus: 401, auth: "oauth", toolCount: null });
    expect(by("https://new.example/mcp")[0].inSample).toBeUndefined();
    expect(o[0].authScheme).toBe("Bearer; OAuth protected-resource metadata lists https://auth.once.example");
    expect(o[0].authEvidence).toContain("no credentials were tried");
  });
  it("keeps cohort entries as they were, plus the new optional fields", () => {
    const c = by("https://cohort.example/mcp");
    expect(c.length).toBe(1);
    expect(c[0]).toMatchObject({ scanList: "cohort", tracking: "daily", httpStatus: 200, initializeMs: 50, toolsListMs: 40, reachable: true, toolsSha: "C" });
  });
  it("still passes the Worker's validator", () => {
    expect(cleanIndex(JSON.parse(JSON.stringify(idx)))?.servers.length).toBe(3);
  });
  it("carries payment_required, the payment scheme and the answering transport into servers.json", () => {
    const s2 = mergeDay(null, [
      day("https://pay.example/mcp", { registryId: "com.example/pay", name: "Pay", status: "payment_required", httpStatus: 402, reason: "initialize: HTTP 402 (x402) {}", payment: { scheme: "x402" } }),
      day("https://fb.example/sse", { registryId: "com.example/fb", name: "Fb", transport: "sse", sha: "C", toolCount: 1, httpStatus: 200, answeredTransport: "streamable-http" }),
    ], "2027-01-01");
    const i2 = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: (h) => objects[h], expanded: s2, generated: "g" });
    const pay = i2.servers.find((s) => s.url === "https://pay.example/mcp")!;
    expect(pay).toMatchObject({ lastStatus: "payment_required", httpStatus: 402, paymentScheme: "x402", reachable: true, auth: "unknown", toolCount: null });
    expect(pay.authEvidence).toContain("payment offer (HTTP 402) on 2027-01-01");
    expect(pay.uptime7d).toMatchObject({ daysScanned: 1, daysUp: 1 });
    expect(i2.servers.find((s) => s.url === "https://fb.example/sse")).toMatchObject({ transport: "sse", answeredTransport: "streamable-http", lastStatus: "ok" });
    expect(cleanIndex(JSON.parse(JSON.stringify(i2)))?.servers.length).toBe(2);
  });
});

describe("splitIndex (servers.json split layout)", async () => {
  const { splitIndex } = await import("../src/serverindex.ts");
  const { partOf, cleanIndex: clean } = await import("../../src/servers.ts");
  const f = (slug: string, url: string, scanList?: "cohort" | "registry") => ({
    slug, name: slug, registryId: `com.example/${slug}`, url, transport: "streamable-http", tracking: "daily" as const, lastScanned: "2026-12-29",
    lastStatus: "ok" as const, lastOk: "2026-12-29", auth: "none" as const, authEvidence: "", toolCount: 1, writeTools: [], destructiveTools: [],
    suspiciousRules: [], recent: null, ...(scanList ? { scanList } : {}),
  });
  const idx = { generated: "g", latestRun: "r", latestScan: "2026-12-29", baselineScan: "2026-12-19", methodUrl: "m", servers: [
    f("old", "https://old.example/mcp"), f("cohort", "https://cohort.example/mcp", "cohort"),
    { ...f("sampled", "https://sampled.example/mcp", "registry"), inSample: true }, f("r1", "https://www.r1.example/mcp", "registry"), f("r2", "https://r2.example/a", "registry"), f("r3", "https://r2.example/b", "registry"),
  ] };
  const sp = splitIndex(idx, 16);
  it("keeps cohort and baseline entries in servers.json and adds the manifest", () => {
    expect(sp.index.servers.map((s) => s.slug)).toEqual(["old", "cohort", "sampled"]);
    expect(sp.index.parts).toEqual({ count: 16, path: "servers/part-{n}.json", total: 3 });
    expect(sp.index.lookup).toBe("servers/lookup.json");
    expect(clean(JSON.parse(JSON.stringify(sp.index)))?.parts?.count).toBe(16);
  });
  it("splits the name table into lookupParts files with the same rows", () => {
    expect(sp.index.lookupParts).toEqual({ count: 16, path: "servers/lookup-{n}.json", total: 3 });
    expect(sp.lookupParts.length).toBe(16);
    expect(sp.lookupParts.flatMap((l) => l.rows).sort()).toEqual([...sp.lookup.rows].sort());
    expect(clean(JSON.parse(JSON.stringify(sp.index)))?.lookupParts?.count).toBe(16);
  });
  it("puts every registry server in the part of its host, and lists it in the name table", () => {
    expect(sp.parts.length).toBe(16);
    expect(sp.parts.flatMap((p) => p.servers).length).toBe(3);
    for (const p of sp.parts) for (const s of p.servers) expect(partOf(s.url, 16)).toBe(p.part);
    expect(partOf("https://r2.example/a", 16)).toBe(partOf("r2.example", 16));
    expect(partOf("https://www.r1.example/mcp", 16)).toBe(partOf("https://r1.example", 16));
    expect(sp.lookup.rows).toContainEqual(["r1", "com.example/r1", "r1.example"]);
  });
  it("ignores a manifest that points outside the data directory", () => {
    const bad = (path: string, lookup = "servers/lookup.json") => clean({ ...JSON.parse(JSON.stringify(sp.index)), parts: { count: 16, path, total: 3 }, lookup });
    expect(bad("https://evil.example/{n}.json")?.parts).toBeUndefined();
    expect(bad("../x/{n}.json")?.parts).toBeUndefined();
    expect(bad("/abs/{n}.json")?.parts).toBeUndefined();
    expect(bad("servers/part.json")?.parts).toBeUndefined();
    expect(bad("servers/part-{n}.json", "https://evil.example/l.json")?.lookup).toBeUndefined();
  });
});

describe("dead sites and rate limits (2027-01-01)", () => {
  it("isTimeout: only network timeouts", () => {
    expect(isTimeout({ status: "unreachable", reason: "timeout" })).toBe(true);
    expect(isTimeout({ status: "unreachable", reason: "ETIMEDOUT" })).toBe(true);
    expect(isTimeout({ status: "unreachable", reason: "UND_ERR_CONNECT_TIMEOUT" })).toBe(true);
    expect(isTimeout({ status: "unreachable", reason: "dns: ENOTFOUND" })).toBe(false);
    expect(isTimeout({ status: "error", reason: "timeout" })).toBe(false);
  });
  it("SiteTimeouts: no retry after 3 timeouts in a row on one site, reset by an answer, per site", () => {
    const t = new SiteTimeouts(3);
    for (let i = 0; i < 2; i++) t.record("dead.example", true);
    expect(t.retries("dead.example", 1)).toBe(1);
    t.record("dead.example", true);
    expect(t.retries("dead.example", 1)).toBe(0);
    expect(t.retries("other.example", 1)).toBe(1);
    t.record("dead.example", false);
    expect(t.retries("dead.example", 1)).toBe(1);
  });
  it("rateLimitedRecord: HTTP 429 becomes not_scanned, so mergeDay keeps the previous facts", () => {
    const base = { url: "https://a.example/mcp", transport: "streamable-http", registryId: "x/a", name: "a" };
    const r429: DayRecord = { ...base, status: "error", reason: "initialize: HTTP 429 slow down", httpStatus: 429, ms: 20 };
    const out = rateLimitedRecord(r429);
    expect(out.status).toBe("not_scanned");
    expect(out.reason).toMatch(/^rate limited: /);
    expect(rateLimitedRecord({ ...base, status: "error", httpStatus: 503 }).status).toBe("error");
    expect(rateLimitedRecord({ ...base, status: "ok", httpStatus: 200 }).status).toBe("ok");
    const prev = mergeDay(null, [{ ...base, status: "ok", sha: "s1", toolCount: 2 }], "2026-12-30");
    const next = mergeDay(prev, [out], "2026-12-31");
    expect(next.servers[Object.keys(next.servers)[0]]).toMatchObject({ status: "ok", lastScanned: "2026-12-30", lastOk: "2026-12-30" });
  });
});
