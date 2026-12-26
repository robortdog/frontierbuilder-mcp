// Re-probe the 2026-12-19 sample servers that were not "ok" (auth_required / error / unreachable) WITHOUT credentials
// and record how they ask for auth: status, WWW-Authenticate, and MCP OAuth discovery metadata (RFC 9728 / RFC 8414).
// Sends only: one JSON-RPC `initialize` POST (or an SSE GET) and GETs of /.well-known metadata. Never tools/call.
// Resumable: results append to data/auth-probe.jsonl; finished URLs are skipped on re-run.
import fs from "node:fs";
import path from "node:path";
import dns from "node:dns/promises";
import net from "node:net";
const UA = "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)";
const here = import.meta.dirname;
const base = JSON.parse(fs.readFileSync(path.join(here, "../../audit/results/2026-12-19/sample-1000/results.json"), "utf8"));
const out = path.join(here, "data", "auth-probe.jsonl");
fs.mkdirSync(path.dirname(out), { recursive: true });
const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).url) : []);
const targets = base.servers.filter((s) => s.status !== "ok" && !done.has(s.url));
console.log(`${targets.length} to probe (${done.size} done)`);

function privateIp(ip) {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
  }
  const l = ip.toLowerCase();
  return l === "::1" || l.startsWith("fc") || l.startsWith("fd") || l.startsWith("fe80") || l.startsWith("::ffff:127.") || l === "::";
}
async function safe(u) {
  const h = new URL(u).hostname.replace(/^\[|\]$/g, "");
  if (/^(localhost|.*\.local|.*\.internal)$/i.test(h)) return false;
  if (net.isIP(h)) return !privateIp(h);
  try { const r = await dns.lookup(h, { all: true }); return r.length > 0 && r.every((x) => !privateIp(x.address)); } catch { return false; }
}
async function req(u, init = {}, hops = 0) {
  if (!(await safe(u))) return { error: "unsafe_or_unresolvable" };
  try {
    const r = await fetch(u, { ...init, redirect: "manual", headers: { "user-agent": UA, ...(init.headers || {}) }, signal: AbortSignal.timeout(10000) });
    if (r.status >= 300 && r.status < 400 && r.headers.get("location") && hops < 3) {
      await r.body?.cancel();
      return req(new URL(r.headers.get("location"), u).toString(), init, hops + 1);
    }
    let text = "";
    const ct = r.headers.get("content-type") || "";
    if (init.method !== "GET" || !ct.includes("event-stream")) text = (await r.text()).slice(0, 20000);
    else await r.body?.cancel();
    return { status: r.status, url: u, wwwAuth: r.headers.get("www-authenticate"), ct, text };
  } catch (e) { return { error: String(e.cause?.code || e.name || e.message).slice(0, 80) }; }
}
const json = (t) => { try { const j = JSON.parse(t); return j && typeof j === "object" ? j : null; } catch { return null; } };
async function getJson(u) {
  const r = await req(u, { method: "GET", headers: { accept: "application/json" } });
  return { url: u, status: r.status ?? null, error: r.error, json: r.status === 200 ? json(r.text) : null };
}
const pick = (j, ks) => Object.fromEntries(ks.filter((k) => j?.[k] !== undefined).map((k) => [k, j[k]]));

async function probe(s) {
  const rec = { url: s.url, registryId: s.registryId, baseStatus: s.status, ts: new Date().toISOString() };
  const init = s.transport === "sse"
    ? { method: "GET", headers: { accept: "text/event-stream" } }
    : { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "frontierbuilder-mcp-audit", version: "0.1" } } }) };
  const r = await req(s.url, init);
  rec.status = r.status ?? null; rec.error = r.error;
  rec.wwwAuth = r.wwwAuth ? r.wwwAuth.slice(0, 400) : null;
  const body = (r.text || "").slice(0, 2000);
  rec.bodyAuthHint = /(unauthori[sz]ed|unauthenticated|api[ _-]?key|access[ _-]?token|bearer|oauth|login|credential|forbidden)/i.test(body) ? body.replace(/\s+/g, " ").slice(0, 240) : null;
  rec.initializeOk = r.status === 200 && /"result"/.test(body) && /protocolVersion/.test(body);
  if (r.error) return rec;
  const origin = new URL(s.url).origin;
  const p = new URL(s.url).pathname.replace(/\/$/, "");
  const rm = rec.wwwAuth?.match(/resource_metadata="?([^",\s]+)"?/i)?.[1];
  const prmUrls = [rm, p && p !== "/" ? `${origin}/.well-known/oauth-protected-resource${p}` : null, `${origin}/.well-known/oauth-protected-resource`].filter(Boolean);
  rec.prm = null;
  for (const u of [...new Set(prmUrls)]) {
    const g = await getJson(u);
    if (g.json?.authorization_servers || g.json?.resource) { rec.prm = { url: u, ...pick(g.json, ["resource", "authorization_servers", "scopes_supported", "bearer_methods_supported", "resource_documentation"]) }; break; }
  }
  const asBase = rec.prm?.authorization_servers?.[0] || origin;
  rec.asMeta = null;
  const asu = new URL(asBase);
  const asPath = asu.pathname.replace(/\/$/, "");
  for (const u of [`${asu.origin}/.well-known/oauth-authorization-server${asPath}`, `${asu.origin}/.well-known/openid-configuration${asPath}`, asPath ? `${asBase.replace(/\/$/, "")}/.well-known/openid-configuration` : null].filter(Boolean)) {
    const g = await getJson(u);
    if (g.json?.authorization_endpoint || g.json?.token_endpoint) {
      rec.asMeta = { url: u, ...pick(g.json, ["issuer", "authorization_endpoint", "registration_endpoint", "scopes_supported", "grant_types_supported", "code_challenge_methods_supported"]) };
      if (Array.isArray(rec.asMeta.scopes_supported)) rec.asMeta.scopes_supported = rec.asMeta.scopes_supported.slice(0, 60);
      break;
    }
  }
  return rec;
}
// concurrency 5, one in-flight per host
const queue = [...targets];
const busy = new Set();
let n = 0;
async function worker() {
  while (queue.length) {
    const i = queue.findIndex((s) => !busy.has(new URL(s.url).host));
    if (i < 0) { await new Promise((r) => setTimeout(r, 200)); continue; }
    const [s] = queue.splice(i, 1);
    const h = new URL(s.url).host; busy.add(h);
    try { const rec = await probe(s); fs.appendFileSync(out, JSON.stringify(rec) + "\n"); } catch (e) { console.log(s.url, e.message); }
    busy.delete(h);
    if (++n % 25 === 0) console.log(`${n}/${targets.length}`);
  }
}
await Promise.all(Array.from({ length: 5 }, worker));
console.log("done");
