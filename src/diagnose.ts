// diagnose_mcp_connection (MCP tool) and GET /diagnose?server= (plain HTTP): an agent failed to connect to a remote
// MCP server; return our latest facts on why. Facts only, no scores:
//   - from our daily scan (servers.json): down (DNS, TLS, timeout, connection, HTTP 5xx / 404), needs auth (and the
//     OAuth metadata we saw), payment required (HTTP 402 offer), protocol version mismatch, transport mismatch
//     (the registry lists one transport, the other one answered), rate limited (HTTP 429), the last time it answered;
//   - optionally (live: true) a live read-only probe from the Worker: one POST initialize and/or one GET of the SSE
//     stream, plus one GET of the OAuth protected-resource metadata when the server points to it. Strict timeouts,
//     https on port 443 with public hostnames only, redirects re-checked, rate-limited per caller IP and per target
//     host. No tools/list, no tool calls, no credentials, nothing stored.
// Fix hints only when they follow from a fact (e.g. "the registry lists SSE, streamable HTTP answered").
// The caller's IP is only hashed into a rate-limit key: never logged, counted or returned.

import { z } from "zod";
import { loadServers, lookupServer, sha256Hex } from "./data";
import {
  authCheckText,
  coverage,
  coverageText,
  footer,
  isUp,
  looksLikeUrl,
  pageUrl,
  statusText,
  uptimeText,
  urlKey,
  type ServerFacts,
  type ServerMatch,
  type ServersIndex,
} from "./servers";
import { SOURCE, dataDateField, loadedFromField, sourceField } from "./structured";
import { PAYMENT_REQUIRED_KINDS, classify402, paymentRequiredKind, type PaymentRequiredKind } from "./paymentkind";

export const DIAGNOSE_PATH = "/diagnose";

/** Per-request timeout of the live probe, ms. At most MAX_LIVE_REQUESTS requests per diagnosis. */
export const LIVE_STEP_TIMEOUT_MS = 4_000;
export const MAX_LIVE_REQUESTS = 4;
const MAX_REDIRECTS = 2;
const MAX_BODY_BYTES = 16 * 1024;
/** Live probes allowed per caller IP and per target host, per minute (also the Rate Limiting binding's limit). */
export const LIVE_PROBES_PER_MINUTE = 5;
export const PROBE_USER_AGENT = "frontierbuilder-mcp-diagnose/1.0 (+https://frontierbuilder.ai/mcp/servers/#method)";
/** Protocol version the live initialize asks for (same as the daily scanner). */
export const PROBE_PROTOCOL_VERSION = "2025-11-25";

export const FINDING_CODES = [
  "answered",
  "down_dns",
  "down_tls",
  "down_timeout",
  "down_connection",
  "down_http_5xx",
  "down_http_404",
  "http_405",
  "http_error",
  "non_json_response",
  "jsonrpc_error",
  "needs_auth",
  "oauth_metadata_seen",
  "payment_required",
  "protocol_version_mismatch",
  "transport_mismatch",
  "rate_limited",
] as const;
export type FindingCode = (typeof FINDING_CODES)[number];

export const CATEGORIES = ["down", "needs_auth", "payment_required", "protocol_version_mismatch", "transport_mismatch", "rate_limited", "error", "answered"] as const;
export type Category = (typeof CATEGORIES)[number];

const CATEGORY_OF: Record<FindingCode, Category> = {
  answered: "answered",
  down_dns: "down",
  down_tls: "down",
  down_timeout: "down",
  down_connection: "down",
  down_http_5xx: "down",
  down_http_404: "down",
  http_405: "error",
  http_error: "error",
  non_json_response: "error",
  jsonrpc_error: "error",
  needs_auth: "needs_auth",
  oauth_metadata_seen: "needs_auth",
  payment_required: "payment_required",
  protocol_version_mismatch: "protocol_version_mismatch",
  transport_mismatch: "transport_mismatch",
  rate_limited: "rate_limited",
};

export const HINT_CODES = ["use_transport", "use_registry_url", "oauth_client", "oauth_preregistered_client", "x402_payment", "retry_after"] as const;
export type HintCode = (typeof HINT_CODES)[number];

export type Finding = {
  code: FindingCode;
  category: Category;
  source: "scan" | "live";
  /** Scan date (YYYY-MM-DD) or live probe time (ISO 8601). */
  observed: string;
  http_status: number | null;
  fact: string;
};

export type FixHint = {
  code: HintCode;
  hint: string;
  based_on: FindingCode[];
};

const finding = (code: FindingCode, source: "scan" | "live", observed: string, fact: string, http: number | null = null): Finding => ({
  code, category: CATEGORY_OF[code], source, observed, http_status: http, fact,
});

// ---------------------------------------------------------------------------
// Scan facts -> findings
// ---------------------------------------------------------------------------

/** UnsupportedProtocolVersion (-32022), HeaderMismatch (-32020) or a server message naming the protocol version. */
export const PROTOCOL_RE = /-3202[02]\b|unsupported[ _-](mcp[ _-])?protocol[ _-]?version|protocol[ _-]version[^.]{0,40}\bnot supported|header mismatch|\bMcp-Method\b/i;
/** initialize answered 404 with JSON-RPC -32601: only a 2026-07-28 server answers that way (see audit modernHint). */
const MODERN_404_RE = /^initialize: HTTP 404 .*"code"\s*:\s*-32601\b/;

export function httpOf(s: Pick<ServerFacts, "httpStatus" | "lastStatusDetail">): number | null {
  if (typeof s.httpStatus === "number") return s.httpStatus;
  const m = /\bHTTP (\d{3})\b/.exec(s.lastStatusDetail ?? "");
  return m ? Number(m[1]) : null;
}

/** Finding code for a failed (unreachable / error) scan, from the scanner's reason text and HTTP status. */
export function failureCode(detail: string, http: number | null, status: "unreachable" | "error"): FindingCode {
  if (PROTOCOL_RE.test(detail) || MODERN_404_RE.test(detail)) return "protocol_version_mismatch";
  if (http === 429 || /\brate limited\b/i.test(detail)) return "rate_limited";
  if (/\bdns\b|ENOTFOUND|EAI_AGAIN|ENODATA|could not resolve|\b1016\b/i.test(detail) || http === 530) return "down_dns";
  if (/\b(ssl|tls|certificate|handshake)\b|ERR_SSL|ERR_TLS|CERT_|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(detail) || http === 525 || http === 526) return "down_tls";
  if (/timeout|timed out/i.test(detail)) return "down_timeout";
  if (http !== null) {
    if (http >= 500) return "down_http_5xx";
    if (http === 404) return "down_http_404";
    if (http === 405) return "http_405";
    return "http_error";
  }
  if (/non-JSON response/i.test(detail)) return "non_json_response";
  if (/JSON-RPC -?\d+/.test(detail)) return "jsonrpc_error";
  return status === "unreachable" ? "down_connection" : "http_error";
}

const FAILURE_LABEL: Partial<Record<FindingCode, string>> = {
  down_dns: "hostname did not resolve (DNS)",
  down_tls: "TLS / certificate error",
  down_timeout: "timed out",
  down_connection: "connection failed",
  down_http_5xx: "server error (HTTP 5xx)",
  down_http_404: "HTTP 404 at the listed URL",
  http_405: "HTTP 405 (method not allowed) at the listed URL",
  http_error: "HTTP or protocol error",
  non_json_response: "answered, but not with JSON-RPC",
  jsonrpc_error: "answered with a JSON-RPC error",
  protocol_version_mismatch: "protocol version mismatch (the server named the protocol version or the 2026-07-28 request headers)",
  rate_limited: "rate limited (HTTP 429)",
};

/** How a 402 without payment terms reads, for the finding text. */
const KIND_402_LABEL: Record<PaymentRequiredKind, string> = {
  payment_offer: "a payment offer",
  hosting_or_quota_message: "a hosting platform or quota message about the server's own account",
  generic: "with no hosting or quota marker in the answer",
};

/** Control characters out, whitespace collapsed, clipped: third-party text we quote back. */
const clean = (s: string, max = 200) => s.replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function scanFindings(s: ServerFacts): Finding[] {
  const date = s.lastScanned;
  const detail = clean(s.lastStatusDetail ?? "", 300);
  const http = httpOf(s);
  const out: Finding[] = [];
  switch (s.lastStatus) {
    case "ok":
      out.push(finding("answered", "scan", date, `Our scan on ${date} got an answer to initialize and tools/list${s.auth === "none" ? " without credentials" : ""}${s.toolCount !== null ? ` (${s.toolCount} tools)` : ""}.`, http));
      break;
    case "auth_required":
      out.push(finding("needs_auth", "scan", date, `Our scan on ${date} was refused without credentials${detail ? ` (${detail})` : ""}${s.authScheme ? `; scheme the server advertised: ${clean(s.authScheme, 80)}` : ""}.`, http));
      {
        const k402 = paymentRequiredKind(s);
        if (k402 && k402.kind !== "payment_offer") out.push(finding("http_error", "scan", date, `Our scan on ${date} got HTTP 402 without payment terms, ${KIND_402_LABEL[k402.kind]}${k402.evidence ? ` (matched "${clean(k402.evidence, 80)}")` : ""}; there is no offer to pay.`, 402));
      }
      if (s.authCheck?.prmOk) out.push(finding("oauth_metadata_seen", "scan", date, `OAuth discovery on ${date} (read-only metadata GETs, no login): ${authCheckText(s.authCheck)}.`));
      break;
    case "payment_required":
      out.push(finding("payment_required", "scan", date, `Our scan on ${date} got HTTP 402 with a payment offer (${s.paymentScheme === "x402" ? "x402 protocol" : "scheme not identified"}); nothing was paid.`, http ?? 402));
      break;
    default: {
      const code = failureCode(detail, http, s.lastStatus === "unreachable" ? "unreachable" : "error");
      const k402 = paymentRequiredKind(s);
      if (k402) out.push(finding(code, "scan", date, `Our scan on ${date}: HTTP 402 without payment terms, ${KIND_402_LABEL[k402.kind]}${k402.evidence ? ` (matched "${clean(k402.evidence, 80)}")` : ""}; there is no offer to pay${detail ? ` (${detail})` : ""}.`, http));
      else out.push(finding(code, "scan", date, `Our scan on ${date}: ${FAILURE_LABEL[code] ?? statusText(s.lastStatus)}${detail ? ` (${detail})` : ""}.`, http));
    }
  }
  if (s.answeredTransport && s.answeredTransport !== s.transport) {
    out.push(finding("transport_mismatch", "scan", date, `The MCP Registry lists ${s.transport} for ${s.url}; in our scan on ${date} that transport answered 404/405 and ${s.answeredTransport} answered.`));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Live probe
// ---------------------------------------------------------------------------

export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Per-isolate fallback when no Rate Limiting binding is configured (tests, local dev): sliding one-minute window. */
const memoryHits = new Map<string, number[]>();
export function memoryLimiter(now: () => number = Date.now, perMinute = LIVE_PROBES_PER_MINUTE): RateLimiter {
  return {
    async limit({ key }) {
      const t = now();
      const hits = (memoryHits.get(key) ?? []).filter((x) => t - x < 60_000);
      if (memoryHits.size > 10_000) memoryHits.clear();
      if (hits.length >= perMinute) {
        memoryHits.set(key, hits);
        return { success: false };
      }
      hits.push(t);
      memoryHits.set(key, hits);
      return { success: true };
    },
  };
}
export const resetMemoryLimiter = () => memoryHits.clear();

/** The caller's IP from Cloudflare's header; "" when absent (tests, local dev). Used only as a hashed rate-limit key. */
export function clientIp(request: { headers: { get(name: string): string | null } } | undefined): string {
  return request?.headers.get("cf-connecting-ip")?.trim().slice(0, 64) ?? "";
}

/** Why a URL may not be probed, or null when it may: https, port 443, a public DNS hostname. */
export function probeTargetError(raw: string): string | null {
  let u: URL;
  try { u = new URL(raw); } catch { return "not a URL"; }
  if (u.protocol !== "https:") return "only https URLs are probed";
  if (u.port && u.port !== "443") return "only the default https port (443) is probed";
  if (u.username || u.password) return "URLs with credentials are not probed";
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (h.startsWith("[") || /^\d+(\.\d+){3}$/.test(h) || /^0x/i.test(h) || /^\d+$/.test(h)) return "IP-address hosts are not probed";
  if (!h.includes(".") || /(^|\.)(localhost|local|internal|lan|home|corp|intranet|arpa|test|invalid|example)$/.test(h)) return "non-public hostnames are not probed";
  return null;
}

export type ProbeStep = {
  request: "POST initialize" | "GET sse" | "GET oauth-protected-resource";
  url: string;
  http_status: number | null;
  content_type: string | null;
  ms: number;
  error: string | null;
};

export type LiveProbe = {
  status: "not_requested" | "done" | "rate_limited" | "not_allowed" | "no_url";
  /** Why the probe did not run (not_allowed / no_url / rate_limited). */
  reason: string | null;
  url: string | null;
  at: string | null;
  steps: ProbeStep[];
  /** Transport that answered the live probe: streamable-http (initialize result) or sse (event stream opened). */
  answered_transport: "streamable-http" | "sse" | null;
  protocol_version: string | null;
  server_info: { name: string; version: string | null } | null;
  /** Final URL after redirects, when it differs from `url`. */
  redirected_to: string | null;
  retry_after: string | null;
  /** What an HTTP 402 in the live probe was: payment_offer, hosting_or_quota_message or generic; null = no 402. */
  payment_required_kind: PaymentRequiredKind | null;
  /** hosting_or_quota_message only: the text that decided it. */
  payment_required_evidence: string | null;
};

export const notRequested = (): LiveProbe => ({
  status: "not_requested", reason: null, url: null, at: null, steps: [], answered_transport: null, protocol_version: null, server_info: null, redirected_to: null, retry_after: null, payment_required_kind: null, payment_required_evidence: null,
});

interface Sent { res?: Response; finalUrl: string; error?: string; timedOut?: boolean; ms: number }

/** One request with the timeout, manual redirects (each hop re-checked) and our User-Agent. Never throws. */
async function send(url: string, init: { method: "GET" | "POST"; headers: Record<string, string>; body?: string }, fetcher: typeof fetch): Promise<Sent> {
  const t0 = Date.now();
  let current = url;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const bad = probeTargetError(current);
    if (bad) return { finalUrl: current, error: `redirect target not probed: ${bad}`, ms: Date.now() - t0 };
    let res: Response;
    try {
      const host = new URL(current).hostname;
      res = await fetcher(current, {
        method: init.method,
        headers: { "user-agent": PROBE_USER_AGENT, ...(host === "mcp.frontierbuilder.ai" ? { "x-fb-test": "1" } : {}), ...init.headers },
        body: init.body,
        redirect: "manual",
        signal: AbortSignal.timeout(LIVE_STEP_TIMEOUT_MS),
      });
    } catch (e) {
      const err = e as Error & { cause?: { code?: string; message?: string } };
      const timedOut = err?.name === "TimeoutError" || err?.name === "AbortError";
      return { finalUrl: current, error: timedOut ? `timeout after ${LIVE_STEP_TIMEOUT_MS} ms` : clean(String(err?.cause?.code ?? err?.cause?.message ?? err?.message ?? e), 160), timedOut, ms: Date.now() - t0 };
    }
    const loc = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && loc) {
      await res.body?.cancel().catch(() => {});
      try { current = new URL(loc, current).toString(); } catch { return { finalUrl: current, error: "bad redirect location", ms: Date.now() - t0 }; }
      continue;
    }
    return { res, finalUrl: current, ms: Date.now() - t0 };
  }
  return { finalUrl: current, error: "too many redirects", ms: Date.now() - t0 };
}

/** Read at most MAX_BODY_BYTES (or until `stop` sees enough), within the step timeout. Never throws. */
async function readSome(res: Response, stop?: (text: string) => boolean): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let text = "";
  const deadline = Date.now() + LIVE_STEP_TIMEOUT_MS;
  try {
    while (text.length < MAX_BODY_BYTES && Date.now() < deadline) {
      let timer = undefined as unknown as ReturnType<typeof setTimeout>;
      const r = await Promise.race([
        reader.read(),
        new Promise<{ done: true; value?: undefined }>((ok) => { timer = setTimeout(() => ok({ done: true }), Math.max(1, deadline - Date.now())); }),
      ]).finally(() => clearTimeout(timer));
      if (r.done) break;
      text += dec.decode(r.value, { stream: true });
      if (stop?.(text)) break;
    }
  } catch {
    /* body error: keep what we have */
  } finally {
    reader.cancel().catch(() => {});
  }
  return text.slice(0, MAX_BODY_BYTES);
}

const stepOf = (request: ProbeStep["request"], url: string, s: Sent): ProbeStep => ({
  request, url, http_status: s.res?.status ?? null, content_type: s.res?.headers.get("content-type")?.slice(0, 100) ?? null, ms: s.ms, error: s.error ?? null,
});

/** Finding for a request that failed before any HTTP answer. */
function networkFinding(s: Sent, at: string, what: string): Finding {
  const e = s.error ?? "";
  const code: FindingCode = s.timedOut ? "down_timeout" : failureCode(e, null, "unreachable");
  return finding(code, "live", at, `Live probe ${what}: ${FAILURE_LABEL[code] ?? "failed"} (${e}).`);
}

/** x402 / other payment offer in a 402 (same rule as the scanner: a hosting platform's 402 is not an offer). */
function paymentOffer(headers: Headers, body: string): "x402" | "other" | null {
  if (headers.get("x-vercel-error")) return null;
  // Payment challenge in WWW-Authenticate (x402, the HTTP "Payment" scheme, L402 / LSAT): first token of each challenge.
  const ch = (headers.get("www-authenticate") ?? "").split(",").map((x) => x.trim().split(/\s+/)[0]?.toLowerCase() ?? "");
  if (headers.get("payment-required") || headers.get("x-payment-required") || /"x402Version"|\bx402\b/i.test(body) || ch.includes("x402")) return "x402";
  if (/"accepts"\s*:\s*[[{]/.test(body) || /\bpayment_required\b/i.test(body) || ch.some((c) => c === "payment" || c === "l402" || c === "lsat")) return "other";
  return null;
}

type Outcome = { kind: "answered" | "not_here" | "failed" | "refused" };

/** Classify a non-2xx HTTP answer into findings. Returns "not_here" for 404/405 (the other transport may answer). */
async function httpFailure(s: Sent, at: string, what: string, findings: Finding[], probe: LiveProbe, fetcher: typeof fetch, steps: ProbeStep[]): Promise<Outcome> {
  const res = s.res!;
  const st = res.status;
  const www = res.headers.get("www-authenticate");
  // A 402 with a payment offer is a payment answer even when it also carries a WWW-Authenticate challenge.
  let body402: string | null = null;
  if (st === 402) {
    body402 = await readSome(res);
    const offer = paymentOffer(res.headers, body402);
    if (offer) {
      probe.payment_required_kind = "payment_offer";
      probe.payment_required_evidence = null;
      findings.push(finding("payment_required", "live", at, `Live probe ${what}: HTTP 402 with a payment offer (${offer === "x402" ? "x402 protocol" : "scheme not identified"}); nothing was paid.`, 402));
      return { kind: "refused" };
    }
  }
  if (st === 401 || st === 403 || www) {
    const scheme = www ? clean(www.split(/[\s,]/)[0] ?? "", 30) : "";
    findings.push(finding("needs_auth", "live", at, `Live probe ${what}: HTTP ${st}${www ? ` + WWW-Authenticate (scheme ${scheme || "not named"})` : ""}: the server wants credentials.`, st));
    const m = www ? /resource_metadata="?([^",\s]+)"?/i.exec(www) : null;
    let prmUrl: string | null = null;
    try {
      prmUrl = m ? new URL(m[1], s.finalUrl).toString() : new URL("/.well-known/oauth-protected-resource", s.finalUrl).toString();
    } catch { prmUrl = null; }
    if (body402 === null) await res.body?.cancel().catch(() => {});
    if (prmUrl && steps.length < MAX_LIVE_REQUESTS && !probeTargetError(prmUrl)) {
      const p = await send(prmUrl, { method: "GET", headers: { accept: "application/json" } }, fetcher);
      steps.push(stepOf("GET oauth-protected-resource", prmUrl, p));
      if (p.res?.ok) {
        const body = await readSome(p.res);
        try {
          const j = JSON.parse(body) as { authorization_servers?: unknown };
          const as = Array.isArray(j.authorization_servers) ? j.authorization_servers.filter((x): x is string => typeof x === "string") : [];
          if (as.length) findings.push(finding("oauth_metadata_seen", "live", at, `Live probe: OAuth protected-resource metadata at ${prmUrl} (${m ? "URL from WWW-Authenticate" : "well-known URL"}) names authorization server ${clean(as[0], 200)}.`));
        } catch { /* not JSON: no OAuth finding */ }
      } else {
        await p.res?.body?.cancel().catch(() => {});
      }
    }
    return { kind: "refused" };
  }
  if (st === 402) {
    const v = res.headers.get("x-vercel-error");
    const k = classify402(false, `${v ? `X-Vercel-Error: ${v} ` : ""}${body402 ?? ""}`);
    probe.payment_required_kind = k.kind;
    probe.payment_required_evidence = k.evidence;
    findings.push(finding("http_error", "live", at, `Live probe ${what}: HTTP 402 without payment terms, ${KIND_402_LABEL[k.kind]}${k.evidence ? ` (matched "${clean(k.evidence, 80)}")` : ""}; there is no offer to pay${v ? ` (X-Vercel-Error: ${clean(v, 60)})` : ""}.`, 402));
    return { kind: "failed" };
  }
  if (st === 429) {
    const ra = res.headers.get("retry-after");
    probe.retry_after = ra ? clean(ra, 40) : null;
    await res.body?.cancel().catch(() => {});
    findings.push(finding("rate_limited", "live", at, `Live probe ${what}: HTTP 429${ra ? ` (Retry-After: ${clean(ra, 40)})` : ""}.`, 429));
    return { kind: "failed" };
  }
  if (st === 404 || st === 405) {
    const body = await readSome(res);
    if (st === 404 && what === "POST initialize" && /"code"\s*:\s*-32601\b/.test(body)) {
      findings.push(finding("protocol_version_mismatch", "live", at, `Live probe POST initialize: HTTP 404 with JSON-RPC -32601 (method not found), the answer of a server on MCP 2026-07-28, which has no initialize.`, 404));
      return { kind: "failed" };
    }
    return { kind: "not_here" };
  }
  const body = await readSome(res);
  if (PROTOCOL_RE.test(body)) {
    findings.push(finding("protocol_version_mismatch", "live", at, `Live probe ${what}: HTTP ${st}; the server's answer names the protocol version: "${clean(body, 160)}".`, st));
    return { kind: "failed" };
  }
  const code: FindingCode = st === 530 ? "down_dns" : st === 525 || st === 526 ? "down_tls" : st >= 500 ? "down_http_5xx" : "http_error";
  findings.push(finding(code, "live", at, `Live probe ${what}: HTTP ${st}${code === "down_dns" || code === "down_tls" ? ` (${FAILURE_LABEL[code]} at the server's edge)` : ""}.`, st));
  return { kind: "failed" };
}

type RpcAnswer = { result?: { protocolVersion?: unknown; serverInfo?: { name?: unknown; version?: unknown } }; error?: { code?: unknown; message?: unknown } };

async function tryStreamable(url: string, at: string, findings: Finding[], probe: LiveProbe, steps: ProbeStep[], fetcher: typeof fetch): Promise<Outcome> {
  const body = JSON.stringify({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: PROBE_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "frontierbuilder-diagnose", version: "1.0" } },
  });
  const s = await send(url, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream", "mcp-protocol-version": PROBE_PROTOCOL_VERSION }, body }, fetcher);
  steps.push(stepOf("POST initialize", url, s));
  if (s.finalUrl !== url) probe.redirected_to = s.finalUrl;
  if (!s.res) {
    findings.push(networkFinding(s, at, "POST initialize"));
    return { kind: "failed" };
  }
  if (!s.res.ok) return httpFailure(s, at, "POST initialize", findings, probe, fetcher, steps);
  const ct = s.res.headers.get("content-type") ?? "";
  const text = await readSome(s.res, ct.includes("text/event-stream") ? (t) => /\n\s*\n/.test(t.slice(t.indexOf("data:"))) && t.includes("data:") : undefined);
  let msg: RpcAnswer | null;
  try {
    const raw = ct.includes("text/event-stream")
      ? text.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).find((l) => l.startsWith("{")) ?? ""
      : text;
    const parsed: unknown = JSON.parse(raw);
    msg = (Array.isArray(parsed) ? parsed[0] : parsed) as RpcAnswer | null;
  } catch {
    findings.push(finding("non_json_response", "live", at, `Live probe POST initialize: HTTP ${s.res.status} but not a JSON-RPC answer (content-type ${clean(ct, 60) || "none"}). The URL may be a web page, not the MCP endpoint.`, s.res.status));
    return { kind: "failed" };
  }
  if (msg?.result && typeof msg.result.protocolVersion === "string") {
    probe.answered_transport = "streamable-http";
    probe.protocol_version = clean(msg.result.protocolVersion, 40);
    const si = msg.result.serverInfo;
    probe.server_info = si && typeof si.name === "string" ? { name: clean(si.name, 100), version: typeof si.version === "string" ? clean(si.version, 40) : null } : null;
    const other = probe.protocol_version !== PROBE_PROTOCOL_VERSION ? ` (we asked for ${PROBE_PROTOCOL_VERSION}; the server chose ${probe.protocol_version})` : "";
    findings.push(finding("answered", "live", at, `Live probe: initialize answered over streamable HTTP, protocol version ${probe.protocol_version}${other}.`, s.res.status));
    return { kind: "answered" };
  }
  const err = msg?.error;
  const m = err ? clean(String(err.message ?? ""), 200) : "";
  const code = err && typeof err.code === "number" ? err.code : null;
  if (err && (code === -32022 || code === -32020 || PROTOCOL_RE.test(m))) {
    findings.push(finding("protocol_version_mismatch", "live", at, `Live probe POST initialize: JSON-RPC ${code ?? ""} "${m}" (we asked for protocol version ${PROBE_PROTOCOL_VERSION}).`, s.res.status));
    return { kind: "failed" };
  }
  findings.push(finding("jsonrpc_error", "live", at, err ? `Live probe POST initialize: JSON-RPC error ${code ?? ""} "${m}".` : "Live probe POST initialize: JSON answer without an initialize result.", s.res.status));
  return { kind: "failed" };
}

async function trySse(url: string, at: string, findings: Finding[], probe: LiveProbe, steps: ProbeStep[], fetcher: typeof fetch): Promise<Outcome> {
  const s = await send(url, { method: "GET", headers: { accept: "text/event-stream" } }, fetcher);
  steps.push(stepOf("GET sse", url, s));
  if (s.finalUrl !== url && !probe.redirected_to) probe.redirected_to = s.finalUrl;
  if (!s.res) {
    findings.push(networkFinding(s, at, "GET sse"));
    return { kind: "failed" };
  }
  if (!s.res.ok) return httpFailure(s, at, "GET sse", findings, probe, fetcher, steps);
  const ct = s.res.headers.get("content-type") ?? "";
  await s.res.body?.cancel().catch(() => {});
  if (!ct.includes("text/event-stream")) return { kind: "not_here" };
  probe.answered_transport = "sse";
  findings.push(finding("answered", "live", at, "Live probe: GET opened an SSE event stream (legacy HTTP+SSE transport).", s.res.status));
  return { kind: "answered" };
}

const listedTransport = (t: string | undefined, url: string): "sse" | "streamable-http" =>
  t ? (/sse/i.test(t) ? "sse" : "streamable-http") : /\/sse\/?$/i.test(new URL(url).pathname) ? "sse" : "streamable-http";

export interface LiveDeps {
  limiter?: RateLimiter;
  clientIp?: string;
  fetcher?: typeof fetch;
  now?: () => number;
}

/** The live read-only probe: listed transport first, the other one only if the first answered 404/405 (or no stream). */
export async function liveProbe(url: string, listed: string | undefined, deps: LiveDeps = {}): Promise<{ probe: LiveProbe; findings: Finding[] }> {
  const probe = notRequested();
  probe.url = url;
  const bad = probeTargetError(url);
  if (bad) return { probe: { ...probe, status: "not_allowed", reason: bad }, findings: [] };
  const limiter = deps.limiter ?? memoryLimiter(deps.now);
  const host = new URL(url).hostname.toLowerCase();
  const ipKey = `ip:${(await sha256Hex(`diagnose ${deps.clientIp ?? ""}`)).slice(0, 32)}`;
  // A failing Rate Limiting binding falls back to the per-isolate limiter, never to "unlimited".
  const fallback = memoryLimiter(deps.now);
  const allow = (key: string) => limiter.limit({ key }).then((r) => r.success, () => fallback.limit({ key }).then((r) => r.success));
  const okIp = await allow(ipKey);
  const okHost = okIp && (await allow(`host:${host}`));
  if (!okIp || !okHost) {
    return { probe: { ...probe, status: "rate_limited", reason: `live probes are limited to ${LIVE_PROBES_PER_MINUTE} a minute per caller and per target host; the facts from our scan are above` }, findings: [] };
  }
  const at = new Date((deps.now ?? Date.now)()).toISOString();
  const fetcher = deps.fetcher ?? fetch;
  const findings: Finding[] = [];
  const steps: ProbeStep[] = [];
  const first = listedTransport(listed, url);
  const run = (t: "sse" | "streamable-http") => (t === "sse" ? trySse : tryStreamable)(url, at, findings, probe, steps, fetcher);
  const a = await run(first);
  if (a.kind === "not_here") {
    const second = first === "sse" ? "streamable-http" : "sse";
    const firstStep = steps[steps.length - 1];
    const b = await run(second);
    if (b.kind === "answered") {
      findings.push(finding("transport_mismatch", "live", at, `Live probe: ${first} got ${firstStep.http_status !== null ? `HTTP ${firstStep.http_status}` : "no event stream"} at ${url}, and ${second} answered.`));
    } else if (b.kind === "not_here") {
      const st = firstStep.http_status;
      findings.push(finding(st === 404 ? "down_http_404" : st === 405 ? "http_405" : "http_error", "live", at, `Live probe: neither transport answered at ${url} (${steps.map((x) => `${x.request}: ${x.http_status ?? x.error}`).join("; ")}). The URL may not be the MCP endpoint.`, st));
    }
  }
  return { probe: { ...probe, status: "done", steps }, findings };
}

// ---------------------------------------------------------------------------
// Hints, output, text
// ---------------------------------------------------------------------------

export function fixHints(query: string, s: ServerFacts | null, findings: Finding[], probe: LiveProbe): FixHint[] {
  const out: FixHint[] = [];
  const has = (code: FindingCode, source?: "scan" | "live") => findings.find((f) => f.code === code && (!source || f.source === source));
  // Live facts are newer than the scan: the live transport mismatch wins.
  const liveTm = has("transport_mismatch", "live");
  if (liveTm && probe.answered_transport) {
    const t = probe.answered_transport;
    out.push({ code: "use_transport", hint: `Connect with the ${t === "sse" ? "SSE (legacy HTTP+SSE)" : "streamable HTTP"} transport: it is the one that answered our live probe${t === "sse" ? " (e.g. claude mcp add --transport sse <name> <url>)" : " (e.g. claude mcp add --transport http <name> <url>)"}.`, based_on: ["transport_mismatch"] });
  } else if (s && s.answeredTransport && s.answeredTransport !== s.transport && !(probe.status === "done" && probe.answered_transport && probe.answered_transport === listedTransport(s.transport, s.url))) {
    const sse = /sse/i.test(s.answeredTransport);
    out.push({ code: "use_transport", hint: `Connect with the ${s.answeredTransport} transport, not the ${s.transport} the MCP Registry lists: ${s.answeredTransport} answered our scan on ${s.lastScanned}${sse ? " (e.g. claude mcp add --transport sse <name> <url>)" : " (e.g. claude mcp add --transport http <name> <url>)"}.`, based_on: ["transport_mismatch"] });
  }
  if (s && looksLikeUrl(query)) {
    const qk = urlKey(query);
    const sk = urlKey(s.url);
    if (qk && sk && qk !== sk) out.push({ code: "use_registry_url", hint: `You asked about ${query}; the endpoint URL in the MCP Registry for ${s.name} is ${s.url}.`, based_on: [] });
  }
  if (has("oauth_metadata_seen") && s?.authCheck?.prmOk) {
    if (s.authCheck.dcr === false) {
      out.push({ code: "oauth_preregistered_client", hint: `The authorization server${s.authCheck.authorizationServer ? ` ${s.authCheck.authorizationServer}` : ""} does not advertise dynamic client registration: the client needs an OAuth client ID registered with it in advance.`, based_on: ["oauth_metadata_seen"] });
    } else {
      out.push({ code: "oauth_client", hint: `The server uses OAuth${s.authCheck.authorizationServer ? ` (authorization server ${s.authCheck.authorizationServer})` : ""}: connect with a client that runs the MCP OAuth sign-in${s.authCheck.dcr ? "; dynamic client registration is advertised" : ""}.`, based_on: ["oauth_metadata_seen"] });
    }
  } else if (has("oauth_metadata_seen", "live")) {
    out.push({ code: "oauth_client", hint: "The server publishes OAuth protected-resource metadata: connect with a client that runs the MCP OAuth sign-in.", based_on: ["oauth_metadata_seen"] });
  }
  const pay = has("payment_required", "live") ?? has("payment_required");
  if (pay && /x402/.test(pay.fact)) out.push({ code: "x402_payment", hint: "The server asks for payment over x402 (HTTP 402): it needs a client with x402 payment support.", based_on: ["payment_required"] });
  if (has("rate_limited", "live") && probe.retry_after) out.push({ code: "retry_after", hint: `The server sent Retry-After: ${probe.retry_after}; retry after that.`, based_on: ["rate_limited"] });
  return out;
}

const findingSchema = z.looseObject({
  code: z.enum(FINDING_CODES),
  category: z.enum(CATEGORIES).describe("down | needs_auth | payment_required | protocol_version_mismatch | transport_mismatch | rate_limited | error | answered."),
  source: z.enum(["scan", "live"]).describe('"scan" = our latest daily scan; "live" = the live probe of this call.'),
  observed: z.string().describe("Scan date (YYYY-MM-DD) or live probe time (ISO 8601)."),
  http_status: z.number().int().nullable(),
  fact: z.string().describe("What was observed, in one sentence."),
});

const stepSchema = z.looseObject({
  request: z.enum(["POST initialize", "GET sse", "GET oauth-protected-resource"]),
  url: z.string(),
  http_status: z.number().int().nullable(),
  content_type: z.string().nullable(),
  ms: z.number(),
  error: z.string().nullable(),
});

export const liveProbeSchema = z.looseObject({
  status: z.enum(["not_requested", "done", "rate_limited", "not_allowed", "no_url"]),
  reason: z.string().nullable(),
  url: z.string().nullable(),
  at: z.string().nullable(),
  steps: z.array(stepSchema),
  answered_transport: z.enum(["streamable-http", "sse"]).nullable(),
  protocol_version: z.string().nullable(),
  server_info: z.looseObject({ name: z.string(), version: z.string().nullable() }).nullable(),
  redirected_to: z.string().nullable(),
  retry_after: z.string().nullable(),
  payment_required_kind: z.enum(PAYMENT_REQUIRED_KINDS).nullable().describe("What an HTTP 402 in the live probe was: payment_offer (payment terms published), hosting_or_quota_message (no terms; hosting platform or quota text such as DEPLOYMENT_DISABLED) or generic (no terms, no such marker). null = no 402."),
  payment_required_evidence: z.string().nullable().describe("hosting_or_quota_message only: the text that decided it."),
});

export const diagnoseOutput = z.looseObject({
  query: z.string(),
  found: z.boolean().describe("false = not among the servers we scan (no scan facts; a live probe can still run for an https URL)."),
  match_confidence: z.number().nullable(),
  server: z
    .looseObject({
      name: z.string(),
      registry_id: z.string(),
      url: z.string(),
      transport: z.string().describe("Transport the MCP Registry lists."),
      answered_transport: z.string().nullable().describe("Transport that answered our latest scan when it is not the listed one."),
      tracking: z.enum(["daily", "once"]),
      last_scanned: z.string(),
      last_status: z.enum(["ok", "auth_required", "payment_required", "unreachable", "error"]),
      last_status_detail: z.string().nullable(),
      http_status: z.number().int().nullable(),
      payment_required_kind: z.enum(PAYMENT_REQUIRED_KINDS).nullable().describe("What the HTTP 402 in the latest scan was: payment_offer, hosting_or_quota_message or generic; null = no 402 and no payment offer."),
      payment_required_evidence: z.string().nullable().describe("hosting_or_quota_message only: the text that decided it (e.g. DEPLOYMENT_DISABLED)."),
      last_ok: z.string().nullable().describe("Last scan date on which tools/list answered."),
      last_answered: z.string().nullable().describe("Latest date we know it answered (tools/list, a credentials challenge or a payment offer): the last scan if it answered then, else last_ok."),
      uptime_7d: z.looseObject({ from: z.string(), to: z.string(), days_scanned: z.number().int(), days_up: z.number().int(), pct: z.number().nullable() }).nullable(),
      page_url: z.string().nullable(),
    })
    .nullable(),
  categories: z.array(z.enum(CATEGORIES)).describe("Distinct categories over all findings, live first."),
  findings: z.array(findingSchema).describe("Live findings (if probed) first, then the scan's."),
  fix_hints: z.array(z.looseObject({ code: z.enum(HINT_CODES), hint: z.string(), based_on: z.array(z.enum(FINDING_CODES)) })).describe("Only hints that follow from a finding; often empty."),
  live_probe: liveProbeSchema,
  servers_tracked: z.number().int(),
  data_date: dataDateField,
  method_url: z.string(),
  loaded_from: loadedFromField,
  source: sourceField,
});
export type DiagnoseOut = z.infer<typeof diagnoseOutput>;

export function lastAnswered(s: Pick<ServerFacts, "lastStatus" | "lastScanned" | "lastOk">): string | null {
  return isUp(s.lastStatus) ? s.lastScanned : s.lastOk;
}

function serverOut(s: ServerFacts): NonNullable<DiagnoseOut["server"]> {
  return {
    name: s.name,
    registry_id: s.registryId,
    url: s.url,
    transport: s.transport,
    answered_transport: s.answeredTransport && s.answeredTransport !== s.transport ? s.answeredTransport : null,
    tracking: s.tracking,
    last_scanned: s.lastScanned,
    last_status: s.lastStatus,
    last_status_detail: s.lastStatusDetail ? clean(s.lastStatusDetail, 300) : null,
    http_status: httpOf(s),
    payment_required_kind: paymentRequiredKind(s)?.kind ?? null,
    payment_required_evidence: paymentRequiredKind(s)?.evidence ?? null,
    last_ok: s.lastOk,
    last_answered: lastAnswered(s),
    uptime_7d: s.uptime7d ? { from: s.uptime7d.from, to: s.uptime7d.to, days_scanned: s.uptime7d.daysScanned, days_up: s.uptime7d.daysUp, pct: s.uptime7d.pct } : null,
    page_url: pageUrl(s),
  };
}

export function formatDiagnosis(query: string, idx: ServersIndex, match: ServerMatch | null, findings: Finding[], hints: FixHint[], probe: LiveProbe): string {
  const L: string[] = [];
  const s = match?.server ?? null;
  L.push(`Connection diagnosis for "${query}"`);
  if (s) {
    L.push(`Matched: ${s.name} <${s.url}> (${s.transport} in the MCP Registry)${match && match.score < 1 ? `, match confidence ${Math.round(match.score * 100)}%` : ""}`);
    L.push(`Last scanned: ${s.lastScanned}, result: ${statusText(s.lastStatus)}`);
    L.push(`Last time it answered us: ${lastAnswered(s) ?? "never (no answer in any of our scans)"}${s.lastOk ? `; last successful tools/list: ${s.lastOk}` : ""}`);
    if (s.tracking === "daily") L.push(`Uptime, last 7 days: ${uptimeText(s.uptime7d)}`);
  } else {
    L.push(`Not tracked: "${query}" does not match any of the ${coverageText(idx)}. We have no scan facts for it.`);
  }
  L.push("", findings.length ? "Findings (facts, live probe first):" : "Findings: none.");
  for (const f of findings) L.push(`- [${f.source === "live" ? "live" : `scan ${f.observed}`}] ${f.category}: ${f.fact}`);
  if (hints.length) {
    L.push("", "Fix hints (each follows from a finding above):");
    for (const h of hints) L.push(`- ${h.hint}`);
  }
  L.push("");
  if (probe.status === "not_requested") {
    L.push(`Live probe: not requested. Call again with live: true for a read-only probe from our server now (one initialize and/or SSE GET; ${LIVE_PROBES_PER_MINUTE} a minute).`);
  } else if (probe.status === "done") {
    L.push(`Live probe at ${probe.at} of ${probe.url}${probe.redirected_to ? ` (redirected to ${probe.redirected_to})` : ""}: ${probe.steps.map((x) => `${x.request} -> ${x.http_status !== null ? `HTTP ${x.http_status}` : x.error} in ${x.ms} ms`).join("; ")}.`);
    if (probe.server_info) L.push(`Live serverInfo: ${probe.server_info.name}${probe.server_info.version ? ` ${probe.server_info.version}` : ""}`);
  } else {
    L.push(`Live probe: ${probe.status.replace("_", " ")}${probe.reason ? ` (${probe.reason})` : ""}.`);
  }
  L.push("Facts only, no scores. A failure seen from our server or scanner may differ from what you see (network, region, credentials).");
  L.push("", footer(s?.lastScanned ?? idx.latestScan, idx.methodUrl));
  return L.join("\n");
}

export interface DiagnoseDeps extends LiveDeps {
  serversUrl?: string;
  live?: boolean;
}

/**
 * diagnose_mcp_connection for an already-cleaned, non-empty query (see cleanServerQuery). Never throws on data
 * errors (the index loader falls back to its bundled snapshot; the probe turns network errors into findings).
 */
export async function diagnoseMcpConnection(query: string, deps: DiagnoseDeps = {}) {
  const { index, source } = await loadServers(deps.serversUrl);
  const match = await lookupServer(deps.serversUrl, index, query);
  const s = match?.server ?? null;
  const scan = s ? scanFindings(s) : [];
  let probe = notRequested();
  let live: Finding[] = [];
  if (deps.live) {
    // Probe what the agent failed to connect to: its URL if it sent one, else the tracked server's URL.
    const target = /^https?:\/\//i.test(query) ? query : s?.url ?? null;
    if (!target) {
      probe = { ...probe, status: "no_url", reason: "not tracked and not a URL: send the endpoint URL to probe it live" };
    } else {
      const sameServer = !!s && urlKey(target) === urlKey(s.url);
      ({ probe, findings: live } = await liveProbe(target, sameServer ? s?.transport : undefined, deps));
    }
  }
  const findings = [...live, ...scan];
  const hints = fixHints(query, s, findings, probe);
  const categories = [...new Set(findings.map((f) => f.category))];
  const structuredContent: DiagnoseOut = {
    query,
    found: !!match,
    match_confidence: match ? Math.round(match.score * 100) / 100 : null,
    server: s ? serverOut(s) : null,
    categories,
    findings,
    fix_hints: hints,
    live_probe: probe,
    servers_tracked: coverage(index).total,
    data_date: s ? s.lastScanned : index.latestScan,
    method_url: index.methodUrl,
    loaded_from: source,
    source: SOURCE,
  };
  return {
    found: !!match,
    probed: probe.status === "done",
    source,
    text: formatDiagnosis(query, index, match, findings, hints, probe),
    structuredContent,
  };
}
