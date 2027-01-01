import { spawn } from "node:child_process";
import { createServer, type Server } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs without types (the action has no build step)
import * as A from "../action/check.mjs";

const base = {
  slug: "x", name: "X", registry_id: "io.example/x", url: "https://x.example.com/mcp", transport: "streamable-http",
  last_scanned: "2027-01-10", last_status: "ok", last_status_detail: null, last_ok: "2027-01-10", auth_seen: "oauth",
  server_version: "1.0.0", tool_count: 3, write_tools: ["create_x", "delete_x"], destructive_tools: ["delete_x"],
  suspicious_rules: [], recent_changes: null, last_tool_change: null, page_url: null, payment_scheme: null, description_safety: null,
};
const reply = (over: Record<string, unknown> = {}) => ({ found: true, match_confidence: 1, data_date: "2027-01-10", server: { ...base, ...over } });
const rules = (r: Record<string, unknown>, ids: string[], ctx = {}) => A.evaluate(r, ids, ctx).map((h: { rule: string }) => h.rule);

describe("action rules: facts behind each rule", () => {
  it("new-write-tools / new-delete-tools compare with the pinned state, honouring ignore-tools", () => {
    const pin = { pinned_at: "2027-01-01", server_version: "1.0.0", tool_count: 2, write_tools: ["create_x"], destructive_tools: [] };
    const hits = A.evaluate(reply(), ["new-write-tools", "new-delete-tools"], { pin });
    expect(hits.map((h: { rule: string }) => h.rule)).toEqual(["new-write-tools", "new-delete-tools"]);
    expect(hits[0].fact).toContain("delete_x");
    expect(hits[0].fact).toContain("2027-01-01");
    expect(rules(reply(), ["new-write-tools", "new-delete-tools"], { pin, ignoreTools: ["delete_*"] })).toEqual([]);
    // No pin: falls back to tools added in the last ~7-day window after pinned-date.
    const rc = { from: "2027-01-03", to: "2027-01-10", added: ["delete_x"], removed: [], version_from: "1.0.0", version_to: "1.0.0", version_changed: false };
    expect(rules(reply({ recent_changes: rc }), ["new-write-tools"], { pinnedDate: "2027-01-05" })).toEqual(["new-write-tools"]);
    expect(rules(reply({ recent_changes: rc }), ["new-write-tools"], { pinnedDate: "2027-01-10" })).toEqual([]);
    expect(rules(reply(), ["new-write-tools"], {})).toEqual([]);
    // A pin taken while tools were never seen is not a baseline.
    expect(rules(reply(), ["new-write-tools"], { pin: { pinned_at: "2027-01-01", tool_count: null, write_tools: [], destructive_tools: [] } })).toEqual([]);
  });

  it("tools-changed-no-version-bump: pinned state or the recent-changes window", () => {
    const pin = { pinned_at: "2027-01-01", server_version: "1.0.0", tool_count: 2, write_tools: ["create_x", "delete_x"], destructive_tools: ["delete_x"], last_tool_change: null };
    const [h] = A.evaluate(reply(), ["tools-changed-no-version-bump"], { pin });
    expect(h.fact).toBe("tool count 2 -> 3 since pin 2027-01-01, server version still 1.0.0");
    expect(rules(reply({ server_version: "1.1.0" }), ["tools-changed-no-version-bump"], { pin })).toEqual([]);
    expect(rules(reply(), ["tools-changed-no-version-bump"], { pin: { ...pin, tool_count: 3 } })).toEqual([]);
    expect(rules(reply({ last_tool_change: "2027-01-08" }), ["tools-changed-no-version-bump"], { pin: { ...pin, tool_count: 3 } })).toEqual(["tools-changed-no-version-bump"]);
    const rc = { from: "2027-01-03", to: "2027-01-10", added: ["n"], removed: [], version_from: "1.0.0", version_to: "1.0.0", version_changed: false };
    expect(rules(reply({ recent_changes: rc }), ["tools-changed-no-version-bump"])).toEqual(["tools-changed-no-version-bump"]);
    expect(rules(reply({ recent_changes: { ...rc, version_to: "2.0.0", version_changed: true } }), ["tools-changed-no-version-bump"])).toEqual([]);
  });

  it("status rules: needs-auth, down, payment-required", () => {
    const all = ["needs-auth", "down", "payment-required"];
    expect(rules(reply({ last_status: "auth_required" }), all)).toEqual(["needs-auth"]);
    expect(rules(reply({ last_status: "unreachable" }), all)).toEqual(["down"]);
    expect(rules(reply({ last_status: "error" }), all)).toEqual(["down"]);
    const [p] = A.evaluate(reply({ last_status: "payment_required", payment_scheme: "x402" }), all);
    expect(p).toEqual({ rule: "payment-required", fact: "HTTP 402 payment offer on 2027-01-10 (x402); nothing was paid" });
    expect(rules(reply(), all)).toEqual([]);
  });

  it("description flags split into injection-style and priority-claim; ignore-tools drops tool hits but not instructions", () => {
    const hit = (rule: string, tool: string | null) => ({ rule, rule_set: "instruction_like", severity: null, tool, where: "description", excerpt: "", first_seen: "2027-01-01" });
    const ds = { ruleset_date: "2027-01-01", tools_checked: "2027-01-10", instructions_checked: null, hit_count: 3, rules: [], hits: [hit("always_call_this_tool", "search"), hit("hidden_instruction_tag", "search"), hit("role_override", null)] };
    const r = reply({ description_safety: ds });
    const hits = A.evaluate(r, ["injection-flag", "priority-claim-flag"]);
    expect(hits.map((h: { rule: string }) => h.rule)).toEqual(["priority-claim-flag", "injection-flag"]);
    expect(hits[1].fact).toBe("injection-style text rule(s): hidden_instruction_tag (search), role_override (server instructions)");
    expect(rules(r, ["injection-flag", "priority-claim-flag"], { ignoreTools: ["search"] })).toEqual(["injection-flag"]);
    // Older replies without description_safety: suspicious_rules.
    expect(rules(reply({ suspicious_rules: ["cross_tool_override"] }), ["injection-flag", "priority-claim-flag"])).toEqual(["priority-claim-flag"]);
  });

  it("keeps the PR 65 conditions and violations() helper", () => {
    expect(A.violations(reply({ auth_seen: "none" }), ["no-auth", "write-tools", "delete-tools"], "")).toHaveLength(3);
    expect(A.violations({ found: false, server: null }, ["not-tracked", "down"], "")).toHaveLength(1);
  });
});

describe("action rules: levels, allow-list, decision", () => {
  it("defaults warn only; inputs win over the file; fail beats warn; off and none", () => {
    const d = A.resolveLevels({});
    expect(Object.values(d).every((v) => v === "warn")).toBe(true);
    expect(Object.keys(d).sort()).toEqual([...A.DEFAULT_WARN].sort());
    expect(A.resolveLevels({ input: { "warn-on": "none" } })).toEqual({});
    expect(A.resolveLevels({ file: { "warn-on": ["down"], "fail-on": ["payment-required"] } })).toEqual({ down: "warn", "payment-required": "fail" });
    expect(A.resolveLevels({ file: { "warn-on": ["down"] }, input: { "warn-on": "needs-auth", "fail-on": "down" } })).toEqual({ "needs-auth": "warn", down: "fail" });
    const off = A.resolveLevels({ file: { rules: { "injection-flag": "fail", down: "off" } } });
    expect(off["injection-flag"]).toBe("fail");
    expect(off.down).toBeUndefined();
    expect(() => A.resolveLevels({ input: { "fail-on": "typo" } })).toThrow(/unknown rule/);
    expect(() => A.resolveLevels({ file: { rules: { down: "block" } } })).toThrow(/fail, warn or off/);
  });

  it("decides fail > warn > allow per server", () => {
    const levels = { down: "warn", "payment-required": "fail" };
    expect(A.decide(reply(), levels).decision).toBe("allow");
    expect(A.decide(reply({ last_status: "unreachable" }), levels)).toMatchObject({ decision: "warn", matches: [{ rule: "down", level: "warn" }] });
    expect(A.decide(reply({ last_status: "payment_required" }), levels).decision).toBe("fail");
  });

  it("ignore-servers matches name, host, URL or registry id with * globs", () => {
    const t = { name: "linear", url: "https://mcp.linear.app/mcp" };
    const s = { ...base, registry_id: "app.linear/linear", url: t.url };
    expect(A.serverIgnored(["mcp.linear.app"], t, s)).toBe(true);
    expect(A.serverIgnored(["app.linear/*"], t, s)).toBe(true);
    expect(A.serverIgnored(["LINEAR"], t, s)).toBe(true);
    expect(A.serverIgnored(["*.example.com"], t, s)).toBe(false);
    expect(A.serverIgnored([], t, s)).toBe(false);
  });
});

describe("action rules: .frontierbuilder.yml", () => {
  it("parses the documented YAML subset", () => {
    const y = `# rules
fail-on: [new-write-tools, payment-required]
warn-on:
  - down
  - "needs-auth"   # quoted
ignore:
  servers:
    - mcp.linear.app
  tools: ['search_*']
pins: .frontierbuilder-pins.json
pinned-date: 2027-01-01
rules:
  injection-flag: fail
fail-on-error: false
`;
    const o = A.normaliseRulesFile(A.parseRulesFile(y));
    expect(o).toEqual({
      "fail-on": ["new-write-tools", "payment-required"], "warn-on": ["down", "needs-auth"],
      "ignore-servers": ["mcp.linear.app"], "ignore-tools": ["search_*"], pins: ".frontierbuilder-pins.json",
      "pinned-date": "2027-01-01", rules: { "injection-flag": "fail" }, "fail-on-error": false,
    });
    expect(A.parseRulesFile("warn-on:\n- down\n- needs-auth\n")).toEqual({ "warn-on": ["down", "needs-auth"] });
    expect(A.parseRulesFile('{ "fail-on": ["down"], }')).toEqual({ "fail-on": ["down"] });
    expect(A.parseRulesFile("servers: https://x.example.com/mcp#frag")).toEqual({ servers: "https://x.example.com/mcp#frag" });
  });

  it("rejects unknown keys, lists of maps and bad indentation", () => {
    expect(() => A.normaliseRulesFile({ failon: ["down"] })).toThrow(/unknown key/);
    expect(() => A.parseRulesFile("warn-on:\n  - name: down\n")).toThrow(/lists of maps/);
    expect(() => A.parseRulesFile("a: 1\n    b: 2\n")).toThrow(/indentation/);
  });
});

describe("action: end to end against a local /check", () => {
  let srv: Server;
  let api = "";
  const seen: { url: string; auth?: string }[] = [];
  beforeAll(async () => {
    srv = createServer((req, res) => {
      const q = new URL(req.url ?? "/", "http://x").searchParams.get("server") ?? "";
      seen.push({ url: q, auth: req.headers.authorization });
      res.setHeader("content-type", "application/json");
      if (q.includes("pay.example.com")) return res.end(JSON.stringify(reply({ url: q, name: "Pay", last_status: "payment_required", payment_scheme: "x402" })));
      if (q.includes("linear")) return res.end(JSON.stringify(reply({ url: q, name: "Linear", last_status: "auth_required" })));
      if (q.includes("x.example.com")) return res.end(JSON.stringify(reply({ url: q })));
      res.end(JSON.stringify({ found: false, server: null, data_date: "2027-01-10" }));
    });
    await new Promise<void>((r) => srv.listen(0, "127.0.0.1", () => r()));
    const a = srv.address();
    api = `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}/check`;
  });
  afterAll(() => new Promise<void>((r) => srv.close(() => r())));

  const spawnAsync = (dir: string, env: Record<string, string>) =>
    new Promise<{ code: number | null; out: string }>((resolve) => {
      // The stub server runs in this process, so spawn asynchronously.
      {
        const c = spawn(process.execPath, [join(__dirname, "..", "action", "check.mjs")], {
          env: { PATH: process.env.PATH ?? "", GITHUB_WORKSPACE: dir, RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, "summary.md"), GITHUB_OUTPUT: join(dir, "out.txt"), INPUT_API_URL: api, ...env },
        });
        let out = "";
        c.stdout.on("data", (d) => (out += d));
        c.stderr.on("data", (d) => (out += d));
        c.on("close", (code) => resolve({ code, out }));
      }
    });

  const mcp = {
    mcpServers: {
      x: { type: "http", url: "https://u:pw@x.example.com/mcp?api_key=SECRET", headers: { Authorization: "Bearer SECRET" } },
      pay: { type: "http", url: "https://pay.example.com/mcp" },
      linear: { type: "http", url: "https://mcp.linear.app/mcp" },
      local: { command: "npx", env: { TOKEN: "SECRET" } },
    },
  };

  it("default: warns, never fails; summary table and JSON report; no credentials sent", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fb-action-"));
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify(mcp));
    const r = await spawnAsync(dir, {});
    expect(r.code).toBe(0);
    expect(r.out).toContain("::warning title=MCP server check (pay): payment-required::");
    expect(r.out).not.toContain("SECRET");
    expect(seen.every((s) => !s.auth && !s.url.includes("SECRET") && !s.url.includes("pw"))).toBe(true);
    const rep = JSON.parse(readFileSync(join(dir, "frontierbuilder-mcp-check.json"), "utf8"));
    expect(rep.decision).toBe("warn");
    expect(rep.totals).toEqual({ allow: 2, warn: 1, fail: 0 });
    expect(rep.results.find((x: { name: string }) => x.name === "pay").matches[0]).toMatchObject({ rule: "payment-required", level: "warn" });
    const md = readFileSync(join(dir, "summary.md"), "utf8");
    expect(md).toContain("| pay | `https://pay.example.com/mcp` | ⚠️ warn | **warn** `payment-required`");
    expect(readFileSync(join(dir, "out.txt"), "utf8")).toContain("decision=warn");
  });

  it("opt-in fail from .frontierbuilder.yml, allow-list, and pins round trip", async () => {
    const dir = mkdtempSync(join(tmpdir(), "fb-action-"));
    writeFileSync(join(dir, ".mcp.json"), JSON.stringify(mcp));
    writeFileSync(join(dir, ".frontierbuilder.yml"), "fail-on: [payment-required, new-write-tools]\nwarn-on: [needs-auth]\nignore-servers: [mcp.linear.app]\n");
    let r = await spawnAsync(dir, {});
    expect(r.code).toBe(1);
    let rep = JSON.parse(readFileSync(join(dir, "frontierbuilder-mcp-check.json"), "utf8"));
    expect(rep.results.map((x: { name: string; decision: string }) => `${x.name}:${x.decision}`)).toEqual(["x:allow", "pay:fail", "linear:allow"]);
    expect(rep.results.find((x: { name: string }) => x.name === "linear").ignored).toBe(true);

    // Pin today's state, then drop a write tool from the pin: new-write-tools fails on it.
    r = await spawnAsync(dir, { INPUT_UPDATE_PINS: "true", INPUT_FAIL_ON: "none" });
    expect(r.code).toBe(0);
    const pinsPath = join(dir, ".frontierbuilder-pins.json");
    expect(existsSync(pinsPath)).toBe(true);
    const pins = JSON.parse(readFileSync(pinsPath, "utf8"));
    expect(Object.keys(pins.servers)).toContain("https://x.example.com/mcp");
    expect(JSON.stringify(pins)).not.toContain("SECRET");
    pins.servers["https://x.example.com/mcp"].write_tools = ["create_x"];
    writeFileSync(pinsPath, JSON.stringify(pins));
    r = await spawnAsync(dir, { INPUT_IGNORE_SERVERS: "pay.example.com" });
    expect(r.code).toBe(1);
    rep = JSON.parse(readFileSync(join(dir, "frontierbuilder-mcp-check.json"), "utf8"));
    const x = rep.results.find((y: { name: string }) => y.name === "x");
    expect(x.decision).toBe("fail");
    expect(x.matches[0]).toMatchObject({ rule: "new-write-tools", level: "fail" });
    expect(x.matches[0].fact).toContain("delete_x");
  });
});
