import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import {
  diagnoseMcpConnection,
  diagnoseOutput,
  failureCode,
  liveProbe,
  memoryLimiter,
  probeTargetError,
  resetMemoryLimiter,
  scanFindings,
  type RateLimiter,
} from "../src/diagnose";
import { handleDiagnose } from "../src/http";
import { OPENAPI_SPEC } from "../src/openapi";
import { TOOL_DESCRIPTIONS, createServer } from "../src/server";
import type { ServerFacts, ServersIndex } from "../src/servers";

const f = (slug: string, name: string, url: string, o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug, name, registryId: `com.example/${slug}`, url, transport: "streamable-http", tracking: "daily", lastScanned: "2027-01-01",
  lastStatus: "ok", lastOk: "2027-01-01", auth: "none", authEvidence: "tools/list answered without credentials on 2027-01-01", toolCount: 2,
  writeTools: [], destructiveTools: [], suspiciousRules: [], recent: null, scanList: "cohort", inSample: true, ...o,
});

const okServer = f("ok-notes", "OK Notes", "https://ok.notes-mcp.com/mcp");
const dnsDown = f("gone-mcp", "Gone MCP", "https://gone.vanished-mcp.com/mcp", { lastStatus: "unreachable", lastStatusDetail: "dns: ENOTFOUND", lastOk: "2026-12-20", toolCount: null });
const oauth = f("oauth-crm", "OAuth CRM", "https://mcp.oauthcrm.io/mcp", {
  lastStatus: "auth_required", lastStatusDetail: "initialize: HTTP 401 + WWW-Authenticate", lastOk: null, toolCount: null, auth: "unknown", authScheme: "Bearer",
  authCheck: { prmOk: true, prmSource: "header", prmUrl: "https://mcp.oauthcrm.io/.well-known/oauth-protected-resource", authorizationServer: "https://auth.oauthcrm.io", asReachable: true, pkceS256: true, dcr: false },
});
const sseListed = f("sse-weather", "SSE Weather", "https://weather.ssemcp.dev/sse", { transport: "sse", answeredTransport: "streamable-http" });
const paid = f("paid-data", "Paid Data", "https://paid.x402data.com/mcp", { lastStatus: "payment_required", lastStatusDetail: "initialize: HTTP 402 (x402)", paymentScheme: "x402", lastOk: null, toolCount: null });
const servers = [okServer, dnsDown, oauth, sseListed, paid];

const index: ServersIndex = { generated: "g", latestRun: "2027-01-01", latestScan: "2027-01-01", baselineScan: "2026-12-19", methodUrl: "https://frontierbuilder.ai/mcp/servers/#method", servers };

let n = 0;
/** A fresh servers.json URL per test (loadServers memoises per URL); `live` answers the probe's requests. */
function stub(live: (url: string, init?: RequestInit) => Response | Promise<Response> = () => new Response("nope", { status: 404 })) {
  const base = `http://diag-${++n}.test/latest/servers.json`;
  const calls: { url: string; method: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = String(input);
    if (u === base) return new Response(JSON.stringify(index));
    if (u.startsWith("http://")) return new Response("missing", { status: 404 });
    calls.push({ url: u, method: init?.method ?? "GET" });
    return live(u, init);
  }) as typeof fetch;
  vi.stubGlobal("fetch", fetcher);
  return { base, calls, fetcher };
}
beforeEach(() => resetMemoryLimiter());
afterEach(() => vi.unstubAllGlobals());

const allow: RateLimiter = { limit: async () => ({ success: true }) };
const initOk = (version = "2025-11-25") =>
  new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, result: { protocolVersion: version, capabilities: {}, serverInfo: { name: "demo", version: "1.2.3" } } }), { headers: { "content-type": "application/json" } });

describe("scan facts -> findings", () => {
  it("classifies the scanner's failure reasons", () => {
    expect(failureCode("dns: ENOTFOUND", null, "unreachable")).toBe("down_dns");
    expect(failureCode("ERR_SSL_SSL/TLS_ALERT_HANDSHAKE_FAILURE", null, "unreachable")).toBe("down_tls");
    expect(failureCode("ERR_TLS_CERT_ALTNAME_INVALID", null, "unreachable")).toBe("down_tls");
    expect(failureCode("timeout", null, "unreachable")).toBe("down_timeout");
    expect(failureCode("ECONNRESET", null, "unreachable")).toBe("down_connection");
    expect(failureCode("initialize: HTTP 502 <html>Bad Gateway</html>", 502, "error")).toBe("down_http_5xx");
    expect(failureCode("initialize: HTTP 404 Not Found", 404, "error")).toBe("down_http_404");
    expect(failureCode("initialize: HTTP 429 slow down", 429, "error")).toBe("rate_limited");
    expect(failureCode('initialize: HTTP 400 {"jsonrpc":"2.0","error":{"code":-32022,"message":"Unsupported protocol version"}}', 400, "error")).toBe("protocol_version_mismatch");
    expect(failureCode('initialize: HTTP 404 {"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}', 404, "error")).toBe("protocol_version_mismatch");
    expect(failureCode("initialize: non-JSON response (text/html) <!doctype html>", null, "error")).toBe("non_json_response");
  });

  it("reports auth, the OAuth metadata we saw, payment and transport mismatch as facts", () => {
    expect(scanFindings(oauth).map((x) => x.code)).toEqual(["needs_auth", "oauth_metadata_seen"]);
    expect(scanFindings(oauth)[1].fact).toContain("https://auth.oauthcrm.io");
    expect(scanFindings(paid)[0]).toMatchObject({ code: "payment_required", category: "payment_required", http_status: 402 });
    expect(scanFindings(sseListed).map((x) => x.code)).toEqual(["answered", "transport_mismatch"]);
    expect(scanFindings(dnsDown)[0]).toMatchObject({ code: "down_dns", category: "down", source: "scan", observed: "2027-01-01" });
  });
});

describe("diagnoseMcpConnection (scan facts only)", () => {
  it("returns the down facts, the last time it answered and no hint without a fact behind it", async () => {
    const { base } = stub();
    const r = await diagnoseMcpConnection("Gone MCP", { serversUrl: base });
    expect(diagnoseOutput.safeParse(r.structuredContent).success).toBe(true);
    expect(r.structuredContent).toMatchObject({ found: true, categories: ["down"], fix_hints: [], live_probe: { status: "not_requested" } });
    expect(r.structuredContent.server).toMatchObject({ last_answered: "2026-12-20", last_ok: "2026-12-20", last_status: "unreachable" });
    expect(r.text).toContain("Last time it answered us: 2026-12-20");
    expect(r.text).toContain("live: true");
  });

  it("gives the transport hint when the registry lists SSE but streamable HTTP answered", async () => {
    const { base } = stub();
    const r = await diagnoseMcpConnection("https://weather.ssemcp.dev/sse", { serversUrl: base });
    expect(r.structuredContent.categories).toEqual(["answered", "transport_mismatch"]);
    expect(r.structuredContent.fix_hints).toEqual([expect.objectContaining({ code: "use_transport", based_on: ["transport_mismatch"] })]);
    expect(r.structuredContent.fix_hints[0].hint).toContain("streamable-http");
  });

  it("names the pre-registered client need when the authorization server has no dynamic registration", async () => {
    const { base } = stub();
    const r = await diagnoseMcpConnection("OAuth CRM", { serversUrl: base });
    expect(r.structuredContent.fix_hints.map((h) => h.code)).toEqual(["oauth_preregistered_client"]);
    expect(r.structuredContent.server?.last_answered).toBe("2027-01-01");
  });

  it("points at the registry URL when the agent used another path on the same host", async () => {
    const { base } = stub();
    const r = await diagnoseMcpConnection("https://ok.notes-mcp.com/v2/mcp", { serversUrl: base });
    expect(r.structuredContent.found).toBe(true);
    expect(r.structuredContent.fix_hints.map((h) => h.code)).toContain("use_registry_url");
  });

  it("says not tracked, and live without a URL has nothing to probe", async () => {
    const { base, calls } = stub();
    const r = await diagnoseMcpConnection("zzqx nothing like it", { serversUrl: base, live: true, limiter: allow });
    expect(r.structuredContent).toMatchObject({ found: false, server: null, findings: [], live_probe: { status: "no_url" } });
    expect(calls).toEqual([]);
  });
});

describe("live probe", () => {
  it("only probes https on port 443 with public hostnames", () => {
    expect(probeTargetError("https://mcp.example.com/mcp")).toBeNull();
    expect(probeTargetError("http://mcp.example.com/mcp")).toMatch(/https/);
    expect(probeTargetError("https://mcp.example.com:8443/mcp")).toMatch(/port/);
    expect(probeTargetError("https://127.0.0.1/mcp")).toMatch(/IP/);
    expect(probeTargetError("https://[::1]/mcp")).toMatch(/IP/);
    expect(probeTargetError("https://localhost/mcp")).toMatch(/non-public/);
    expect(probeTargetError("https://db.internal/mcp")).toMatch(/non-public/);
  });

  it("reports an answering server with protocol version and serverInfo, one request only", async () => {
    const { base, calls, fetcher } = stub(() => initOk("2025-06-18"));
    const r = await diagnoseMcpConnection("https://ok.notes-mcp.com/mcp", { serversUrl: base, live: true, limiter: allow, fetcher });
    expect(calls).toEqual([{ url: "https://ok.notes-mcp.com/mcp", method: "POST" }]);
    expect(r.probed).toBe(true);
    expect(r.structuredContent.live_probe).toMatchObject({ status: "done", answered_transport: "streamable-http", protocol_version: "2025-06-18", server_info: { name: "demo", version: "1.2.3" } });
    expect(r.structuredContent.findings[0]).toMatchObject({ code: "answered", source: "live" });
    expect(r.structuredContent.findings[0].fact).toContain("the server chose 2025-06-18");
  });

  it("finds the transport mismatch live: SSE listed, GET 404, streamable HTTP answers", async () => {
    const { base, fetcher } = stub((_u, init) => (init?.method === "POST" ? initOk() : new Response("not found", { status: 404 })));
    const r = await diagnoseMcpConnection("SSE Weather", { serversUrl: base, live: true, limiter: allow, fetcher });
    expect(r.structuredContent.live_probe.steps.map((s) => `${s.request} ${s.http_status}`)).toEqual(["GET sse 404", "POST initialize 200"]);
    expect(r.structuredContent.findings.filter((x) => x.source === "live").map((x) => x.code)).toEqual(["answered", "transport_mismatch"]);
    expect(r.structuredContent.fix_hints[0]).toMatchObject({ code: "use_transport" });
    expect(r.structuredContent.fix_hints[0].hint).toContain("--transport http");
  });

  it("reads the OAuth protected-resource metadata the 401 points to", async () => {
    const prm = "https://mcp.oauthcrm.io/.well-known/oauth-protected-resource/mcp";
    const { base, calls, fetcher } = stub((u) =>
      u === prm
        ? new Response(JSON.stringify({ resource: "https://mcp.oauthcrm.io/mcp", authorization_servers: ["https://auth.oauthcrm.io"] }))
        : new Response("unauthorized", { status: 401, headers: { "www-authenticate": `Bearer resource_metadata="${prm}"` } }));
    const r = await diagnoseMcpConnection("https://mcp.oauthcrm.io/mcp", { serversUrl: base, live: true, limiter: allow, fetcher });
    expect(calls.map((c) => c.url)).toEqual(["https://mcp.oauthcrm.io/mcp", prm]);
    const live = r.structuredContent.findings.filter((x) => x.source === "live");
    expect(live.map((x) => x.code)).toEqual(["needs_auth", "oauth_metadata_seen"]);
    expect(live[0].fact).toContain("scheme Bearer");
    expect(live[1].fact).toContain("https://auth.oauthcrm.io");
  });

  it("reports rate limiting with the server's Retry-After, payment offers and timeouts", async () => {
    const { fetcher: f429 } = stub(() => new Response("slow down", { status: 429, headers: { "retry-after": "30" } }));
    const a = await liveProbe("https://busy.ratelimited-mcp.com/mcp", "streamable-http", { limiter: allow, fetcher: f429 });
    expect(a.findings.map((x) => x.code)).toEqual(["rate_limited"]);
    expect(a.probe.retry_after).toBe("30");

    const { fetcher: f402 } = stub(() => new Response(JSON.stringify({ x402Version: 1, accepts: [] }), { status: 402 }));
    const b = await liveProbe("https://paid.x402data.com/mcp", undefined, { limiter: allow, fetcher: f402 });
    expect(b.findings[0]).toMatchObject({ code: "payment_required", http_status: 402 });
    expect(b.findings[0].fact).toContain("x402");

    // A 402 that carries a payment challenge in WWW-Authenticate is a payment answer, not a credentials one.
    const { fetcher: fChal } = stub(() => new Response('{"error":"payment_required"}', { status: 402, headers: { "www-authenticate": 'Payment realm="x"' } }));
    const b2 = await liveProbe("https://paid.x402data.com/mcp", undefined, { limiter: allow, fetcher: fChal });
    expect(b2.findings.map((x) => x.code)).toEqual(["payment_required"]);

    const { fetcher: fTimeout } = stub(() => { throw Object.assign(new Error("The operation timed out"), { name: "TimeoutError" }); });
    const c = await liveProbe("https://slow.timeout-mcp.com/mcp", undefined, { limiter: allow, fetcher: fTimeout });
    expect(c.findings.map((x) => x.code)).toEqual(["down_timeout"]);
    expect(c.probe.steps[0].error).toMatch(/timeout/);
  });

  it("reports a protocol version refusal with the server's own message", async () => {
    const { fetcher } = stub(() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32022, message: "Unsupported protocol version: supported 2026-07-28" } }), { status: 400 }));
    const r = await liveProbe("https://modern.newproto-mcp.com/mcp", undefined, { limiter: allow, fetcher });
    expect(r.findings.map((x) => x.code)).toEqual(["protocol_version_mismatch"]);
  });

  it("does not follow a redirect to a non-public host", async () => {
    const { calls, fetcher } = stub(() => new Response(null, { status: 307, headers: { location: "https://127.0.0.1/admin" } }));
    const r = await liveProbe("https://redirect.bouncer-mcp.com/mcp", "streamable-http", { limiter: allow, fetcher });
    expect(calls).toHaveLength(1);
    expect(r.probe.steps[0].error).toMatch(/redirect target not probed/);
  });

  it("is rate limited per caller IP and per target host", async () => {
    const { fetcher } = stub(() => initOk());
    const limiter = memoryLimiter();
    const probe = (ip: string, host: string) => liveProbe(`https://${host}/mcp`, undefined, { limiter, fetcher, clientIp: ip });
    for (let i = 0; i < 5; i++) expect((await probe("203.0.113.7", `h${i}.spread-mcp.com`)).probe.status).toBe("done");
    expect((await probe("203.0.113.7", "h9.spread-mcp.com")).probe).toMatchObject({ status: "rate_limited" });
    for (let i = 0; i < 4; i++) expect((await probe(`198.51.100.${i}`, "one.target-mcp.com")).probe.status).toBe("done");
    expect((await probe("198.51.100.200", "one.target-mcp.com")).probe.status).toBe("done");
    expect((await probe("198.51.100.201", "one.target-mcp.com")).probe.status).toBe("rate_limited");
  });
});

describe("GET /diagnose", () => {
  function validator(name: string) {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    ajv.addSchema({ $id: "spec", components: OPENAPI_SPEC.components });
    return ajv.compile({ $ref: `spec#/components/schemas/${name}` });
  }

  it("cleans the input like /check, is cached without live and matches the OpenAPI schema", async () => {
    const { base } = stub();
    const req = new Request(`https://mcp.frontierbuilder.ai/diagnose?server=${encodeURIComponent("https://u:secretpw@gone.vanished-mcp.com/mcp?token=s3cr3t#x")}`, { headers: { "x-fb-test": "1" } });
    const res = await handleDiagnose(req, { serversUrl: base });
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    const text = await res.text();
    expect(text).not.toMatch(/secretpw|s3cr3t/);
    const body = JSON.parse(text);
    expect(body).toMatchObject({ query: "https://gone.vanished-mcp.com/mcp", found: true, categories: ["down"], removed_from_input: ["credentials", "query string", "fragment"], mcp_tool: "diagnose_mcp_connection" });
    const v = validator("DiagnoseResponse");
    expect(v(body), JSON.stringify(v.errors)).toBe(true);
    expect(OPENAPI_SPEC.paths["/diagnose"].get.operationId).toBe("diagnoseMcpConnection");
  });

  it("runs the live probe only for GET with live=1, not cached, and counts route and outcome only", async () => {
    const { base, calls } = stub(() => initOk());
    const blobs: string[][] = [];
    const ds = { writeDataPoint: (p: { blobs?: string[] }) => void blobs.push(p.blobs ?? []) };
    const url = "https://mcp.frontierbuilder.ai/diagnose?server=https://fresh.unlisted-mcp.com/mcp&live=1";
    const res = await handleDiagnose(new Request(url, { headers: { "user-agent": "curl/8.5.0", "cf-connecting-ip": "203.0.113.9" } }), { serversUrl: base, limiter: allow }, ds);
    expect(res.headers.get("cache-control")).toBe("no-store");
    const body = (await res.json()) as { found: boolean; live_probe: { status: string }; categories: string[] };
    expect(body).toMatchObject({ found: false, live_probe: { status: "done" }, categories: ["answered"] });
    await handleDiagnose(new Request(url, { method: "HEAD" }), { serversUrl: base, limiter: allow }, ds);
    expect(calls).toHaveLength(1);
    await handleDiagnose(new Request("https://mcp.frontierbuilder.ai/diagnose"), { serversUrl: base }, ds);
    expect(blobs).toEqual([
      ["http_diagnose", "ok", "real", "http", "n/a", "curl"],
      ["http_diagnose", "not_found", "real", "http", "n/a", "none"],
      ["http_diagnose", "error", "real", "http", "n/a", "none"],
    ]);
    expect(JSON.stringify(blobs)).not.toContain("203.0.113.9");
  });

  it("is routed by the Worker with CORS open", async () => {
    const { base } = stub();
    const res = await worker.fetch(new Request("https://mcp.frontierbuilder.ai/diagnose?server=OAuth%20CRM", { headers: { "x-fb-test": "1" } }), { SERVERS_URL: base });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(((await res.json()) as { categories: string[] }).categories).toEqual(["needs_auth"]);
  });
});

describe("MCP tool diagnose_mcp_connection", () => {
  async function connect(serversUrl: string, fetcher?: typeof fetch) {
    const points: string[][] = [];
    const ds = { writeDataPoint: (p: { blobs?: string[] }) => void points.push(p.blobs ?? []) };
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await createServer("http://127.0.0.1:9/r.json", ds, serversUrl, "http://127.0.0.1:9/d.json", Date.now, undefined, () => [], "http://127.0.0.1:9/v.json", "test", "unknown", { limiter: allow, clientIp: "203.0.113.1", fetcher }).connect(st);
    const client = new Client({ name: "diag-test", version: "1.0.0" });
    await client.connect(ct);
    return { client, points };
  }

  it("is listed with a when-to-call description, read-only and open-world annotations", async () => {
    const { base } = stub();
    const { client } = await connect(base);
    const tool = (await client.listTools()).tools.find((t) => t.name === "diagnose_mcp_connection")!;
    expect(tool.description).toBe(TOOL_DESCRIPTIONS.diagnose_mcp_connection);
    expect(tool.description).toMatch(/^Call this right after a connection to a remote MCP server failed/);
    expect(tool.annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false, openWorldHint: true });
    expect(tool.outputSchema).toBeTruthy();
    await client.close();
  });

  it("answers with facts, drops credentials, and counts ok / not_found / error", async () => {
    const { base, calls, fetcher } = stub(() => initOk());
    const { client, points } = await connect(base, fetcher);
    const ok: any = await client.callTool({ name: "diagnose_mcp_connection", arguments: { server: "https://key:pw@gone.vanished-mcp.com/mcp?api_key=zz" } });
    expect(ok.isError).toBeFalsy();
    expect(ok.structuredContent).toMatchObject({ query: "https://gone.vanished-mcp.com/mcp", found: true, categories: ["down"] });
    expect(ok.content[0].text).toContain("hostname did not resolve (DNS)");
    expect(JSON.stringify(ok)).not.toMatch(/api_key|key:pw/);
    const miss: any = await client.callTool({ name: "diagnose_mcp_connection", arguments: { server: "zzqx-nothing" } });
    expect(miss.structuredContent.found).toBe(false);
    const live: any = await client.callTool({ name: "diagnose_mcp_connection", arguments: { server: "https://fresh.unlisted-mcp.com/mcp", live: true } });
    expect(live.structuredContent.live_probe.status).toBe("done");
    expect(calls).toHaveLength(1);
    const bad: any = await client.callTool({ name: "diagnose_mcp_connection", arguments: {} });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("diagnose_mcp_connection needs the `server` argument");
    expect(points.map((p) => [p[0], p[1]])).toEqual([
      ["diagnose_mcp_connection", "ok"],
      ["diagnose_mcp_connection", "not_found"],
      ["diagnose_mcp_connection", "ok"],
      ["diagnose_mcp_connection", "error"],
    ]);
    await client.close();
  });
});
