// Join the 2026-12-19 sample with registry metadata and pick README targets.
// -> data/sample-registry.json (registry entry per sample server; missing ones fetched by name+version, cached)
// -> data/readme-targets.json  (S servers + fixed-seed 500 package servers that declare a secret + named examples)
import fs from "node:fs";
import path from "node:path";
import { HERE, UA, loadRegistry, loadSample, credName } from "./lib.mjs";
const reg = loadRegistry();
const sample = loadSample();
const cacheDir = path.join(HERE, ".cache", "by-version");
fs.mkdirSync(cacheDir, { recursive: true });
async function byVersion(name, version) {
  const f = path.join(cacheDir, encodeURIComponent(name) + "@" + version + ".json");
  if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  const u = `https://registry.modelcontextprotocol.io/v0/servers/${encodeURIComponent(name)}/versions/${encodeURIComponent(version)}`;
  const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(20000) }).catch(() => null);
  const j = r?.ok ? await r.json() : { missing: true, status: r?.status ?? 0 };
  fs.writeFileSync(f, JSON.stringify(j));
  return j;
}
const out = [];
let fromLatest = 0, fromVersion = 0, missing = 0, versionChanged = 0;
for (const s of sample.servers) {
  let e = reg.byName.get(s.registryId);
  let src = "latest-2026-12-26";
  if (e && e.server.version !== s.version) versionChanged++;
  if (!e) {
    const v = await byVersion(s.registryId, s.version);
    if (v.server) { e = v; src = "by-version"; fromVersion++; } else { missing++; src = "missing"; }
  } else fromLatest++;
  out.push({ url: s.url, registryId: s.registryId, scanVersion: s.version, src, entry: e ? { server: e.server, status: e._meta?.["io.modelcontextprotocol.registry/official"]?.status } : null });
}
fs.writeFileSync(path.join(HERE, "data", "sample-registry.json"), JSON.stringify({ fromLatest, fromVersion, missing, versionChanged, servers: out }));
console.log({ fromLatest, fromVersion, missing, versionChanged });

// package servers that declare a secret input
function declaresSecret(srv) {
  for (const p of srv.packages ?? []) for (const x of [...(p.environmentVariables ?? []), ...(p.packageArguments ?? []), ...(p.runtimeArguments ?? [])]) if (x.isSecret || credName(x.name)) return true;
  return false;
}
const pk = reg.latest.filter((e) => (e.server.packages ?? []).length && declaresSecret(e.server)).sort((a, b) => a.server.name.localeCompare(b.server.name));
// mulberry32, seed 20261226
let seed = 20261226;
const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const idx = pk.map((_, i) => i);
for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
const P = idx.slice(0, 500).map((i) => pk[i]);
const named = ["com.stripe/mcp", "io.github.codespar/mcp-stripe", "io.github.robinafaruqia/stripe-mcp", "io.github.AlterAIDev/stripe-mcp", "io.github.lordbasilaiassistant-sudo/stripe-analytics", "eu.nordicmcp/stripe"];
const targets = new Map();
for (const s of out) if (s.entry) targets.set("S:" + s.url, { id: "S:" + s.url, set: "S", name: s.registryId, repo: s.entry.server.repository?.url, subfolder: s.entry.server.repository?.subfolder });
for (const e of P) targets.set("P:" + e.server.name, { id: "P:" + e.server.name, set: "P", name: e.server.name, repo: e.server.repository?.url, subfolder: e.server.repository?.subfolder });
for (const n of named) { const e = reg.byName.get(n); if (e) targets.set("N:" + n, { id: "N:" + n, set: "N", name: n, repo: e.server.repository?.url, subfolder: e.server.repository?.subfolder }); }
fs.writeFileSync(path.join(HERE, "data", "readme-targets.json"), JSON.stringify([...targets.values()], null, 0));
fs.writeFileSync(path.join(HERE, "data", "package-sample.json"), JSON.stringify({ seed: 20261226, population: pk.length, names: P.map((e) => e.server.name) }));
console.log({ registryLatest: reg.latest.length, packageWithSecret: pk.length, readmeTargets: targets.size });
