import { afterEach, describe, expect, it, vi } from "vitest";
import { MODERN_PROTOCOL_VERSION, modernHint, modernMeta, paymentOffer, probe, PROTOCOL_VERSION, wrongTransport } from "../src/probe.ts";

// A public IP literal: checkPublicHost needs no DNS for it, and fetch is stubbed, so nothing leaves the machine.
const URL_ = "https://93.184.216.34/mcp";

interface Call { method: string; headers: Record<string, string>; body?: any }

/** Stub fetch with a handler; records every call. */
function stubFetch(handler: (c: Call) => Response): Call[] {
  const calls: Call[] = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const c: Call = { method: init.method ?? "GET", headers: Object.fromEntries(Object.entries(init.headers ?? {}).map(([k, v]) => [k.toLowerCase(), String(v)])), body: init.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(c);
    return handler(c);
  });
  return calls;
}

const rpc = (id: number, result: unknown) => new Response(JSON.stringify({ jsonrpc: "2.0", id, result }), { status: 200, headers: { "content-type": "application/json" } });

/** A minimal streamable-HTTP MCP server: initialize, notification, tools/list. */
function streamable(c: Call): Response | null {
  if (c.method !== "POST") return null;
  if (c.body?.method === "initialize") return rpc(1, { protocolVersion: PROTOCOL_VERSION, serverInfo: { name: "t", version: "1" }, capabilities: {} });
  if (c.body?.method === "tools/list") return rpc(c.body.id, { tools: [{ name: "get_x", inputSchema: { type: "object" } }] });
  return new Response(null, { status: 202 });
}

afterEach(() => vi.unstubAllGlobals());

describe("MCP-Protocol-Version on initialize", () => {
  it("sends the requested version on initialize, then the negotiated one", async () => {
    const calls = stubFetch((c) => {
      if (c.body?.method === "initialize" && !c.headers["mcp-protocol-version"]) {
        return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32020, message: "Missing required MCP-Protocol-Version header" } }), { status: 400 });
      }
      return streamable(c)!;
    });
    const p = await probe(URL_, "streamable-http", { retries: 0 });
    expect(p.status).toBe("ok");
    expect(p.tools?.map((t) => t.name)).toEqual(["get_x"]);
    expect(calls.filter((c) => c.method === "POST").every((c) => c.headers["mcp-protocol-version"] === PROTOCOL_VERSION)).toBe(true);
  });
});

describe("transport fallback on 404/405", () => {
  it("tries streamable HTTP when the registry says SSE and the SSE GET answers 405", async () => {
    const calls = stubFetch((c) => streamable(c) ?? new Response("Method Not Allowed", { status: 405 }));
    const p = await probe(URL_, "sse", { retries: 0 });
    expect(p).toMatchObject({ status: "ok", transport: "streamable-http", fallbackFrom: "sse" });
    expect(calls[0].method).toBe("GET");
  });
  it("keeps the first answer when the other transport does not answer either", async () => {
    stubFetch(() => new Response("Not Found", { status: 404 }));
    const p = await probe(URL_, "streamable-http", { retries: 0 });
    expect(p).toMatchObject({ status: "error", httpStatus: 404, transport: "streamable-http" });
    expect(p.fallbackFrom).toBeUndefined();
    expect(p.reason).toMatch(/^initialize: HTTP 404/);
  });
  it("does not fall back on other errors, or when turned off", async () => {
    const calls = stubFetch(() => new Response("oops", { status: 500 }));
    await probe(URL_, "streamable-http", { retries: 0 });
    expect(calls.length).toBe(1);
    const calls2 = stubFetch(() => new Response("Not Found", { status: 404 }));
    await probe(URL_, "streamable-http", { retries: 0, fallback: false });
    expect(calls2.length).toBe(1);
  });
  it("only counts 404/405 on the first request of a transport", () => {
    expect(wrongTransport({ status: "error", httpStatus: 404, reason: "initialize: HTTP 404 Not Found" })).toBe(true);
    expect(wrongTransport({ status: "error", httpStatus: 405, reason: "GET sse: HTTP 405" })).toBe(true);
    expect(wrongTransport({ status: "error", httpStatus: 404, reason: "tools/list: HTTP 404" })).toBe(false);
    expect(wrongTransport({ status: "error", httpStatus: 410, reason: "initialize: HTTP 410" })).toBe(false);
  });
});

describe("HTTP 402", () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it("is a payment offer only when it carries one", () => {
    expect(paymentOffer(h({ "payment-required": "eyJ4NDAyVmVyc2lvbiI6Mn0=" }), "{}")).toEqual({ scheme: "x402" });
    expect(paymentOffer(h({}), '{"x402Version":2,"error":"Payment Required","accepts":[]}')).toEqual({ scheme: "x402" });
    expect(paymentOffer(h({}), '{"error":"payment required","accepts":[{"scheme":"exact"}]}')).toEqual({ scheme: "other" });
    expect(paymentOffer(h({}), '{"error":"Payment Required","message":"x402 Micro-payment required to access the gateway."}')).toEqual({ scheme: "x402" });
    expect(paymentOffer(h({}), '{"error":"Payment Required","accepts":{"scheme":"exact","network":"solana"}}')).toEqual({ scheme: "other" });
    expect(paymentOffer(h({}), '{"error":"payment_required","code":"HIVE_402"}')).toEqual({ scheme: "other" });
    // Hosting platforms that disabled the project: no offer for the caller.
    expect(paymentOffer(h({ "x-vercel-error": "DEPLOYMENT_DISABLED" }), '{"error": {"code": "402", "message": "Payment required"}}')).toBeNull();
    expect(paymentOffer(h({}), '{"message":"Service for this project is restricted due to the following violations: exceed_db_size_quota."}')).toBeNull();
  });
  it("files an x402 answer as payment_required, with no retry and no fallback", async () => {
    const calls = stubFetch(() => new Response('{"x402Version":2,"error":"Payment Required","accepts":[{"scheme":"exact"}]}', { status: 402, headers: { "payment-required": "e30=" } }));
    const p = await probe(URL_, "streamable-http");
    expect(p).toMatchObject({ status: "payment_required", httpStatus: 402, payment: { scheme: "x402" } });
    expect(p.reason).toMatch(/^initialize: HTTP 402 \(x402\)/);
    expect(calls.length).toBe(1);
  });
  it("keeps a hosting-disabled 402 as error", async () => {
    stubFetch(() => new Response('{"error": {"code": "402", "message": "Payment required"}}', { status: 402, headers: { "x-vercel-error": "DEPLOYMENT_DISABLED" } }));
    const p = await probe(URL_, "streamable-http");
    expect(p).toMatchObject({ status: "error", httpStatus: 402 });
    expect(p.payment).toBeUndefined();
  });
});

describe("MCP 2026-07-28", () => {
  /** A 2026-07-28-only server: rejects requests without matching header + _meta + Mcp-Method; no initialize. */
  const modernServer = (c: Call): Response => {
    const v = c.headers["mcp-protocol-version"];
    const metaV = c.body?.params?._meta?.["io.modelcontextprotocol/protocolVersion"];
    const err = (code: number, message: string, status = 400) => new Response(JSON.stringify({ jsonrpc: "2.0", id: c.body?.id ?? null, error: { code, message, data: { supported: [MODERN_PROTOCOL_VERSION] } } }), { status, headers: { "content-type": "application/json" } });
    if (c.method !== "POST") return new Response(null, { status: 405 });
    if (v !== MODERN_PROTOCOL_VERSION) return err(-32022, `Unsupported protocol version: ${v}`);
    if (metaV !== v || c.headers["mcp-method"] !== c.body?.method) return err(-32020, "Header mismatch");
    if (c.body.method === "server/discover") return rpc(c.body.id, { resultType: "complete", supportedVersions: [MODERN_PROTOCOL_VERSION], capabilities: { tools: {} }, _meta: { "io.modelcontextprotocol/serverInfo": { name: "m", version: "2" } }, instructions: "hi" });
    if (c.body.method === "tools/list") return c.body.params.cursor ? rpc(c.body.id, { tools: [{ name: "b", inputSchema: { type: "object" } }] }) : rpc(c.body.id, { tools: [{ name: "a", inputSchema: { type: "object" } }], nextCursor: "p2" });
    return err(-32601, "Method not found", 404);
  };
  it("asks again in 2026-07-28 when the legacy probe is told so, and reads discover + all tools/list pages", async () => {
    const calls = stubFetch(modernServer);
    const p = await probe(URL_, "streamable-http", { retries: 0 });
    expect(p).toMatchObject({ status: "ok", protocolVersion: MODERN_PROTOCOL_VERSION, serverInfo: { name: "m", version: "2" }, instructions: "hi", pages: 2 });
    expect(p.tools?.map((t) => t.name)).toEqual(["a", "b"]);
    const modern = calls.filter((c) => c.headers["mcp-protocol-version"] === MODERN_PROTOCOL_VERSION);
    expect(modern.map((c) => c.body.method)).toEqual(["server/discover", "tools/list", "tools/list"]);
    expect(modern.every((c) => c.headers["mcp-method"] === c.body.method && !c.headers["mcp-session-id"])).toBe(true);
    expect(modern[0].body.params._meta).toEqual(modernMeta());
    expect(calls.some((c) => c.body?.method === "tools/call")).toBe(false);
  });
  it("recognises the 2026-07-28 answers, and not legacy errors", () => {
    const e = (reason: string) => ({ status: "error" as const, reason });
    expect(modernHint(e('initialize: HTTP 400 {"jsonrpc":"2.0","id":1,"error":{"code":-32022,"message":"Unsupported protocol version","data":{"supported":["2026-07-28"]}}}'))).toBe(true);
    expect(modernHint(e('initialize: HTTP 400 {"jsonrpc":"2.0","id":1,"error":{"code":-32020,"message":"Required header Mcp-Method is missing"}}'))).toBe(true);
    expect(modernHint(e('tools/list: HTTP 400 {"error":{"code":-32602,"message":"Modern request metadata must declare the MCP protocol version"}}'))).toBe(true);
    expect(modernHint(e('initialize: HTTP 404 {"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"Method not found"}}'))).toBe(true);
    expect(modernHint(e("initialize: HTTP 404 Not Found"))).toBe(false);
    expect(modernHint(e("initialize: HTTP 503 Service Unavailable"))).toBe(false);
    expect(modernHint({ status: "auth_required", reason: "initialize: HTTP 401" })).toBe(false);
  });
  it("keeps the legacy result (with the 2026-07-28 reason) when the retry does not answer either", async () => {
    stubFetch(() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32022, message: "Unsupported protocol version" } }), { status: 400 }));
    const p = await probe(URL_, "streamable-http", { retries: 0 });
    expect(p.status).toBe("error");
    expect(p.protocolVersion).toBeUndefined();
    expect(p.reason).toMatch(/^initialize: HTTP 400 .* \| 2026-07-28: server\/discover: HTTP 400/);
  });
  it("is not tried for ordinary errors or when turned off", async () => {
    const calls = stubFetch(() => new Response("oops", { status: 500 }));
    await probe(URL_, "streamable-http", { retries: 0 });
    expect(calls.length).toBe(1);
    const calls2 = stubFetch(modernServer);
    const p = await probe(URL_, "streamable-http", { retries: 0, modern: false });
    expect(p.status).toBe("error");
    expect(calls2.length).toBe(1);
  });
});

describe("MCP 2026-07-28 behind an SSE listing", () => {
  it("falls back from SSE to streamable HTTP and then to 2026-07-28", async () => {
    stubFetch((c) => {
      if (c.method === "GET") return new Response(null, { status: 405 });
      if (c.headers["mcp-protocol-version"] !== MODERN_PROTOCOL_VERSION) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32022, message: "Unsupported protocol version" } }), { status: 400 });
      if (c.body.method === "server/discover") return rpc(c.body.id, { resultType: "complete", supportedVersions: [MODERN_PROTOCOL_VERSION], capabilities: {} });
      return rpc(c.body.id, { tools: [{ name: "a", inputSchema: { type: "object" } }] });
    });
    const p = await probe(URL_, "sse", { retries: 0 });
    expect(p).toMatchObject({ status: "ok", transport: "streamable-http", fallbackFrom: "sse", protocolVersion: MODERN_PROTOCOL_VERSION });
  });
});

describe("MCP 2026-07-28 without server/discover", () => {
  it("goes on to tools/list when discover is 'method not found', and fails on other discover errors", async () => {
    const modern = (discover: () => Response) => (c: Call) => {
      if (c.headers["mcp-protocol-version"] !== MODERN_PROTOCOL_VERSION) return new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32020, message: "missing required Mcp-Method header" } }), { status: 400 });
      if (c.body.method === "server/discover") return discover();
      return rpc(c.body.id, { tools: [{ name: "a", inputSchema: { type: "object" } }] });
    };
    stubFetch(modern(() => new Response(JSON.stringify({ jsonrpc: "2.0", id: 1, error: { code: -32601, message: "Method not found: 'server/discover'" } }), { status: 404 })));
    const p = await probe(URL_, "streamable-http", { retries: 0 });
    expect(p).toMatchObject({ status: "ok", protocolVersion: MODERN_PROTOCOL_VERSION });
    expect(p.serverInfo).toBeUndefined();
    stubFetch(modern(() => new Response("boom", { status: 500 })));
    expect((await probe(URL_, "streamable-http", { retries: 0 })).status).toBe("error");
  });
});
