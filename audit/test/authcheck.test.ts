import { describe, expect, it } from "vitest";
import {
  asCandidates, asFactsFrom, authCheckCounts, authCheckLine, checkAuth, prmAuthorizationServer, prmCandidates, wellKnown, type AsFacts,
} from "../src/authcheck.ts";
import { busySites, withSite, SiteBusy } from "../src/pool.ts";
import { mergeDay, rateKey, type DayRecord } from "../src/expand.ts";
import { buildServerIndex } from "../src/serverindex.ts";
import { formatServer, METHOD_URL } from "../../src/servers.ts";
import { serverFactsOut, serverFactsSchema } from "../../src/structured.ts";

/** Fake GET: a map of URL -> JSON (or an error string); records every URL asked for. */
function fakeGet(docs: Record<string, unknown>) {
  const calls: string[] = [];
  const get = async (url: string) => {
    calls.push(url);
    if (!(url in docs)) return { error: "HTTP 404" };
    const d = docs[url];
    return typeof d === "string" ? { error: d } : { json: d };
  };
  return { get, calls };
}

const AS_OK = { issuer: "https://auth.example", authorization_endpoint: "https://auth.example/authorize", token_endpoint: "https://auth.example/token", code_challenge_methods_supported: ["plain", "S256"], registration_endpoint: "https://auth.example/register" };

describe("well-known URLs", () => {
  it("inserts the well-known segment before the path (RFC 9728 / RFC 8414)", () => {
    expect(wellKnown("https://x.example/mcp/", "oauth-protected-resource")).toBe("https://x.example/.well-known/oauth-protected-resource/mcp");
    expect(wellKnown("https://x.example/mcp", "oauth-protected-resource", "root")).toBe("https://x.example/.well-known/oauth-protected-resource");
    expect(wellKnown("https://x.example", "openid-configuration")).toBe("https://x.example/.well-known/openid-configuration");
    expect(wellKnown("https://x.example/tenant1", "openid-configuration", "append")).toBe("https://x.example/tenant1/.well-known/openid-configuration");
  });
  it("PRM candidates: the challenge hint alone, else path-specific then root", () => {
    expect(prmCandidates("https://x.example/mcp", "https://h.example/prm")).toEqual({ source: "header", urls: ["https://h.example/prm"] });
    expect(prmCandidates("https://x.example/mcp")).toEqual({ source: "well-known", urls: ["https://x.example/.well-known/oauth-protected-resource/mcp", "https://x.example/.well-known/oauth-protected-resource"] });
    expect(prmCandidates("https://x.example/").urls).toEqual(["https://x.example/.well-known/oauth-protected-resource"]);
  });
  it("AS candidates in the MCP spec order", () => {
    expect(asCandidates("https://auth.example")).toEqual(["https://auth.example/.well-known/oauth-authorization-server", "https://auth.example/.well-known/openid-configuration"]);
    expect(asCandidates("https://auth.example/t/1")).toEqual([
      "https://auth.example/.well-known/oauth-authorization-server/t/1",
      "https://auth.example/.well-known/openid-configuration/t/1",
      "https://auth.example/t/1/.well-known/openid-configuration",
    ]);
  });
});

describe("parsing", () => {
  it("PRM must be an object naming an authorization server", () => {
    expect(prmAuthorizationServer({ resource: "https://x", authorization_servers: ["https://auth.example/"] })).toEqual({ as: "https://auth.example" });
    expect(prmAuthorizationServer({ authorization_servers: ["https://auth.example/realms/a"] })).toEqual({ as: "https://auth.example/realms/a" });
    expect(prmAuthorizationServer({ authorization_servers: [] }).error).toBe("no authorization_servers");
    expect(prmAuthorizationServer({ authorization_servers: [3, "not a url"] }).error).toContain("no valid URL");
    expect(prmAuthorizationServer([1]).error).toBe("not a JSON object");
  });
  it("AS facts: S256 in code_challenge_methods_supported, registration_endpoint present", () => {
    expect(asFactsFrom(AS_OK)).toEqual({ pkceS256: true, dcr: true });
    expect(asFactsFrom({ code_challenge_methods_supported: ["plain"] })).toEqual({ pkceS256: false, dcr: false });
    expect(asFactsFrom({ code_challenge_methods_supported: "S256", registration_endpoint: 1 })).toEqual({ pkceS256: false, dcr: false });
  });
});

describe("checkAuth", () => {
  it("uses the WWW-Authenticate hint, then RFC 8414 metadata", async () => {
    const f = fakeGet({ "https://x.example/prm": { authorization_servers: ["https://auth.example"] }, "https://auth.example/.well-known/oauth-authorization-server": AS_OK });
    const c = await checkAuth("https://x.example/mcp", { schemes: ["Bearer"], resourceMetadata: "https://x.example/prm" }, { get: f.get });
    expect(c).toEqual({ prmOk: true, prmSource: "header", prmUrl: "https://x.example/prm", authorizationServer: "https://auth.example", asReachable: true, asMetadataUrl: "https://auth.example/.well-known/oauth-authorization-server", pkceS256: true, dcr: true });
    expect(f.calls).toEqual(["https://x.example/prm", "https://auth.example/.well-known/oauth-authorization-server"]);
  });
  it("falls back to the well-known paths and to OIDC discovery", async () => {
    const f = fakeGet({
      "https://x.example/.well-known/oauth-protected-resource": { authorization_servers: ["https://auth.example"] },
      "https://auth.example/.well-known/openid-configuration": { issuer: "https://auth.example", code_challenge_methods_supported: ["S256"] },
    });
    const c = await checkAuth("https://x.example/mcp", { schemes: ["Bearer"] }, { get: f.get });
    expect(c).toMatchObject({ prmOk: true, prmSource: "well-known", prmUrl: "https://x.example/.well-known/oauth-protected-resource", asReachable: true, pkceS256: true, dcr: false });
    expect(f.calls.length).toBe(4);
  });
  it("records what failed, with nulls where nothing could be determined", async () => {
    const none = await checkAuth("https://x.example/mcp", undefined, { get: fakeGet({}).get });
    expect(none).toEqual({ prmOk: false, prmSource: "well-known", prmUrl: "https://x.example/.well-known/oauth-protected-resource", prmError: "HTTP 404", asReachable: null, pkceS256: null, dcr: null });
    const f = fakeGet({ "https://x.example/.well-known/oauth-protected-resource/mcp": { authorization_servers: ["https://auth.example"] }, "https://auth.example/.well-known/oauth-authorization-server": "not JSON" });
    const down = await checkAuth("https://x.example/mcp", undefined, { get: f.get });
    expect(down).toMatchObject({ prmOk: true, asReachable: false, asError: "HTTP 404", pkceS256: null, dcr: null });
  });
  it("reads each authorization server once per run (shared cache)", async () => {
    const f = fakeGet({
      "https://a.example/.well-known/oauth-protected-resource": { authorization_servers: ["https://auth.example"] },
      "https://b.example/.well-known/oauth-protected-resource": { authorization_servers: ["https://auth.example"] },
      "https://auth.example/.well-known/oauth-authorization-server": AS_OK,
    });
    const asCache = new Map<string, Promise<AsFacts>>();
    const [a, b] = await Promise.all(["https://a.example/", "https://b.example/"].map((u) => checkAuth(u, undefined, { get: f.get, asCache })));
    expect(a.dcr && b.dcr).toBe(true);
    expect(f.calls.filter((u) => u.startsWith("https://auth.example")).length).toBe(1);
  });
  it("waits for the authorization server's site slot, and gives up (not a fact) if it stays busy", async () => {
    const f = fakeGet({ "https://x.example/.well-known/oauth-protected-resource": { authorization_servers: ["https://auth.other.example"] }, "https://auth.other.example/.well-known/oauth-authorization-server": AS_OK });
    busySites.add("other.example");
    try {
      await expect(withSite("other.example", async () => 1, undefined, 50)).rejects.toBeInstanceOf(SiteBusy);
      // The caller's own held site is never waited for.
      expect(await withSite("other.example", async () => 2, "other.example", 50)).toBe(2);
    } finally { busySites.delete("other.example"); }
    const c = await checkAuth("https://x.example/", undefined, { get: f.get, siteOf: rateKey, heldSite: rateKey("https://x.example/") });
    expect(c).toMatchObject({ asReachable: true, pkceS256: true });
    expect(busySites.size).toBe(0);
  });
  it("counts checks for the run summary", () => {
    const k = (o: object) => ({ auth: { schemes: ["Bearer"], check: { prmOk: false, prmSource: "none" as const, asReachable: null, pkceS256: null, dcr: null, ...o } } });
    const c = authCheckCounts([{}, k({}), k({ prmOk: true, prmSource: "header", asReachable: true, pkceS256: true, dcr: false }), k({ prmOk: true, prmSource: "well-known", asReachable: true, pkceS256: true, dcr: true })]);
    expect(c).toEqual({ checked: 3, prmOk: 2, prmFromHeader: 1, asReachable: 2, pkceS256: 2, dcr: 1 });
    expect(authCheckLine(c)).toContain("3 auth_required servers checked");
  });
});

describe("auth check in servers.json and check_mcp_server", () => {
  const check = { prmOk: true, prmSource: "well-known" as const, prmUrl: "https://y.example/.well-known/oauth-protected-resource", authorizationServer: "https://auth.example", asReachable: true, asMetadataUrl: "https://auth.example/.well-known/oauth-authorization-server", pkceS256: true, dcr: false };
  const day = (url: string, o: Partial<DayRecord>): DayRecord => ({ url, transport: "streamable-http", registryId: "com.example/y", name: "Y", status: "ok", ...o });
  const st = mergeDay(null, [day("https://y.example/mcp", { status: "auth_required", httpStatus: 401, reason: "initialize: HTTP 401", auth: { schemes: ["Bearer"], check } })], "2026-12-29");
  const idx = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: () => [], expanded: st, generated: "g" });
  const s = idx.servers[0];

  it("carries the facts through the daily state into the index", () => {
    expect(st.servers["https://y.example/mcp"].auth?.check).toEqual(check);
    expect(s).toMatchObject({ lastStatus: "auth_required", auth: "oauth", authCheck: check });
    expect(s.authScheme).toBe("Bearer; OAuth protected-resource metadata lists https://auth.example");
  });
  it("exposes them in the structured output and the text, without a score", () => {
    const out = serverFactsOut(s);
    expect(out.auth_check).toEqual({
      prm_ok: true, prm_source: "well-known", prm_url: check.prmUrl, authorization_server: "https://auth.example", as_reachable: true,
      as_metadata_url: check.asMetadataUrl, pkce_s256: true, dcr: false,
    });
    expect(serverFactsSchema.safeParse(out).success).toBe(true);
    const text = formatServer(s, METHOD_URL);
    expect(text).toContain("OAuth discovery (read-only metadata GETs, no login): protected-resource metadata read (well-known URL), names https://auth.example; authorization server metadata reachable; PKCE S256 advertised: yes; dynamic client registration advertised: no");
    expect(text).not.toMatch(/score/i);
  });
  it("is null for servers that answered without credentials", () => {
    const ok = mergeDay(null, [day("https://z.example/mcp", { sha: "A", toolCount: 0 })], "2026-12-29");
    const i2 = buildServerIndex({ baselineDate: "2026-12-19", baseline: [], runs: [], tools: () => [], expanded: ok, generated: "g" });
    expect(serverFactsOut(i2.servers[0]).auth_check).toBeNull();
  });
});
