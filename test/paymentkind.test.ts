import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { diagnoseMcpConnection, diagnoseOutput, liveProbe, resetMemoryLimiter, scanFindings, type RateLimiter } from "../src/diagnose";
import { classify402, hostingOrQuotaMarker, paymentRequiredKind } from "../src/paymentkind";
import { formatServer, type ServerFacts, type ServersIndex } from "../src/servers";
import { checkMcpServerOut, checkMcpServerOutput, serverFactsOut } from "../src/structured";

const f = (slug: string, url: string, o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug, name: slug, registryId: `com.example/${slug}`, url, transport: "streamable-http", tracking: "daily", lastScanned: "2027-01-01",
  lastStatus: "error", lastOk: null, auth: "unknown", authEvidence: "no answer", toolCount: null,
  writeTools: [], destructiveTools: [], suspiciousRules: [], recent: null, scanList: "registry", inSample: false, ...o,
});

// Reason texts as the scanner records them (clipped to 160 characters), from the 2027-01-01 scan.
const vercel = f("vercel-off", "https://off.vercelhost-mcp.com/mcp", { httpStatus: 402, lastStatusDetail: "GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::nq64c-1767229200000-abc" });
const supabase = f("supa-off", "https://abc.supabase-mcp.co/functions/v1/mcp", { httpStatus: 402, lastStatusDetail: 'initialize: HTTP 402 {"message":"Service for this project is restricted due to the following violations: exceed_egress_quota"}' });
const credits = f("credits", "https://kite.cloudish-mcp.app/mcp", { lastStatus: "auth_required", httpStatus: 402, lastStatusDetail: 'initialize: HTTP 402 {"error":"This API key is out of credits - ask the platform admin to grant more."}' });
const generic = f("generic", "https://app.generic402-mcp.com/mcp", { httpStatus: 402, lastStatusDetail: 'initialize: HTTP 402 {"error": {"code": "402", "message": "Payment required"}}' });
const offer = f("offer", "https://paid.x402data.com/mcp", {
  lastStatus: "payment_required", httpStatus: 402, paymentScheme: "x402", lastStatusDetail: "initialize: HTTP 402 (x402)",
  payment: { protocol: "x402", version: 2, source: "header", error: null, resource: null, optionCount: 1, options: [{ scheme: "exact", network: "eip155:8453", asset: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913", assetName: null, amountRaw: "20000", amountField: "amount", decimals: 6, decimalsSource: "known_asset", amount: "0.02", assetSymbol: "USDC", payTo: "0x8904df3de6dfee6a7c8cc38619d2f17806213cee", resource: null, description: null, mimeType: null, maxTimeoutSeconds: 300 }] },
});
const notFound = f("gone", "https://gone.vanished-mcp.com/mcp", { httpStatus: 404, lastStatusDetail: "initialize: HTTP 404" });

describe("classify402 / paymentRequiredKind", () => {
  it("hosting and quota markers", () => {
    expect(hostingOrQuotaMarker("GET sse: HTTP 402 Payment required DEPLOYMENT_DISABLED cle1::x")).toBe("DEPLOYMENT_DISABLED");
    expect(hostingOrQuotaMarker('{"message":"You have reached the limit of integrations for this month. Please upgrade your plan"}')).toBe("limit of integrations");
    expect(hostingOrQuotaMarker('{"type":"router_limit_exceeded","message":"This project has reached its resource limit."}')).toBe("resource limit");
    expect(hostingOrQuotaMarker('{"error": {"code": "402", "message": "Payment required"}}')).toBeNull();
    expect(classify402(true, "DEPLOYMENT_DISABLED")).toEqual({ kind: "payment_offer", evidence: null });
    expect(classify402(false, "X-Vercel-Error: DEPLOYMENT_DISABLED ").kind).toBe("hosting_or_quota_message");
  });

  it("kind per scan status", () => {
    expect(paymentRequiredKind(offer)).toEqual({ kind: "payment_offer", evidence: null });
    expect(paymentRequiredKind(vercel)).toEqual({ kind: "hosting_or_quota_message", evidence: "DEPLOYMENT_DISABLED" });
    expect(paymentRequiredKind(supabase)?.kind).toBe("hosting_or_quota_message");
    expect(paymentRequiredKind(credits)).toEqual({ kind: "hosting_or_quota_message", evidence: "out of credits" });
    expect(paymentRequiredKind(generic)).toEqual({ kind: "generic", evidence: null });
    expect(paymentRequiredKind(notFound)).toBeNull();
    // No httpStatus field: read from the reason text.
    expect(paymentRequiredKind({ lastStatus: "error", lastStatusDetail: "initialize: HTTP 402 DEPLOYMENT_DISABLED" })?.kind).toBe("hosting_or_quota_message");
  });
});

describe("check_mcp_server / GET /check fields", () => {
  it("structured: kind and evidence; terms only for a real offer", () => {
    const o = serverFactsOut(offer);
    expect(o).toMatchObject({ payment_required_kind: "payment_offer", payment_required_evidence: null, payment_scheme: "x402" });
    expect(o.payment).not.toBeNull();
    const v = serverFactsOut(vercel);
    expect(v).toMatchObject({ payment_required_kind: "hosting_or_quota_message", payment_required_evidence: "DEPLOYMENT_DISABLED", payment: null, payment_scheme: null });
    expect(serverFactsOut(generic)).toMatchObject({ payment_required_kind: "generic", payment: null });
    expect(serverFactsOut(notFound)).toMatchObject({ payment_required_kind: null, payment_required_evidence: null });
    const idx: ServersIndex = { generated: "g", latestRun: "2027-01-01", latestScan: "2027-01-01", baselineScan: "2026-12-19", methodUrl: "m", servers: [vercel] };
    const out = checkMcpServerOut("https://off.vercelhost-mcp.com/mcp", idx, { server: vercel, score: 1, others: [] }, "live");
    expect(checkMcpServerOutput.safeParse(out).success).toBe(true);
    expect(out.server).toMatchObject({ payment_required_kind: "hosting_or_quota_message" });
  });

  it("text reply", () => {
    expect(formatServer(vercel, "m")).toContain('HTTP 402 kind: hosting_or_quota_message (no payment terms; the answer reads as a hosting platform or quota message about the server\'s own account, matched "DEPLOYMENT_DISABLED")');
    expect(formatServer(generic, "m")).toContain("HTTP 402 kind: generic");
    const t = formatServer(offer, "m");
    expect(t).not.toContain("HTTP 402 kind:");
    expect(t).toContain("with a payment offer");
    expect(formatServer(notFound, "m")).not.toContain("HTTP 402 kind");
  });
});

describe("diagnose_mcp_connection", () => {
  beforeEach(() => resetMemoryLimiter());
  afterEach(() => vi.unstubAllGlobals());
  const allow: RateLimiter = { limit: async () => ({ success: true }) };

  it("scan findings say what the 402 was", () => {
    expect(scanFindings(vercel)[0].fact).toContain("HTTP 402 without payment terms, a hosting platform or quota message about the server's own account (matched \"DEPLOYMENT_DISABLED\"); there is no offer to pay");
    expect(scanFindings(generic)[0].fact).toContain("HTTP 402 without payment terms, with no hosting or quota marker in the answer");
    expect(scanFindings(credits).map((x) => x.code)).toEqual(["needs_auth", "http_error"]);
    expect(scanFindings(offer)[0].code).toBe("payment_required");
  });

  it("server block and live probe carry the kind", async () => {
    const index: ServersIndex = { generated: "g", latestRun: "2027-01-01", latestScan: "2027-01-01", baselineScan: "2026-12-19", methodUrl: "m", servers: [vercel, offer] };
    const base = "http://kind-1.test/latest/servers.json";
    const fetcher = (async (input: RequestInfo | URL) => {
      const u = String(input);
      if (u === base) return new Response(JSON.stringify(index));
      if (u.startsWith("http://")) return new Response("missing", { status: 404 });
      return new Response("Payment required", { status: 402, headers: { "x-vercel-error": "DEPLOYMENT_DISABLED" } });
    }) as typeof fetch;
    vi.stubGlobal("fetch", fetcher);
    const r = await diagnoseMcpConnection("https://off.vercelhost-mcp.com/mcp", { serversUrl: base, live: true, limiter: allow, fetcher });
    const sc = r.structuredContent;
    expect(sc.server).toMatchObject({ payment_required_kind: "hosting_or_quota_message", payment_required_evidence: "DEPLOYMENT_DISABLED" });
    expect(sc.live_probe).toMatchObject({ payment_required_kind: "hosting_or_quota_message" });
    expect(sc.live_probe.payment_required_evidence).toContain("DEPLOYMENT_DISABLED");
    expect(sc.fix_hints.map((h) => h.code)).not.toContain("x402_payment");
    expect(diagnoseOutput.safeParse(sc).success).toBe(true);

    const paidFetch = (async () => new Response(JSON.stringify({ x402Version: 1, accepts: [] }), { status: 402 })) as typeof fetch;
    const p = await liveProbe("https://paid.x402data.com/mcp", undefined, { limiter: allow, fetcher: paidFetch });
    expect(p.probe).toMatchObject({ payment_required_kind: "payment_offer", payment_required_evidence: null });
    const gen = await liveProbe("https://app.generic402-mcp.com/mcp", undefined, { limiter: allow, fetcher: (async () => new Response('{"error":{"code":"402","message":"Payment required"}}', { status: 402 })) as typeof fetch });
    expect(gen.probe.payment_required_kind).toBe("generic");
  });
});
