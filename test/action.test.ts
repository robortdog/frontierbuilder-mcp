import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs without types (the action has no build step)
import { cleanUrl, serversFromConfig, stripJsonc, violations } from "../action/check.mjs";

describe("action/check.mjs", () => {
  it("reads remote servers from Claude Code / Cursor and VS Code configs, skipping stdio servers", () => {
    const cc = { mcpServers: { a: { type: "http", url: "https://a.example.com/mcp" }, b: { command: "npx", env: { T: "x" } } } };
    expect(serversFromConfig(cc)).toEqual([{ name: "a", url: "https://a.example.com/mcp" }]);
    const vs = JSON.parse(stripJsonc('{\n // comment\n "servers": { "c": { "type": "http", "url": "https://c.example.com/mcp", }, },\n /* x */ }'));
    expect(serversFromConfig(vs)).toEqual([{ name: "c", url: "https://c.example.com/mcp" }]);
    expect(stripJsonc('{"u": "https://x.example.com//a"}')).toBe('{"u": "https://x.example.com//a"}');
  });

  it("never keeps credentials, query, fragment or key-like path segments", () => {
    expect(cleanUrl("https://u:pw@mcp.example.com/mcp?api_key=s#f")?.url).toBe("https://mcp.example.com/mcp");
    const z = cleanUrl("https://mcp.zapier.com/api/mcp/s/aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY/mcp");
    expect(z?.url).toBe("https://mcp.zapier.com/api/mcp/s/REDACTED/mcp");
    expect(z?.secretSegments).toEqual(["aB3dE5fG7hJ9kL1mN3pQ5rS7tU9vW1xY"]);
    expect(cleanUrl("https://x.example.com/${API_KEY}/sse")?.url).toBe("https://x.example.com/REDACTED/sse");
    expect(cleanUrl("https://mcp.example.com/v1/streamable-http-endpoint")?.url).toBe("https://mcp.example.com/v1/streamable-http-endpoint");
    expect(cleanUrl("ftp://x.example.com/")).toBeNull();
  });

  it("matches the chosen fail-on conditions only", () => {
    const server = {
      auth_seen: "none", write_tools: ["create_x", "delete_x"], destructive_tools: ["delete_x"], last_tool_change: "2027-01-05",
      recent_changes: null,
    };
    const r = { found: true, server };
    expect(violations(r, [], "")).toEqual([]);
    expect(violations(r, ["no-auth", "write-tools", "delete-tools"], "")).toHaveLength(3);
    expect(violations(r, ["tools-changed"], "2027-01-01")).toEqual(["tool list changed on 2027-01-05 (pinned 2027-01-01)"]);
    expect(violations(r, ["tools-changed"], "2027-01-05")).toEqual([]);
    const old = { found: true, server: { ...server, last_tool_change: undefined, recent_changes: { from: "2026-12-25", to: "2027-01-01", added: ["n"], removed: [] } } };
    expect(violations(old, ["tools-changed"], "2026-12-30")).toHaveLength(1);
    expect(violations({ found: false, server: null }, ["not-tracked", "no-auth"], "")).toEqual(["not tracked by Frontier Builder"]);
  });
});
