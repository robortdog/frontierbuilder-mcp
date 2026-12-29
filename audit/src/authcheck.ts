/**
 * OAuth discovery check for servers that refused the scanner (auth_required). Read-only and polite:
 * GETs of published metadata documents only. No login, no client registration, no tokens, no credentials.
 *
 *   1. Protected-resource metadata (RFC 9728): the resource_metadata URL from the server's own WWW-Authenticate
 *      challenge if it gave one, else the well-known URLs (path-specific, then root), as the MCP authorization spec
 *      (2025-11-25) tells clients to try. Parsed: a JSON object naming at least one authorization server.
 *   2. Authorization server metadata (RFC 8414 / OpenID Connect Discovery) of the first authorization server listed:
 *      oauth-authorization-server then openid-configuration (path-inserted, then path-appended for issuers with a path).
 *      Recorded: reachable (a JSON object came back), code_challenge_methods_supported includes S256,
 *      registration_endpoint present (dynamic client registration advertised).
 *
 * At most 2 GETs to the server's site (inside its scan slot) and at most 3 GETs per authorization server per run
 * (cached by issuer; many servers share one). Requests to an authorization server on another site wait for that
 * site's slot (pool.ts withSite), so it is still one request per site at a time. Public https hosts only.
 * Facts only, no scores.
 */
import type { AuthAdvertised } from "./probe.ts";
import type { AuthCheckFacts } from "../../src/servers.ts";
import { guardedFetch, readCapped } from "./probe.ts";
import { SiteBusy, withSite } from "./pool.ts";

/** Shared with the Worker (src/servers.ts), where it is ServerFacts.authCheck. */
export type AuthCheck = AuthCheckFacts;

const BUSY = "not checked (site busy)";
const MAX_PRM_BYTES = 64 * 1024;
const MAX_AS_BYTES = 256 * 1024;

type Get = (url: string, maxBytes: number) => Promise<{ json?: unknown; error?: string }>;

export interface AuthCheckOptions {
  timeoutMs?: number;
  /** Site key of a URL (same function the scan pool uses). */
  siteOf?: (url: string) => string;
  /** Site slot the caller already holds (the probed server's). */
  heldSite?: string;
  /** Injected GET for tests. Default: guardedFetch (public hosts, 3 redirects), no credentials. */
  get?: Get;
  /** Per-run cache of authorization-server results by issuer. */
  asCache?: Map<string, Promise<AsFacts>>;
}

export interface AsFacts { reachable: boolean; url?: string; error?: string; pkceS256: boolean | null; dcr: boolean | null }

const defaultGet = (timeoutMs: number): Get => async (url, maxBytes) => {
  try {
    if (new URL(url).protocol !== "https:") return { error: "not https" };
    const { res } = await guardedFetch(url, { method: "GET", headers: { accept: "application/json" }, timeoutMs });
    if (!res.ok) { await res.body?.cancel().catch(() => {}); return { error: `HTTP ${res.status}` }; }
    if (Number(res.headers.get("content-length") ?? 0) > maxBytes) { await res.body?.cancel().catch(() => {}); return { error: "too large" }; }
    const text = await readCapped(res);
    if (text.length > maxBytes) return { error: "too large" };
    try { return { json: JSON.parse(text) }; } catch { return { error: "not JSON" }; }
  } catch (e) {
    return { error: ((e as Error).message || "fetch failed").slice(0, 120) };
  }
};

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

/** RFC 9728 3.1 / RFC 8414 3.1: insert the well-known segment between the host and the path. */
export function wellKnown(base: string, name: string, mode: "insert" | "append" | "root" = "insert"): string {
  const u = new URL(base);
  const path = u.pathname.replace(/\/+$/, "");
  if (mode === "root" || !path) return `${u.origin}/.well-known/${name}`;
  return mode === "insert" ? `${u.origin}/.well-known/${name}${path}` : `${u.origin}${path}/.well-known/${name}`;
}

/** Candidate PRM URLs: the challenge hint alone if given, else path-specific then root well-known. */
export function prmCandidates(serverUrl: string, hint?: string): { source: "header" | "well-known"; urls: string[] } {
  if (hint) return { source: "header", urls: [hint] };
  const a = wellKnown(serverUrl, "oauth-protected-resource", "insert");
  const b = wellKnown(serverUrl, "oauth-protected-resource", "root");
  return { source: "well-known", urls: a === b ? [a] : [a, b] };
}

/** Candidate AS metadata URLs, in the MCP spec order. */
export function asCandidates(issuer: string): string[] {
  const hasPath = new URL(issuer).pathname.replace(/\/+$/, "") !== "";
  return hasPath
    ? [wellKnown(issuer, "oauth-authorization-server", "insert"), wellKnown(issuer, "openid-configuration", "insert"), wellKnown(issuer, "openid-configuration", "append")]
    : [wellKnown(issuer, "oauth-authorization-server"), wellKnown(issuer, "openid-configuration")];
}

/** Facts from a parsed AS metadata document. */
export function asFactsFrom(j: Record<string, unknown>): { pkceS256: boolean; dcr: boolean } {
  const m = j.code_challenge_methods_supported;
  const r = j.registration_endpoint;
  return {
    pkceS256: Array.isArray(m) && m.some((x) => x === "S256"),
    dcr: typeof r === "string" && /^https?:\/\//i.test(r),
  };
}

/** First authorization server from parsed PRM (string, absolute http(s) URL), or an error. */
export function prmAuthorizationServer(j: unknown): { as?: string; error?: string } {
  if (!isObj(j)) return { error: "not a JSON object" };
  const list = j.authorization_servers;
  if (!Array.isArray(list) || !list.length) return { error: "no authorization_servers" };
  for (const x of list) {
    if (typeof x !== "string") continue;
    try { const u = new URL(x); if (u.protocol === "https:" || u.protocol === "http:") return { as: u.pathname === "/" && !u.search ? u.origin : u.toString() }; } catch {}
  }
  return { error: "authorization_servers has no valid URL" };
}

const sameOrigin = (a: string, b: string) => { try { return new URL(a).origin === new URL(b).origin; } catch { return false; } };

export async function checkAuth(serverUrl: string, advertised: AuthAdvertised | undefined, o: AuthCheckOptions = {}): Promise<AuthCheck> {
  const get = o.get ?? defaultGet(o.timeoutMs ?? 10_000);
  const siteOf = o.siteOf ?? ((u: string) => { try { return new URL(u).hostname; } catch { return u; } });
  // Another site's slot (one request per site at a time); "site busy" if it stays taken (not a fact about the server).
  const onSite = (url: string, maxBytes: number) =>
    withSite(siteOf(url), () => get(url, maxBytes), o.heldSite).catch((e) => (e instanceof SiteBusy ? { json: undefined, error: BUSY } : Promise.reject(e)));

  const out: AuthCheck = { prmOk: false, prmSource: "none", asReachable: null, pkceS256: null, dcr: null };
  let hint = advertised?.resourceMetadata;
  if (hint) { try { new URL(hint); } catch { hint = undefined; } }
  let cands: ReturnType<typeof prmCandidates>;
  try { cands = prmCandidates(serverUrl, hint); } catch { out.prmError = "invalid server URL"; return out; }
  out.prmSource = cands.source;
  for (const url of cands.urls) {
    out.prmUrl = url;
    // The server's own site: the caller holds its slot. A hint on another site waits for that site's slot.
    const r = sameOrigin(url, serverUrl) ? await get(url, MAX_PRM_BYTES) : await onSite(url, MAX_PRM_BYTES);
    if (r.error) { out.prmError = r.error; continue; }
    const p = prmAuthorizationServer(r.json);
    if (p.error) { out.prmError = p.error; continue; }
    out.prmOk = true;
    out.authorizationServer = p.as;
    delete out.prmError;
    break;
  }
  if (!out.prmOk || !out.authorizationServer) return out;

  const issuer = out.authorizationServer;
  const run = async (): Promise<AsFacts> => {
    let last: AsFacts = { reachable: false, pkceS256: null, dcr: null };
    for (const url of asCandidates(issuer)) {
      const r = sameOrigin(url, serverUrl) ? await get(url, MAX_AS_BYTES) : await onSite(url, MAX_AS_BYTES);
      if (r.error === BUSY) return { reachable: false, url, error: BUSY, pkceS256: null, dcr: null };
      if (r.error || !isObj(r.json)) { last = { reachable: false, url, error: r.error ?? "not a JSON object", pkceS256: null, dcr: null }; continue; }
      return { reachable: true, url, ...asFactsFrom(r.json) };
    }
    return last;
  };
  let p = o.asCache?.get(issuer);
  if (!p) { p = run(); o.asCache?.set(issuer, p); }
  const a = await p;
  // Not reached because its site stayed busy: let the next server sharing this issuer try again.
  if (a.error === BUSY && o.asCache?.get(issuer) === p) o.asCache.delete(issuer);
  out.asReachable = a.error === BUSY ? null : a.reachable;
  if (a.url) out.asMetadataUrl = a.url;
  if (a.error) out.asError = a.error;
  out.pkceS256 = a.pkceS256;
  out.dcr = a.dcr;
  return out;
}

export interface AuthCheckCounts { checked: number; prmOk: number; prmFromHeader: number; asReachable: number; pkceS256: number; dcr: number }

/** Totals over records that carry a check (for the run summaries). */
export function authCheckCounts(records: { auth?: AuthAdvertised }[]): AuthCheckCounts {
  const c: AuthCheckCounts = { checked: 0, prmOk: 0, prmFromHeader: 0, asReachable: 0, pkceS256: 0, dcr: 0 };
  for (const r of records) {
    const k = r.auth?.check;
    if (!k) continue;
    c.checked++;
    if (k.prmOk) c.prmOk++;
    if (k.prmOk && k.prmSource === "header") c.prmFromHeader++;
    if (k.asReachable) c.asReachable++;
    if (k.pkceS256) c.pkceS256++;
    if (k.dcr) c.dcr++;
  }
  return c;
}

export const authCheckLine = (c: AuthCheckCounts) =>
  `OAuth discovery check: ${c.checked} auth_required servers checked; protected-resource metadata OK ${c.prmOk} (${c.prmFromHeader} via WWW-Authenticate hint); ` +
  `authorization server metadata reachable ${c.asReachable}; PKCE S256 advertised ${c.pkceS256}; dynamic client registration advertised ${c.dcr}.`;
