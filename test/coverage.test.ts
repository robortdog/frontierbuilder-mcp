import { describe, expect, it } from "vitest";
import { checkMcpServerOut } from "../src/structured";
import { coverage, coverageText, formatServer, formatServerCheck, type ServerFacts, type ServersIndex } from "../src/servers";
import { formatVerifyNotTracked } from "../src/verify";

const f = (slug: string, o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug, name: slug, registryId: `com.example/${slug}`, url: `https://${slug}.example/mcp`, transport: "streamable-http", tracking: "daily",
  lastScanned: "2026-12-29", lastStatus: "ok", lastOk: "2026-12-29", auth: "none", authEvidence: "", toolCount: 1, writeTools: [],
  destructiveTools: [], suspiciousRules: [], recent: null, ...o,
});

// Mirrors the live layout: cohort (daily), sample scanned once, sample servers that joined the registry list, plus parts.
const split: ServersIndex = {
  generated: "g", latestRun: "r", latestScan: "2026-12-29", baselineScan: "2026-12-19", methodUrl: "m",
  servers: [
    f("c1", { scanList: "cohort", inSample: true, trackedSince: "2026-12-19" }),
    f("c2", { scanList: "cohort", inSample: true }),
    f("once", { scanList: "cohort", tracking: "once", inSample: true }),
    f("joined", { scanList: "registry", inSample: true, trackedSince: "2026-12-28" }),
  ],
  parts: { count: 128, path: "servers/part-{n}.json", total: 5986 }, lookup: "servers/lookup.json",
};

describe("coverage counts the part files, not only servers.json", () => {
  it("counts cohort, registry list and once-only sample", () => {
    expect(coverage(split)).toEqual({ total: 5990, cohortDaily: 2, registry: 5987, sampleOnce: 1 });
  });
  it("servers_tracked is the total", () => {
    expect(checkMcpServerOut("x", split, null, "live").servers_tracked).toBe(5990);
  });
  it("not-tracked replies state the total and describe the two scan lists", () => {
    const t = formatServerCheck("nope", split, null);
    expect(t).toMatch(/^"nope" is not tracked: it does not match any of the 5,990 MCP servers Frontier Builder has scanned \(remote servers listed in the official MCP Registry: a daily cohort of 2 from a fixed random sample taken 2026-12-19; 5,987 on a registry-wide daily scan that grows each run and does not yet cover the whole registry; 1 more from that sample, scanned once on 2026-12-19\)\./);
    expect(formatVerifyNotTracked("nope", coverageText(split), "2026-12-29", "m")).toContain("any of the 5,990 MCP servers");
  });
  it("an index without parts still reads correctly", () => {
    const { parts: _p, lookup: _l, ...plain } = split;
    expect(coverage(plain).total).toBe(4);
    expect(coverageText(plain)).not.toContain("undefined");
  });
});

describe("per-server tracking line", () => {
  it("names the scan list and its start date", () => {
    expect(formatServer(split.servers[0], "m")).toContain("Tracking: re-scanned daily in the fixed cohort since 2026-12-19");
    expect(formatServer(split.servers[3], "m")).toContain("Tracking: re-scanned daily on the registry-wide scan list since 2026-12-28");
    expect(formatServer(split.servers[2], "m")).toContain("Tracking: scanned once, on 2026-12-19");
  });
  it("cohort servers with history show latency and uptime", () => {
    const s = f("hist", { scanList: "cohort", initializeMs: 59, toolsListMs: 40, latencyTries: 3, uptime7d: { from: "2026-12-23", to: "2026-12-29", daysScanned: 4, daysUp: 4, pct: null } });
    const t = formatServer(s, "m");
    expect(t).toContain("Latency: initialize 59 ms, tools/list 40 ms (median of 3 tries");
    expect(t).toContain("Uptime, last 7 days: answered on 4 of 4 scanned day(s)");
  });
});
