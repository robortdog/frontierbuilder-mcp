/**
 * Minimal, read-only MCP probe. Sends ONLY:
 *   initialize -> notifications/initialized -> tools/list (following nextCursor)
 * over streamable-http or legacy HTTP+SSE. Never calls tools/call or anything else.
 */
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import type { McpTool } from "./checks.ts";
import { factsFromRpcError, parsePaymentRequired, paymentChallenge } from "./payments.ts";
import type { PaymentFacts } from "../../src/paymentfacts.ts";

export const USER_AGENT = "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)";

/** Our own MCP hosts: probes of these send X-FB-Test: 1 so the call counter files them as test traffic. */
const OWN_MCP_HOSTS = new Set(["mcp.frontierbuilder.ai"]);
export const ownTestHeaders = (host: string): Record<string, string> => (OWN_MCP_HOSTS.has(host.toLowerCase()) ? { "x-fb-test": "1" } : {});
export const PROTOCOL_VERSION = "2025-11-25";
/**
 * MCP 2026-07-28 ("modern"): no initialize, no sessions; every request carries MCP-Protocol-Version and Mcp-Method
 * headers and the version, client info and capabilities in params._meta; server/discover returns identity and
 * capabilities. Used only when a server's answer to the legacy probe says it speaks this revision (added 2027-01-01).
 */
export const MODERN_PROTOCOL_VERSION = "2026-07-28";
const CLIENT_INFO = { name: "frontierbuilder-mcp-audit", version: "0.1.0" };
export const modernMeta = (version = MODERN_PROTOCOL_VERSION) => ({
  "io.modelcontextprotocol/protocolVersion": version,
  "io.modelcontextprotocol/clientInfo": CLIENT_INFO,
  "io.modelcontextprotocol/clientCapabilities": {},
});
const MAX_BODY_BYTES = 8 * 1024 * 1024;
const MAX_PAGES = 50;
const MAX_REDIRECTS = 3;

/**
 * payment_required (added 2027-01-01): HTTP 402 that carries a payment offer for the caller (x402 `PAYMENT-REQUIRED`
 * header or body, an `accepts` list, or a `payment_required` code). A 402 from a hosting platform that disabled the
 * project (Vercel DEPLOYMENT_DISABLED, quota notices) has no offer and stays `error`.
 */
export type ProbeStatus = "ok" | "auth_required" | "payment_required" | "unreachable" | "error" | "skipped";

export interface ProbeResult {
  status: ProbeStatus;
  reason?: string;
  transport: "streamable-http" | "sse";
  finalUrl?: string;
  httpStatus?: number;
  protocolVersion?: string;
  serverInfo?: { name?: string; version?: string; title?: string };
  instructionsChars?: number;
  /** initialize `instructions` text (in memory only: callers keep the rule hits, not the text). */
  instructions?: string;
  tools?: McpTool[];
  pages?: number;
  ms: number;
  /** Time for the initialize request (and, for legacy SSE, opening the stream), ms. */
  initializeMs?: number;
  /** Time for all tools/list pages, ms. */
  toolsListMs?: number;
  /** Only when refused (401/403 or WWW-Authenticate): what the server itself advertised. */
  auth?: AuthAdvertised;
  /** Only for payment_required: what the 402 offered (facts only, nothing is paid). */
  payment?: PaymentAdvertised;
  /** Set when the registry's transport answered 404/405 and the other transport answered instead (2027-01-01). */
  fallbackFrom?: "streamable-http" | "sse";
  /**
   * CDN / edge providers proven by a documented response header on any answer of this probe (see edgeProviders;
   * added 2027-01-01). [] = the server answered over HTTP but no such header was seen (unknown, not "none");
   * undefined = no HTTP answer at all. Only provider names are kept, never header values.
   */
  edge?: string[];
}

// ---------------------------------------------------------------------------
// CDN / edge provider from documented response headers (2027-01-01)
// ---------------------------------------------------------------------------

/**
 * Providers and the header each one documents on responses it serves. Only these count: no IP ranges, no
 * geolocation, no guessing from a generic `server` or `via` value.
 *   cloudflare        CF-Ray                          https://developers.cloudflare.com/fundamentals/reference/http-headers/
 *   vercel            X-Vercel-Id                     https://vercel.com/docs/headers/response-headers
 *   fastly            X-Served-By: cache-<node>-<POP> https://www.fastly.com/documentation/reference/http/http-headers/X-Served-By/
 *   cloudfront        X-Amz-Cf-Id / X-Amz-Cf-Pop      https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/RequestAndResponseBehaviorCustomOrigin.html
 *   netlify           X-Nf-Request-Id                 https://docs.netlify.com/ (request id header on every Netlify response)
 *   fly               Fly-Request-Id                  https://fly.io/docs/networking/request-headers/
 *   render            Rndr-Id                         https://render.com/docs/ (request id header on every Render response)
 *   azure-front-door  X-Azure-Ref                     https://learn.microsoft.com/azure/frontdoor/front-door-http-headers-protocol
 */
export const EDGE_HEADERS: { provider: string; test: (h: Headers) => boolean }[] = [
  { provider: "cloudflare", test: (h) => h.has("cf-ray") },
  { provider: "vercel", test: (h) => h.has("x-vercel-id") },
  { provider: "fastly", test: (h) => /^cache-[a-z0-9]+(-[a-z0-9]+)*(\s*,\s*cache-[a-z0-9-]+)*$/i.test((h.get("x-served-by") ?? "").trim()) },
  { provider: "cloudfront", test: (h) => h.has("x-amz-cf-id") || h.has("x-amz-cf-pop") },
  { provider: "netlify", test: (h) => h.has("x-nf-request-id") },
  { provider: "fly", test: (h) => h.has("fly-request-id") },
  { provider: "render", test: (h) => h.has("rndr-id") },
  { provider: "azure-front-door", test: (h) => h.has("x-azure-ref") },
];

export const EDGE_PROVIDERS = EDGE_HEADERS.map((e) => e.provider);

/** Providers whose documented header is on this response (several when one sits in front of another). */
export function edgeProviders(h: Headers): string[] {
  return EDGE_HEADERS.filter((e) => e.test(h)).map((e) => e.provider);
}

/**
 * What an HTTP 402 offered. `x402` = x402 protocol (PAYMENT-REQUIRED header or x402Version in the body).
 * `requirements` (added 2027-01-01): the published terms, parsed as published (audit/src/payments.ts); absent when the
 * answer carried no readable `accepts` list.
 */
export interface PaymentAdvertised { scheme: "x402" | "other"; requirements?: PaymentFacts }

/** Auth the server advertised when it refused us. We never send credentials. */
export interface AuthAdvertised {
  /** Challenge schemes from WWW-Authenticate, e.g. ["Bearer"]. */
  schemes: string[];
  /** resource_metadata URL from the Bearer challenge (RFC 9728), if any. */
  resourceMetadata?: string;
  /** authorization_servers (origins) from that published protected-resource metadata, if it was fetched. */
  authorizationServers?: string[];
  /** Why the metadata could not be read, if it was advertised but not usable. */
  metadataError?: string;
  /** OAuth discovery check (authcheck.ts, added 2026-12-29): read-only GETs of the published metadata, no login. */
  check?: import("./authcheck.ts").AuthCheck;
}

class ProbeError extends Error {
  wwwAuthenticate?: string;
  payment?: PaymentAdvertised;
  constructor(public status: ProbeStatus, message: string, public httpStatus?: number, public retryable = false) {
    super(message);
  }
}

const authError = (msg: string, res: Response) => {
  const e = new ProbeError("auth_required", msg, res.status);
  e.wwwAuthenticate = res.headers.get("www-authenticate") ?? undefined;
  return e;
};

/**
 * Parse a WWW-Authenticate header into challenges (RFC 9110 11.6.1), lenient.
 * `Bearer realm="x", resource_metadata="https://..", Basic` -> [{scheme:"Bearer",params:{realm,resource_metadata}},{scheme:"Basic",params:{}}]
 */
export function parseWwwAuthenticate(h: string): { scheme: string; params: Record<string, string> }[] {
  const out: { scheme: string; params: Record<string, string> }[] = [];
  const tok = /[A-Za-z0-9!#$%&'*+.^_`|~-]+/y;
  let i = 0;
  const skip = () => { while (i < h.length && /[\s,]/.test(h[i])) i++; };
  for (;;) {
    skip();
    if (i >= h.length) break;
    tok.lastIndex = i;
    const m = tok.exec(h);
    if (!m) { i++; continue; }
    i = tok.lastIndex;
    let j = i;
    while (j < h.length && h[j] === " ") j++;
    if (h[j] === "=" && out.length && h[j + 1] !== "=") {
      i = j + 1;
      while (i < h.length && h[i] === " ") i++;
      let v = "";
      if (h[i] === '"') {
        i++;
        while (i < h.length && h[i] !== '"') { if (h[i] === "\\" && i + 1 < h.length) i++; v += h[i++]; }
        i++;
      } else {
        const st = i;
        while (i < h.length && !/[\s,]/.test(h[i])) i++;
        v = h.slice(st, i);
      }
      out[out.length - 1].params[m[0].toLowerCase()] = v;
    } else if (h[j] === "=") {
      // token68 (e.g. `Negotiate abc==`): skip it
      i = j; while (i < h.length && h[i] === "=") i++;
    } else {
      out.push({ scheme: m[0], params: {} });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public-host guard
// ---------------------------------------------------------------------------

function ipv4Private(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || // CGNAT
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19))
  );
}

export function isPrivateIp(ip: string): boolean {
  if (isIP(ip) === 4) return ipv4Private(ip);
  const v = ip.toLowerCase();
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
  if (mapped) return ipv4Private(mapped[1]);
  return v === "::" || v === "::1" || v.startsWith("fc") || v.startsWith("fd") || v.startsWith("fe8") ||
    v.startsWith("fe9") || v.startsWith("fea") || v.startsWith("feb") || v.startsWith("ff");
}

const hostCache = new Map<string, Promise<string | null>>();

/** Returns null if the host is public, else a reason string. */
export function checkPublicHost(hostname: string): Promise<string | null> {
  const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  let p = hostCache.get(h);
  if (!p) {
    p = (async () => {
      if (h === "localhost" || /\.(localhost|local|internal|lan|home|corp|intranet)$/.test(h)) return `non-public hostname ${h}`;
      if (isIP(h)) return isPrivateIp(h) ? `private IP ${h}` : null;
      try {
        const addrs = await lookup(h, { all: true });
        const bad = addrs.find((a) => isPrivateIp(a.address));
        return bad ? `resolves to private IP ${bad.address}` : null;
      } catch (e) {
        return `dns: ${(e as NodeJS.ErrnoException).code ?? (e as Error).message}`;
      }
    })();
    hostCache.set(h, p);
  }
  return p;
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

export interface HttpOpts {
  method: "GET" | "POST";
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
  /** Collects the edge providers of the final (non-redirect) response (edgeProviders). */
  edge?: Set<string>;
}

export async function guardedFetch(url: string, o: HttpOpts): Promise<{ res: Response; url: string }> {
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const u = new URL(current);
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new ProbeError("skipped", `unsupported scheme ${u.protocol}`);
    const bad = await checkPublicHost(u.hostname);
    if (bad) throw new ProbeError(bad.startsWith("dns:") ? "unreachable" : "skipped", bad);
    let res: Response;
    try {
      res = await fetch(current, {
        method: o.method,
        headers: { "user-agent": USER_AGENT, ...ownTestHeaders(u.hostname), ...o.headers },
        body: o.body,
        redirect: "manual",
        signal: AbortSignal.timeout(o.timeoutMs),
      });
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const msg = err.name === "TimeoutError" ? "timeout" : (err.cause?.code ?? err.cause?.message ?? err.message);
      throw new ProbeError("unreachable", msg, undefined, true);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      await res.body?.cancel().catch(() => {});
      current = new URL(res.headers.get("location")!, current).toString();
      continue;
    }
    if (o.edge) for (const p of edgeProviders(res.headers)) o.edge.add(p);
    return { res, url: current };
  }
  throw new ProbeError("error", "too many redirects");
}

export async function readCapped(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      throw new ProbeError("error", `response larger than ${MAX_BODY_BYTES} bytes`);
    }
    chunks.push(value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

interface SseEvent { event: string; data: string }

/** Incremental SSE parser over a fetch body. */
async function* sseEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BODY_BYTES) throw new ProbeError("error", "SSE stream too large");
      buf += dec.decode(value, { stream: true }).replace(/\r\n?/g, "\n");
      let idx: number;
      while ((idx = buf.indexOf("\n\n")) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of block.split("\n")) {
          if (line.startsWith(":")) continue;
          const c = line.indexOf(":");
          const field = c < 0 ? line : line.slice(0, c);
          const val = c < 0 ? "" : line.slice(c + 1).replace(/^ /, "");
          if (field === "event") event = val;
          else if (field === "data") data.push(val);
        }
        if (data.length) yield { event, data: data.join("\n") };
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
}

const AUTH_RE = /\b(unauthori[sz]ed|unauthenticated|authenticat|authoriz|api[ _-]?key|access[ _-]?token|bearer|forbidden|oauth|login required|credentials?)\b/i;

function authFromResponse(res: Response): boolean {
  return res.status === 401 || res.status === 403 || !!res.headers.get("www-authenticate");
}

/**
 * HTTP 402 with a payment offer for the caller -> its scheme; null for a 402 without one (a hosting platform that
 * disabled the project: Vercel `X-Vercel-Error: DEPLOYMENT_DISABLED`, quota notices). Reads headers and body text only.
 */
export function paymentOffer(headers: Headers, body: string): PaymentAdvertised | null {
  if (headers.get("x-vercel-error")) return null;
  const challenge = paymentChallenge(parseWwwAuthenticate(headers.get("www-authenticate") ?? ""));
  if (headers.get("payment-required") || headers.get("x-payment-required") || /"x402Version"|\bx402\b/i.test(body) || challenge?.scheme.toLowerCase() === "x402") return { scheme: "x402" };
  if (/"accepts"\s*:\s*[[{]/.test(body) || /\bpayment_required\b/i.test(body) || challenge) return { scheme: "other" };
  return null;
}

/** Error for a non-2xx answer; a 402 with a payment offer becomes payment_required. */
function httpError(step: string, res: Response, text: string): ProbeError {
  const short = text.slice(0, 200).replace(/\s+/g, " ");
  if (res.status === 402) {
    const offer = paymentOffer(res.headers, text);
    if (offer) {
      const e = new ProbeError("payment_required", `${step}: HTTP 402${offer.scheme === "x402" ? " (x402)" : ""} ${short}`.trim(), 402);
      const requirements = parsePaymentRequired(res.headers, text, parseWwwAuthenticate(res.headers.get("www-authenticate") ?? ""));
      e.payment = requirements ? { ...offer, requirements } : offer;
      return e;
    }
  }
  const status: ProbeStatus = AUTH_RE.test(short) ? "auth_required" : "error";
  return new ProbeError(status, `${step}: HTTP ${res.status} ${short}`.trim(), res.status, res.status >= 500 || res.status === 429);
}

interface JsonRpcResponse { jsonrpc: "2.0"; id?: number | string; result?: any; error?: { code: number; message: string; data?: unknown } }

function checkRpc(msg: JsonRpcResponse, step: string): any {
  if (msg.error) {
    // x402 MCP transport: JSON-RPC error 402 / -32042 whose data is a PaymentRequired object (added 2027-01-01).
    const requirements = factsFromRpcError(msg.error);
    if (requirements) {
      const e = new ProbeError("payment_required", `${step}: JSON-RPC ${msg.error.code} payment required (x402)`.slice(0, 300));
      e.payment = { scheme: requirements.protocol === "x402" ? "x402" : "other", requirements };
      throw e;
    }
    const text = `${step}: JSON-RPC ${msg.error.code} ${msg.error.message}`;
    throw new ProbeError(AUTH_RE.test(msg.error.message ?? "") ? "auth_required" : "error", text.slice(0, 300));
  }
  return msg.result;
}

// ---------------------------------------------------------------------------
// Transports
// ---------------------------------------------------------------------------

interface Session {
  request(method: string, params: unknown, id: number): Promise<JsonRpcResponse>;
  notify(method: string): Promise<void>;
  close(): Promise<void>;
  finalUrl: string;
  httpStatus?: number;
  setProtocolVersion(v: string): void;
}

async function streamableSession(url: string, timeoutMs: number, modern?: string, edge?: Set<string>): Promise<Session> {
  let sessionId: string | undefined;
  // Sent on initialize too (the version we ask for in the body), then the negotiated one: a few servers reject an
  // initialize without it (2027-01-01 error sample). Servers that do not need it on initialize ignore it.
  let protocolVersion: string | undefined = PROTOCOL_VERSION;
  let endpoint = url;
  const s: Session = {
    finalUrl: url,
    setProtocolVersion: (v) => { protocolVersion = v; },
    async request(method, params, id) {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      };
      if (modern) {
        // 2026-07-28: version header must match params._meta; Mcp-Method names the method; no session ids.
        headers["mcp-protocol-version"] = modern;
        headers["mcp-method"] = method;
        const p = (params ?? {}) as Record<string, unknown>;
        params = { ...p, _meta: { ...(p._meta as object | undefined), ...modernMeta(modern) } };
      } else {
        if (sessionId) headers["mcp-session-id"] = sessionId;
        if (protocolVersion) headers["mcp-protocol-version"] = protocolVersion;
      }
      const { res, url: final } = await guardedFetch(endpoint, {
        method: "POST", headers, timeoutMs, body: JSON.stringify({ jsonrpc: "2.0", id, method, params }), edge,
      });
      endpoint = final;
      s.finalUrl = final;
      s.httpStatus = res.status;
      if (res.status === 402) {
        // A 402 can carry a payment offer and a WWW-Authenticate payment challenge together: the offer wins.
        const text = await readCapped(res).catch(() => "");
        if (paymentOffer(res.headers, text)) throw httpError(method, res, text);
        if (authFromResponse(res)) throw authError(`${method}: HTTP ${res.status}${res.headers.get("www-authenticate") ? " + WWW-Authenticate" : ""}`, res);
        throw httpError(method, res, text);
      }
      if (authFromResponse(res)) {
        await res.body?.cancel().catch(() => {});
        throw authError(`${method}: HTTP ${res.status}${res.headers.get("www-authenticate") ? " + WWW-Authenticate" : ""}`, res);
      }
      if (!res.ok) throw httpError(method, res, await readCapped(res).catch(() => ""));
      const sid = res.headers.get("mcp-session-id");
      if (sid) sessionId = sid;
      const ct = res.headers.get("content-type") ?? "";
      if (ct.includes("text/event-stream")) {
        if (!res.body) throw new ProbeError("error", `${method}: empty SSE body`);
        for await (const ev of sseEvents(res.body)) {
          if (ev.event !== "message") continue;
          let msg: JsonRpcResponse;
          try { msg = JSON.parse(ev.data); } catch { continue; }
          if (msg && msg.id === id) return msg;
        }
        throw new ProbeError("error", `${method}: SSE stream ended without response`);
      }
      const text = await readCapped(res);
      let msg: any;
      try { msg = JSON.parse(text); } catch {
        throw new ProbeError(/<html/i.test(text) ? "error" : "error", `${method}: non-JSON response (${ct || "no content-type"}) ${text.slice(0, 80).replace(/\s+/g, " ")}`);
      }
      if (Array.isArray(msg)) msg = msg.find((m) => m?.id === id) ?? msg[0];
      if (!msg || typeof msg !== "object") throw new ProbeError("error", `${method}: invalid JSON-RPC response`);
      return msg as JsonRpcResponse;
    },
    async notify(method) {
      const headers: Record<string, string> = {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      };
      if (sessionId) headers["mcp-session-id"] = sessionId;
      if (protocolVersion) headers["mcp-protocol-version"] = protocolVersion;
      try {
        const { res } = await guardedFetch(endpoint, { method: "POST", headers, timeoutMs, body: JSON.stringify({ jsonrpc: "2.0", method }) });
        await res.body?.cancel().catch(() => {});
      } catch {
        // Notification failures are not fatal; tools/list will tell.
      }
    },
    async close() {},
  };
  return s;
}

/** Legacy HTTP+SSE transport (2024-11-05): GET stream -> `endpoint` event -> POST messages. */
async function sseSession(url: string, timeoutMs: number, edge?: Set<string>): Promise<Session> {
  const { res, url: final } = await guardedFetch(url, { method: "GET", headers: { accept: "text/event-stream" }, timeoutMs: timeoutMs * 6, edge });
  if (res.status === 402) {
    const text = await readCapped(res).catch(() => "");
    if (paymentOffer(res.headers, text)) throw httpError("GET sse", res, text);
    if (authFromResponse(res)) throw authError(`GET sse: HTTP ${res.status}`, res);
    throw httpError("GET sse", res, text);
  }
  if (authFromResponse(res)) {
    await res.body?.cancel().catch(() => {});
    throw authError(`GET sse: HTTP ${res.status}`, res);
  }
  if (!res.ok || !res.body) {
    const e = httpError("GET sse", res, await readCapped(res).catch(() => ""));
    if (res.status === 429) e.retryable = false; // as before for the SSE GET: 5xx retried, 429 not
    throw e;
  }
  const events = sseEvents(res.body);
  const next = async (ms: number): Promise<SseEvent> => {
    let timer: NodeJS.Timeout | undefined;
    const t = new Promise<never>((_, rej) => { timer = setTimeout(() => rej(new ProbeError("unreachable", "timeout", undefined, true)), ms); });
    try {
      const r = await Promise.race([events.next(), t]);
      if (r.done) throw new ProbeError("error", "SSE stream closed");
      return r.value;
    } finally { clearTimeout(timer); }
  };
  let ev = await next(timeoutMs);
  while (ev.event !== "endpoint") ev = await next(timeoutMs);
  const endpoint = new URL(ev.data.trim(), final).toString();
  if (new URL(endpoint).hostname !== new URL(final).hostname) {
    const bad = await checkPublicHost(new URL(endpoint).hostname);
    if (bad) throw new ProbeError("skipped", `endpoint ${bad}`);
  }
  const post = async (body: unknown) => {
    const { res: r } = await guardedFetch(endpoint, {
      method: "POST", headers: { "content-type": "application/json" }, timeoutMs, body: JSON.stringify(body), edge,
    });
    if (authFromResponse(r) && r.status !== 402) { await r.body?.cancel().catch(() => {}); throw authError(`POST sse endpoint: HTTP ${r.status}`, r); }
    const text = await readCapped(r).catch(() => "");
    if (r.status === 402 && !paymentOffer(r.headers, text) && authFromResponse(r)) throw authError(`POST sse endpoint: HTTP ${r.status}`, r);
    if (!r.ok) {
      if (r.status === 402 && paymentOffer(r.headers, text)) throw httpError("POST sse endpoint", r, text);
      throw new ProbeError("error", `POST sse endpoint: HTTP ${r.status} ${text.slice(0, 120)}`, r.status);
    }
    return text;
  };
  const s: Session = {
    finalUrl: final,
    httpStatus: res.status,
    setProtocolVersion: () => {},
    async request(method, params, id) {
      const direct = await post({ jsonrpc: "2.0", id, method, params });
      // A few servers answer inline instead of on the stream.
      try { const m = JSON.parse(direct); if (m?.id === id) return m; } catch {}
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const e = await next(Math.max(1, deadline - Date.now()));
        if (e.event !== "message") continue;
        try { const m = JSON.parse(e.data); if (m?.id === id) return m; } catch {}
      }
    },
    async notify(method) { await post({ jsonrpc: "2.0", method }).catch(() => {}); },
    async close() { await events.return(undefined).catch(() => {}); },
  };
  return s;
}

// ---------------------------------------------------------------------------
// Probe
// ---------------------------------------------------------------------------

export interface ProbeOptions {
  timeoutMs?: number;
  retries?: number;
  /**
   * When refused with a Bearer challenge that names its own resource_metadata URL (RFC 9728), read that one
   * published document (single GET, no credentials) to record its authorization_servers. Never guesses paths.
   */
  readAuthMetadata?: boolean;
  /** Try the other transport when the registry's answers 404/405 (default true). */
  fallback?: boolean;
  /** Retry in MCP 2026-07-28 when the legacy answer says the server speaks it (default true). */
  modern?: boolean;
}

const MAX_META_BYTES = 64 * 1024;

/** Read the protected-resource metadata the server itself advertised. One GET, no credentials, public hosts only. */
async function readResourceMetadata(url: string, timeoutMs: number): Promise<{ authorizationServers?: string[]; error?: string }> {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return { error: "resource_metadata is not https" };
    const { res } = await guardedFetch(url, { method: "GET", headers: { accept: "application/json" }, timeoutMs });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return { error: `HTTP ${res.status}` }; }
    const len = Number(res.headers.get("content-length") ?? 0);
    if (len > MAX_META_BYTES) { await res.body?.cancel().catch(() => {}); return { error: "metadata too large" }; }
    const text = await readCapped(res);
    if (text.length > MAX_META_BYTES) return { error: "metadata too large" };
    const j = JSON.parse(text) as { authorization_servers?: unknown };
    const as = Array.isArray(j.authorization_servers)
      ? [...new Set(j.authorization_servers.filter((x): x is string => typeof x === "string").map((x) => { try { return new URL(x).origin; } catch { return null; } }).filter((x): x is string => !!x && x !== "null"))].slice(0, 5)
      : [];
    return as.length ? { authorizationServers: as } : { error: "no authorization_servers" };
  } catch (e) {
    return { error: (e as Error).message.slice(0, 120) };
  }
}

export async function describeAuth(wwwAuthenticate: string | undefined, opts: { readAuthMetadata?: boolean; timeoutMs: number }): Promise<AuthAdvertised> {
  const ch = wwwAuthenticate ? parseWwwAuthenticate(wwwAuthenticate) : [];
  const seen = new Set<string>();
  const schemes: string[] = [];
  for (const c of ch) { const k = c.scheme.toLowerCase(); if (!seen.has(k)) { seen.add(k); schemes.push(k === "bearer" ? "Bearer" : k === "basic" ? "Basic" : c.scheme); } }
  const rm = ch.find((c) => c.params.resource_metadata)?.params.resource_metadata;
  const out: AuthAdvertised = { schemes };
  if (rm) {
    try { out.resourceMetadata = new URL(rm).toString(); } catch { out.metadataError = "invalid resource_metadata URL"; }
    if (out.resourceMetadata && opts.readAuthMetadata) {
      const m = await readResourceMetadata(out.resourceMetadata, opts.timeoutMs);
      if (m.authorizationServers) out.authorizationServers = m.authorizationServers;
      if (m.error) out.metadataError = m.error;
    }
  }
  return out;
}

/** The first request of a transport (initialize POST / SSE GET) answered 404 or 405: nothing is served there on it. */
export const wrongTransport = (p: Pick<ProbeResult, "status" | "httpStatus" | "reason">) =>
  p.status === "error" && (p.httpStatus === 404 || p.httpStatus === 405) && /^(initialize|GET sse): HTTP 40[45]\b/.test(p.reason ?? "");

/**
 * The legacy (initialize) probe was answered in a way only a 2026-07-28 server answers: UnsupportedProtocolVersionError
 * (-32022), a HeaderMismatch (-32020), a complaint about Mcp-Method / request _meta / the 2026-07-28 version, or
 * initialize answered 404 with JSON-RPC -32601 (method not found; a legacy 404 has no such body).
 */
export const modernHint = (p: Pick<ProbeResult, "status" | "reason">) => {
  const r = p.reason ?? "";
  if (p.status !== "error" || !/^(initialize|tools\/list):/.test(r)) return false;
  if (/^initialize: HTTP 404 .*"code"\s*:\s*-32601\b/.test(r)) return true;
  return /-3202[02]\b|2026-07-28|Mcp-Method|_meta|request metadata|header mismatch|unsupported (mcp )?protocol version|unsupported_protocol_version/i.test(r);
};

/**
 * MCP 2026-07-28 probe over streamable HTTP: server/discover (identity, instructions), then tools/list following
 * nextCursor, each with the revision's headers and _meta. Read-only like the legacy probe; no retry.
 */
export async function probeModern(url: string, opts: ProbeOptions = {}): Promise<ProbeResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const t0 = Date.now();
  const out: ProbeResult = { status: "error", transport: "streamable-http", ms: 0, protocolVersion: MODERN_PROTOCOL_VERSION };
  const edge = new Set<string>();
  let session: Session | undefined;
  try {
    session = await streamableSession(url, timeoutMs, MODERN_PROTOCOL_VERSION, edge);
    // server/discover is optional for clients; a few servers answer it "method not found" (-32601, HTTP 404) yet
    // serve tools/list, so that answer is not fatal (no server info then). Any other failure is.
    let disc: any = null;
    try {
      disc = checkRpc(await session.request("server/discover", {}, 1), "server/discover");
    } catch (e) {
      if (!(e instanceof ProbeError && e.status === "error" && /-32601\b|method not (found|supported)|unknown method/i.test(e.message))) throw e;
    }
    out.initializeMs = Date.now() - t0;
    const info = disc?._meta?.["io.modelcontextprotocol/serverInfo"] ?? disc?.serverInfo;
    if (info && typeof info === "object") out.serverInfo = { name: info.name, version: info.version, title: info.title };
    if (typeof disc?.instructions === "string") { out.instructions = disc.instructions; out.instructionsChars = disc.instructions.length; }
    const tools: McpTool[] = [];
    let cursor: string | undefined;
    let pages = 0;
    const tList = Date.now();
    do {
      const r = checkRpc(await session.request("tools/list", cursor ? { cursor } : {}, 2 + pages), "tools/list");
      pages++;
      if (!r || !Array.isArray(r.tools)) throw new ProbeError("error", "tools/list: result.tools missing");
      tools.push(...r.tools.filter((t: unknown) => t && typeof (t as McpTool).name === "string"));
      cursor = typeof r.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
    } while (cursor && pages < MAX_PAGES);
    out.toolsListMs = Date.now() - tList;
    return { ...out, status: "ok", tools, pages, finalUrl: session.finalUrl, httpStatus: session.httpStatus, ms: Date.now() - t0, edge: [...edge].sort() };
  } catch (e) {
    const pe = e instanceof ProbeError ? e : new ProbeError("error", (e as Error).message ?? String(e));
    const refused = pe.status === "auth_required" && (pe.httpStatus === 401 || pe.httpStatus === 403 || !!pe.wwwAuthenticate);
    const httpStatus = pe.httpStatus ?? session?.httpStatus;
    return {
      ...out,
      ...(refused ? { auth: await describeAuth(pe.wwwAuthenticate, { readAuthMetadata: opts.readAuthMetadata, timeoutMs }) } : {}),
      ...(pe.payment ? { payment: pe.payment } : {}),
      ...(httpStatus !== undefined || edge.size ? { edge: [...edge].sort() } : {}),
      status: pe.status, reason: pe.message.slice(0, 300), httpStatus, finalUrl: session?.finalUrl, ms: Date.now() - t0,
    };
  }
}

/**
 * Probe with the registry's transport; if its first request answers 404/405, try the other transport once (no retry,
 * same read-only requests). The other transport's answer is kept only if it is one (ok, auth_required or
 * payment_required), with `transport` = the one that answered and `fallbackFrom` = the registry's.
 */
export async function probe(url: string, transport: "streamable-http" | "sse", opts: ProbeOptions = {}): Promise<ProbeResult> {
  const first = await probeOnce(url, transport, opts);
  // The server speaks MCP 2026-07-28: ask again in that revision (streamable HTTP only). Keep it only if it answers.
  if (opts.modern !== false && modernHint(first)) {
    await new Promise((r) => setTimeout(r, 1000));
    const m = await probeModern(url, opts);
    if (m.status === "ok" || m.status === "auth_required" || m.status === "payment_required") {
      return { ...m, ...(transport !== "streamable-http" ? { fallbackFrom: transport } : {}), ms: first.ms + m.ms };
    }
    // Both failed: keep the legacy result, with what the 2026-07-28 try got (short) for diagnosis.
    return { ...first, reason: `${(first.reason ?? "").slice(0, 180)} | ${MODERN_PROTOCOL_VERSION}: ${(m.reason ?? m.status).slice(0, 110)}`, ms: first.ms + m.ms };
  }
  if (opts.fallback === false || !wrongTransport(first)) return first;
  const other = transport === "sse" ? "streamable-http" : "sse";
  await new Promise((r) => setTimeout(r, 1000));
  let alt = await probeOnce(url, other, { ...opts, retries: 0 });
  // Listed as SSE but the endpoint speaks MCP 2026-07-28 over streamable HTTP.
  if (opts.modern !== false && modernHint(alt)) {
    await new Promise((r) => setTimeout(r, 1000));
    const m = await probeModern(url, opts);
    alt = { ...m, ms: alt.ms + m.ms };
  }
  if (alt.status !== "ok" && alt.status !== "auth_required" && alt.status !== "payment_required") return first;
  return { ...alt, fallbackFrom: transport, ms: first.ms + alt.ms };
}

async function probeOnce(url: string, transport: "streamable-http" | "sse", opts: ProbeOptions): Promise<ProbeResult> {
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const retries = opts.retries ?? 1;
  const t0 = Date.now();
  let attempt = 0;
  for (;;) {
    let session: Session | undefined;
    const out: ProbeResult = { status: "error", transport, ms: 0 };
    const tAttempt = Date.now();
    const edge = new Set<string>();
    try {
      session = transport === "sse" ? await sseSession(url, timeoutMs, edge) : await streamableSession(url, timeoutMs, undefined, edge);
      const initRes = await session.request("initialize", {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "frontierbuilder-mcp-audit", version: "0.1.0" },
      }, 1);
      out.initializeMs = Date.now() - tAttempt;
      const init = checkRpc(initRes, "initialize");
      out.protocolVersion = init?.protocolVersion;
      out.serverInfo = init?.serverInfo;
      out.instructionsChars = typeof init?.instructions === "string" ? init.instructions.length : undefined;
      if (typeof init?.instructions === "string") out.instructions = init.instructions;
      if (out.protocolVersion) session.setProtocolVersion(out.protocolVersion);
      await session.notify("notifications/initialized");

      const tools: McpTool[] = [];
      let cursor: string | undefined;
      let pages = 0;
      const tList = Date.now();
      do {
        const r = checkRpc(await session.request("tools/list", cursor ? { cursor } : {}, 2 + pages), "tools/list");
        pages++;
        if (!r || !Array.isArray(r.tools)) throw new ProbeError("error", "tools/list: result.tools missing");
        tools.push(...r.tools.filter((t: unknown) => t && typeof (t as McpTool).name === "string"));
        cursor = typeof r.nextCursor === "string" && r.nextCursor ? r.nextCursor : undefined;
      } while (cursor && pages < MAX_PAGES);

      out.toolsListMs = Date.now() - tList;
      return { ...out, status: "ok", tools, pages, finalUrl: session.finalUrl, httpStatus: session.httpStatus, ms: Date.now() - t0, edge: [...edge].sort() };
    } catch (e) {
      const pe = e instanceof ProbeError ? e : new ProbeError("error", (e as Error).message ?? String(e));
      if (pe.retryable && attempt < retries) {
        attempt++;
        await session?.close();
        await new Promise((r) => setTimeout(r, 1500));
        continue;
      }
      const refused = pe.status === "auth_required" && (pe.httpStatus === 401 || pe.httpStatus === 403 || !!pe.wwwAuthenticate);
      const httpStatus = pe.httpStatus ?? session?.httpStatus;
      return {
        ...out,
        ...(refused ? { auth: await describeAuth(pe.wwwAuthenticate, { readAuthMetadata: opts.readAuthMetadata, timeoutMs }) } : {}),
        ...(pe.payment ? { payment: pe.payment } : {}),
        // An HTTP answer (any status) says which edge served it; no answer (DNS, timeout) says nothing.
        ...(httpStatus !== undefined || edge.size ? { edge: [...edge].sort() } : {}),
        status: pe.status,
        reason: pe.message.slice(0, 300),
        httpStatus,
        finalUrl: session?.finalUrl,
        ms: Date.now() - t0,
      };
    } finally {
      await session?.close();
    }
  }
}

// ---------------------------------------------------------------------------
// Latency: median of several tries (cohort only)
// ---------------------------------------------------------------------------

/** Median of the numbers (mean of the middle two for an even count), rounded to whole ms; undefined if empty. */
export function median(xs: number[]): number | undefined {
  if (!xs.length) return undefined;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

export interface LatencySample { initializeMs?: number; toolsListMs?: number; tries: number; initializeTries: number[]; toolsListTries: number[] }

/**
 * After a successful probe, run up to `extra` more back-to-back probes (same read-only requests, no retry) and
 * return the median initialize / tools/list latency over the tries that answered. Stops early when a try does not
 * answer or the server says slow down (HTTP 429 / 503), so a struggling server gets no extra load. Callers keep
 * the per-site slot for the whole sequence (one request per site at a time).
 */
export async function latencySample(
  first: ProbeResult,
  again: () => Promise<ProbeResult>,
  extra = 2,
  pauseMs = 1000,
): Promise<LatencySample> {
  const init: number[] = [], list: number[] = [];
  const add = (p: ProbeResult) => {
    if (p.initializeMs !== undefined) init.push(p.initializeMs);
    if (p.toolsListMs !== undefined) list.push(p.toolsListMs);
  };
  add(first);
  let tries = 1;
  if (first.status === "ok") {
    for (let i = 0; i < extra; i++) {
      if (pauseMs) await new Promise((r) => setTimeout(r, pauseMs));
      const p = await again();
      if (p.status !== "ok" || p.httpStatus === 429 || p.httpStatus === 503) break;
      add(p);
      tries++;
    }
  }
  return { initializeMs: median(init), toolsListMs: median(list), tries, initializeTries: init, toolsListTries: list };
}
