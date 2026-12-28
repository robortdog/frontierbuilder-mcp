import { describe, expect, it } from "vitest";
import { latencySample, median, type ProbeResult } from "../src/probe.ts";
import { mergeDay, type DayRecord } from "../src/expand.ts";
import { buildServerIndex, type DailyIndex } from "../src/serverindex.ts";
import type { ServerRecord } from "../src/report.ts";
import { uptimeFrom, uptimeText, latencyText } from "../../src/servers.ts";
import { serverFactsOut } from "../../src/structured.ts";

const ok = (i: number, l: number, extra: Partial<ProbeResult> = {}): ProbeResult => ({ status: "ok", transport: "streamable-http", ms: i + l, initializeMs: i, toolsListMs: l, httpStatus: 200, ...extra });

describe("latency median", () => {
  it("median of odd/even/empty", () => {
    expect(median([300, 100, 200])).toBe(200);
    expect(median([100, 201])).toBe(151);
    expect(median([])).toBeUndefined();
  });
  it("takes 3 tries when the server answers", async () => {
    const seq = [ok(90, 40), ok(110, 60)];
    const s = await latencySample(ok(400, 80), async () => seq.shift()!, 2, 0);
    expect(s).toMatchObject({ tries: 3, initializeMs: 110, toolsListMs: 60, initializeTries: [400, 90, 110] });
  });
  it("no extra tries when the first probe did not answer", async () => {
    let calls = 0;
    const s = await latencySample({ status: "unreachable", transport: "sse", ms: 10_000 }, async () => { calls++; return ok(1, 1); }, 2, 0);
    expect(calls).toBe(0);
    expect(s.tries).toBe(1);
    expect(s.initializeMs).toBeUndefined();
  });
  it("stops on 429/503 and keeps what it has", async () => {
    let calls = 0;
    const s = await latencySample(ok(100, 50), async () => { calls++; return { status: "error", transport: "streamable-http", ms: 1, httpStatus: 429 }; }, 2, 0);
    expect(calls).toBe(1);
    expect(s).toMatchObject({ tries: 1, initializeMs: 100, toolsListMs: 50 });
  });
});

describe("7-day uptime", () => {
  const days = (xs: [string, boolean][]) => xs.map(([date, up]) => ({ date, up }));
  it("no percentage with fewer than 7 scanned days", () => {
    const u = uptimeFrom(days([["2026-12-28", true], ["2026-12-29", false]]), "2026-12-29")!;
    expect(u).toEqual({ from: "2026-12-23", to: "2026-12-29", daysScanned: 2, daysUp: 1, pct: null });
    expect(uptimeText(u)).toContain("1 of 2 scanned day(s); only 2 of 7 days scanned");
  });
  it("percentage over 7 days, ignores older days, last scan of a day wins", () => {
    const xs: [string, boolean][] = [["2026-12-20", false]];
    for (let d = 23; d <= 29; d++) xs.push([`2026-12-${d}`, d !== 25]);
    xs.push(["2026-12-25", true]); // a second run that day answered
    xs.push(["2026-12-26", false]);
    const u = uptimeFrom(days(xs), "2026-12-29")!;
    expect(u).toMatchObject({ daysScanned: 7, daysUp: 6, pct: 85.7 });
    expect(uptimeText(u)).toBe("85.7% (answered on 6 of 7 days, 2026-12-23 to 2026-12-29)");
  });
  it("undefined when nothing scanned in the window (never backfilled)", () => {
    expect(uptimeFrom(days([["2026-12-01", true]]), "2026-12-29")).toBeUndefined();
  });
});

describe("state and index carry latency tries and uptime", () => {
  const rec = (u: string, x: Partial<DayRecord>): DayRecord => ({ url: u, transport: "streamable-http", registryId: "com.example/r", name: "R", status: "ok", sha: "A", toolCount: 1, ...x });
  it("registry list: one day per scan, skipped/not_scanned not counted", () => {
    let s = mergeDay(null, [rec("https://r.example/mcp", { initializeMs: 100, toolsListMs: 50 })], "2026-12-28");
    s = mergeDay(s, [rec("https://r.example/mcp", { status: "unreachable", reason: "timeout" })], "2026-12-29");
    s = mergeDay(s, [rec("https://r.example/mcp", { status: "not_scanned" })], "2026-12-30");
    s = mergeDay(s, [rec("https://r.example/mcp", { status: "auth_required", httpStatus: 401 })], "2026-12-31");
    expect(s.servers["https://r.example/mcp"].days).toEqual([["2026-12-28", 1], ["2026-12-29", 0], ["2026-12-31", 1]]);
    const idx = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: () => [{ name: "t", inputSchema: { type: "object" } }], expanded: s, generated: "g" });
    const f = idx.servers[0];
    expect(f.uptime7d).toMatchObject({ daysScanned: 3, daysUp: 2, pct: null, to: "2026-12-31" });
    const out = serverFactsOut(f);
    expect(out.uptime_7d).toMatchObject({ days_scanned: 3, days_up: 2, pct: null });
    expect(out.http_status).toBe(401);
  });
  it("cohort: uptime from the daily index runs, latency tries passed through", () => {
    const base: ServerRecord = { name: "C", registryId: "com.example/c", version: "1", url: "https://c.example/mcp", transport: "streamable-http", alsoListedAs: [], status: "ok", ms: 1, flags: [] };
    const e = (status: string, x = {}) => ({ url: base.url, name: "C", registryId: base.registryId, transport: "streamable-http", status, ...x });
    const runs: DailyIndex[] = [];
    for (let d = 22; d <= 28; d++) runs.push({ run: `2026-12-${d}`, servers: { "https://c.example/mcp": e(d === 24 ? "unreachable" : "ok", { sha: "A", httpStatus: 200, initializeMs: 120, toolsListMs: 70, latencyTries: 3 }) } });
    const idx = buildServerIndex({ baselineDate: "2026-12-19", baseline: [base], runs, tools: () => [{ name: "t", inputSchema: { type: "object" } }], generated: "g" });
    const f = idx.servers[0];
    expect(f).toMatchObject({ latencyTries: 3, initializeMs: 120, toolsListMs: 70, uptime7d: { daysScanned: 7, daysUp: 6, pct: 85.7 } });
    expect(latencyText(f)).toBe("initialize 120 ms, tools/list 70 ms (median of 3 tries on 2026-12-28, from a GitHub Actions runner in one region; not your latency)");
    expect(serverFactsOut(f)).toMatchObject({ initialize_ms: 120, tools_list_ms: 70, latency_tries: 3, uptime_7d: { pct: 85.7 } });
  });
});
