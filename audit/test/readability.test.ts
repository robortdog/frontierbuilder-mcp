import { describe, expect, it } from "vitest";
import {
  appendTrend, checkHost, dayChecks, distinctOrigins, fileFacts, foldReadability, hostKey, listedServerCards, readabilityCounts, readabilityMarkdown,
  specVersionOf, trendRow, type Get, type HostCheck,
} from "../src/readability.ts";
import { runtimeTable } from "../src/expand.ts";

const catalog = JSON.stringify({
  specVersion: "1.0",
  host: { displayName: "Acme" },
  entries: [
    { identifier: "a", type: "mcp-server", url: "https://acme.example/.well-known/mcp/server-card.json" },
    { identifier: "b", type: "mcp-server", url: "/cards/b/server-card.json" },
    { identifier: "c", type: "a2a", url: "https://acme.example/agent.json" },
    { identifier: "d", type: "mcp-server", url: "http://insecure.example/server-card.json" },
  ],
});

const fake = (routes: Record<string, { status: number; body?: string; contentType?: string }>, calls: string[] = []): Get => async (url) => {
  calls.push(url);
  const r = routes[url];
  if (!r) return { status: 404 };
  return { status: r.status, body: r.body, contentType: r.contentType };
};

describe("readability parsing", () => {
  it("reads the spec version as published", () => {
    expect(specVersionOf({ specVersion: "1.0", version: "9" })).toBe("1.0");
    expect(specVersionOf({ $schema: "https://static.modelcontextprotocol.io/schemas/2025-12-11/server-card.schema.json" })).toContain("2025-12-11");
    expect(specVersionOf({ version: "2.0.0" })).toBeUndefined();
    expect(specVersionOf({ schemaVersion: 2 })).toBe("2");
    expect(specVersionOf({})).toBeUndefined();
  });
  it("lists https server-card URLs from catalog entries, resolved and deduped, at most 3", () => {
    expect(listedServerCards(JSON.parse(catalog), "https://acme.example/")).toEqual([
      "https://acme.example/.well-known/mcp/server-card.json",
      "https://acme.example/cards/b/server-card.json",
    ]);
    expect(listedServerCards({ entries: Array.from({ length: 9 }, (_, i) => ({ url: `https://x.example/${i}/server-card.json` })) }, "https://x.example/")).toHaveLength(3);
    expect(listedServerCards("nope", "https://x.example/")).toEqual([]);
  });
  it("records status, JSON validity, hash; llms.txt HTML pages are flagged", () => {
    const ok = fileFacts("u", { status: 200, body: catalog }, "aiCatalog").check;
    expect(ok).toMatchObject({ status: 200, json: true, specVersion: "1.0" });
    expect(ok.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(fileFacts("u", { status: 200, body: "<html>not json" }, "serverCard").check.json).toBe(false);
    expect(fileFacts("u", { status: 200, body: "[1,2]" }, "serverCard").check.json).toBe(false);
    expect(fileFacts("u", { status: 200, body: "<!DOCTYPE html><html>" }, "llmsTxt").check.html).toBe(true);
    expect(fileFacts("u", { status: 200, body: "# Acme\n\n> MCP" }, "llmsTxt").check.html).toBe(false);
    expect(fileFacts("u", { status: 404 }, "llmsTxt").check).toEqual({ url: "u", status: 404 });
    expect(fileFacts("u", { status: null, error: "timeout" }, "llmsTxt").check).toEqual({ url: "u", status: null, error: "timeout" });
  });
  it("host keys and distinct origins (one per host, minus hosts checked today)", () => {
    expect(hostKey("https://API.Example.com/mcp")).toBe("api.example.com");
    expect(hostKey("https://a.example:8443/mcp")).toBe("a.example:8443");
    expect(distinctOrigins(["https://a.example/mcp", "https://A.example/other", "https://b.example/x", "ftp://c.example/", "https://d.example/"], { checkedToday: new Set(["d.example"]) }).origins)
      .toEqual(["https://a.example", "https://b.example"]);
  });
  it("caps hosts per site, least recently checked first", () => {
    const urls = ["https://a.big.example/mcp", "https://b.big.example/mcp", "https://c.big.example/mcp", "https://solo.example/mcp"];
    const last: Record<string, string> = { "a.big.example": "2027-01-01", "c.big.example": "2026-12-30" };
    const r = distinctOrigins(urls, { lastChecked: (h) => last[h], siteOf: (u) => new URL(u).hostname.split(".").slice(-2).join("."), maxPerSite: 2 });
    expect(r.origins).toEqual(["https://b.big.example", "https://c.big.example", "https://solo.example"]);
    expect(r.deferred).toBe(1);
  });
});

describe("checkHost", () => {
  it("GETs each file once, then the listed cards other than the well-known one", async () => {
    const calls: string[] = [];
    const get = fake({
      "https://acme.example/.well-known/ai-catalog.json": { status: 200, body: catalog },
      "https://acme.example/.well-known/mcp/server-card.json": { status: 200, body: '{"$schema":"s","name":"acme"}' },
      "https://acme.example/cards/b/server-card.json": { status: 200, body: "{}" },
      "https://acme.example/llms.txt": { status: 200, body: "# Acme" },
    }, calls);
    const h = await checkHost("https://acme.example", "2027-01-02", { get });
    expect(calls).toEqual([
      "https://acme.example/.well-known/ai-catalog.json",
      "https://acme.example/.well-known/mcp/server-card.json",
      "https://acme.example/llms.txt",
      "https://acme.example/cards/b/server-card.json",
    ]);
    expect(h.host).toBe("acme.example");
    expect(h.files.serverCard?.specVersion).toBe("s");
    expect(h.listedCards?.map((c) => c.json)).toEqual([true]);
    expect(h.skipped).toBeUndefined();
  });
  it("stops at HTTP 429 / 503", async () => {
    const calls: string[] = [];
    const get = fake({ "https://slow.example/.well-known/ai-catalog.json": { status: 429 } }, calls);
    const h = await checkHost("https://slow.example", "2027-01-02", { get });
    expect(calls).toHaveLength(1);
    expect(h.skipped).toBe("HTTP 429");
    expect(Object.keys(h.files)).toEqual(["aiCatalog"]);
  });
  it("sends a listed card on another site through onSite", async () => {
    const cat = JSON.stringify({ specVersion: "1.0", entries: [{ url: "https://cards.other.example/server-card.json" }] });
    const sites: string[] = [];
    const get = fake({ "https://a.example/.well-known/ai-catalog.json": { status: 200, body: cat }, "https://cards.other.example/server-card.json": { status: 200, body: "{}" } });
    const h = await checkHost("https://a.example", "2027-01-02", { get, onSite: (u, fn) => { sites.push(u); return fn(); } });
    expect(sites).toEqual(["https://cards.other.example/server-card.json"]);
    expect(h.listedCards?.[0].status).toBe(200);
  });
});

const hc = (host: string, date: string, files: HostCheck["files"], o: Partial<HostCheck> = {}): HostCheck => ({ host, date, files, ...o });
const f = (status: number | null, body?: string, kind: "aiCatalog" | "serverCard" | "llmsTxt" = "llmsTxt") =>
  status === null ? { url: "u", status: null, error: "timeout" } : fileFacts("u", body === undefined ? { status } : { status, body }, kind).check;

describe("state, counts, trend", () => {
  it("keeps first-seen and last-changed dates", () => {
    let s = foldReadability(null, [hc("a.example", "2027-01-02", { llmsTxt: f(404) })], "2027-01-02");
    expect(s.hosts["a.example"].files.llmsTxt).toEqual({ url: "u", status: 404, lastChecked: "2027-01-02" });
    s = foldReadability(s, [hc("a.example", "2027-01-03", { llmsTxt: f(200, "# A") })], "2027-01-03");
    expect(s.hosts["a.example"].files.llmsTxt).toMatchObject({ status: 200, firstSeen: "2027-01-03", lastChanged: "2027-01-03" });
    s = foldReadability(s, [hc("a.example", "2027-01-04", { llmsTxt: f(200, "# A") })], "2027-01-04");
    expect(s.hosts["a.example"].files.llmsTxt).toMatchObject({ firstSeen: "2027-01-03", lastChanged: "2027-01-03", lastChecked: "2027-01-04" });
    // Timeout: no fact, previous facts kept.
    s = foldReadability(s, [hc("a.example", "2027-01-05", { llmsTxt: f(null) })], "2027-01-05");
    expect(s.hosts["a.example"].files.llmsTxt).toMatchObject({ status: null, hash: expect.any(String), lastChanged: "2027-01-03", lastChecked: "2027-01-05" });
    s = foldReadability(s, [hc("a.example", "2027-01-06", { llmsTxt: f(200, "# A v2") })], "2027-01-06");
    expect(s.hosts["a.example"].files.llmsTxt).toMatchObject({ firstSeen: "2027-01-03", lastChanged: "2027-01-06" });
    s = foldReadability(s, [hc("a.example", "2027-01-07", { llmsTxt: f(404) })], "2027-01-07");
    expect(s.hosts["a.example"].files.llmsTxt).toMatchObject({ status: 404, firstSeen: "2027-01-03", lastChanged: "2027-01-07" });
    expect(s.hosts["a.example"].files.llmsTxt?.hash).toBeUndefined();
  });
  it("counts hosts checked, present, valid vs invalid, spec versions, first seen today", () => {
    const d = "2027-01-02";
    const checks = [
      hc("a.example", d, { aiCatalog: f(200, catalog, "aiCatalog"), serverCard: f(200, "{}", "serverCard"), llmsTxt: f(200, "# A") }, { listedCards: [f(200, "{}", "serverCard")] }),
      hc("b.example", d, { aiCatalog: f(200, "<html>", "aiCatalog"), serverCard: f(404, undefined, "serverCard"), llmsTxt: f(200, "<!doctype html><html>") }),
      hc("c.example", d, { aiCatalog: f(null, undefined, "aiCatalog"), serverCard: f(null, undefined, "serverCard"), llmsTxt: f(null) }),
      hc("d.example", d, {}, { skipped: "time budget" }),
    ];
    const state = foldReadability(null, checks, d);
    const c = readabilityCounts(checks, d, state);
    expect(c.hostsChecked).toBe(3);
    expect(c.hostsSkipped).toBe(1);
    expect(c.hostsWithAny).toBe(1);
    expect(c.files.aiCatalog).toMatchObject({ answered: 2, present: 2, valid: 1, invalid: 1, withSpecVersion: 1, specVersions: { "1.0": 1 }, firstSeenToday: 2 });
    expect(c.files.serverCard).toMatchObject({ answered: 2, present: 1, valid: 1, invalid: 0 });
    expect(c.files.llmsTxt).toMatchObject({ answered: 2, present: 2, valid: 1, invalid: 1 });
    expect(c.catalogsListingCards).toBe(1);
    expect(c.listedCards.valid).toBe(1);
    const row = trendRow(c);
    expect(row).toMatchObject({ date: d, hostsChecked: 3, aiCatalog: 1, aiCatalogInvalid: 1, serverCard: 1, llmsTxt: 1, llmsTxtInvalid: 1, listedCards: 1 });
    expect(readabilityMarkdown(c)).toContain("registry.modelcontextprotocol.io");
  });
  it("a second run on the same day counts the first run's hosts too", () => {
    const d = "2027-01-02";
    const s1 = foldReadability(null, [hc("a.example", d, { llmsTxt: f(200, "# A") })], d);
    const second = [hc("b.example", d, { llmsTxt: f(404) })];
    const s2 = foldReadability(s1, second, d);
    const c = readabilityCounts(dayChecks(s1, second, d), d, s2);
    expect(c.hostsChecked).toBe(2);
    expect(c.files.llmsTxt).toMatchObject({ present: 1, valid: 1, firstSeenToday: 1 });
    expect(dayChecks(s1, second, "2027-01-03")).toHaveLength(1);
  });
  it("trend grows one row per day and replaces a same-day rerun", () => {
    const r = (date: string, n: number) => ({ date, hostsChecked: n, hostsWithAny: 0, aiCatalog: 0, aiCatalogInvalid: 0, serverCard: 0, serverCardInvalid: 0, llmsTxt: 0, llmsTxtInvalid: 0, listedCards: 0 });
    let t = appendTrend(null, r("2027-01-02", 5));
    t = appendTrend(t, r("2027-01-03", 6));
    t = appendTrend(t, r("2027-01-03", 7));
    expect(t.rows.map((x) => [x.date, x.hostsChecked])).toEqual([["2027-01-02", 5], ["2027-01-03", 7]]);
    expect(t.sources[0].url).toBe("https://registry.modelcontextprotocol.io");
  });
  it("runtime table shows the readability pass per shard", () => {
    const t = runtimeTable([{ shard: 0, shards: 1, planned: 3, scanned: 3, notScanned: 0, seconds: 20, counts: { ok: 3 }, readability: { hosts: 2, checked: 2, skipped: 0, seconds: 4 } }]);
    expect(t.split(/\r?\n/)[0]).toContain("| readability hosts | readability s |");
    expect(t.split(/\r?\n/)[2]).toMatch(/\| 2 \| 4 \|$/);
  });
});
