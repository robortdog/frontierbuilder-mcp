// Follow-up to #008: how do the "scoped" registry entries obtain their credential? (offline, no network)
// Run: node field-tests/008-mcp-credentials/scoped-split.mjs
// Optional: FT008_REGISTRY_CACHE=<dir> to read the registry pages from another checkout's .cache/registry.
// Outputs: data/scoped-split.json (counts) and data/scoped-split.csv (one row per scoped entry, no descriptions).
//
// Rules, written before counting. Applied only to the 1,113 R entries whose pre-written keyClass is `scoped`
// (same secretInputs + strongestClass code as classify.mjs). Text = every declared secret input's name +
// description + placeholder (+ default/valueHint) + the entry's description, exactly what keyClass saw.
// Evidence used, first match wins:
//   1. oauth_probe   — the entry is in the S sample and the 2026-12-26 no-credential probe found MCP OAuth
//                      discovery (WWW-Authenticate resource_metadata=, protected-resource or auth-server metadata).
//   2. oauth_text    — the text names OAuth (OAUTH regex).
//   3. static        — the text says the value is an API key / agent key / access key / PAT / restricted key,
//                      or that the user creates/mints/generates/issues/copies it (dashboard, settings, portal).
//   4. unclear       — anything else ("Bearer token", "scoped token for the endpoint", ...).
// Every entry declares a static input (header, env var, URL variable, argument) by construction, so an OAuth hit
// is split again: `oauth_only` (no static wording) vs `oauth_or_static` (OAuth sign-in offered next to a key).
// That sub-split is only as good as STATIC: a spot check found many `oauth_only` rows that also take a static token,
// so the write-up reports `methodAdj` = oauth | static | other_not_a_key | unclear.
import fs from "node:fs";
import path from "node:path";
import { HERE, credName, keyClass, CAP_DESC, SCOPED, SCOPED_STRICT, readJsonl } from "./lib.mjs";

const OAUTH = /(?<!\b(not|no|without|non)[ -])(?<!(profile|settings) → )\b(o-?auth2?)/i; // "not OAuth" / "non-OAuth" / a menu path do not count
const STATIC = /(api[ _-]?(keys?|tokens?)\b|apikey|agent (api )?(keys?|tokens?)|access[ _-]?keys?\b|(gateway|secret|signing|project|customer|service|workspace|partner|mcp|account|restricted) (api )?keys?\b|static (bearer )?tokens?|(service|api) credentials?|personal access tokens?|\bPAT\b|rk_(live|test)|(creat|generat|mint|issu|copy|copie|grab|get)\w*\b.{0,80}?\b(keys?|tokens?|credentials?)\b|\b(keys?|tokens?|credentials?)\b.{0,60}?\b(dashboard|settings|developer portal|console|account page|panel|admin)\b|(dashboard|settings|developer portal|console)\b.{0,60}?\b(keys?|tokens?)\b|\b(platform|management|operator|bot|github|rest api|fine-grained( github)?|bearer) (bearer )?(tokens?|keys?)\b|\bkeys? (from|in) (the |your )?\w|credential\b.{0,60}?\b(mint|creat|generat|issu)\w*|\bclient[ _-]?secret\b|api client|\b[a-z]{2,6}_(live|test)_)/i;

const dir = process.env.FT008_REGISTRY_CACHE || path.join(HERE, ".cache", "registry");
const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
if (!st.done) throw new Error("registry fetch not finished; run fetch-registry.mjs");
const byName = new Map();
for (const f of fs.readdirSync(dir).filter((f) => f.startsWith("page-")).sort())
  for (const e of JSON.parse(fs.readFileSync(path.join(dir, f), "utf8"))) {
    if (e._meta?.["io.modelcontextprotocol.registry/official"]?.isLatest === false) continue;
    byName.set(e.server.name, e);
  }
const latest = [...byName.values()].filter((e) => e._meta?.["io.modelcontextprotocol.registry/official"]?.status !== "deleted");

// same as classify.mjs
function secretInputs(srv) {
  const xs = [];
  for (const r of srv.remotes ?? []) {
    for (const h of r.headers ?? []) if (h.isSecret || credName(h.name)) xs.push({ kind: "remote_header", name: h.name, text: [h.name, h.description, h.placeholder].join(" ") });
    for (const [k, v] of Object.entries(r.variables ?? {})) if (v?.isSecret || credName(k)) xs.push({ kind: "url_variable", name: k, text: [k, v?.description, v?.placeholder].join(" ") });
  }
  for (const p of srv.packages ?? []) {
    for (const e of p.environmentVariables ?? []) if (e.isSecret || credName(e.name)) xs.push({ kind: "env_var", name: e.name, text: [e.name, e.description, e.placeholder, e.default].join(" ") });
    for (const a of [...(p.packageArguments ?? []), ...(p.runtimeArguments ?? [])]) { const n = a.name ?? a.valueHint ?? a.value; if (a.isSecret || credName(n)) xs.push({ kind: "argument", name: n, text: [n, a.description, a.placeholder, a.valueHint].join(" ") }); }
  }
  return xs;
}
const rank = { scoped: 1, api_key_unspecified: 2, full_access: 3 };
const strongest = (xs, desc) => xs.reduce((b, x) => { const c = keyClass(x.text + " " + (desc ?? "")); return !b || rank[c] > rank[b] ? c : b; }, null);
const isMoney = (srv) => CAP_DESC.money.every((re) => re.test([srv.title, srv.description].filter(Boolean).join(" ")));

// S sample probe: registry name -> OAuth discovery seen without credentials
const sreg = JSON.parse(fs.readFileSync(path.join(HERE, "data", "sample-registry.json"), "utf8"));
const probe = new Map(readJsonl(path.join(HERE, "data", "auth-probe.jsonl")).map((r) => [r.url, r]));
const probeByName = new Map();
for (const s of sreg.servers) {
  const n = s.entry?.server?.name; if (!n) continue;
  const p = probe.get(s.url);
  const oauth = !!(p && (/resource_metadata=/i.test(p.wwwAuth ?? "") || p.prm?.authorization_servers?.length || p.asMeta?.authorization_endpoint));
  const prev = probeByName.get(n);
  probeByName.set(n, { probed: !!p || !!prev?.probed, oauth: oauth || !!prev?.oauth });
}

// Hand review of every rule-`unclear` row (data/scoped-split-manual.json); reported next to the rule result as `methodAdj`.
const MAN = JSON.parse(fs.readFileSync(path.join(HERE, "data", "scoped-split-manual.json"), "utf8"));
let declares = 0, moneyDeclares = 0;
const rows = [];
for (const e of latest) {
  const srv = e.server;
  const xs = secretInputs(srv);
  if (!xs.length) continue;
  declares++;
  const money = isMoney(srv);
  if (money) moneyDeclares++;
  if (strongest(xs, srv.description) !== "scoped") continue;
  const text = xs.map((x) => x.text).join(" | ") + " || " + (srv.description ?? "");
  const pr = probeByName.get(srv.name);
  const oauthT = text.match(OAUTH)?.[0], staticT = text.match(STATIC)?.[0];
  let method, evidence;
  if (pr?.oauth) { method = staticT ? "oauth_or_static" : "oauth_only"; evidence = "probe"; }
  else if (oauthT) { method = staticT ? "oauth_or_static" : "oauth_only"; evidence = "text"; }
  else if (staticT) { method = "static"; evidence = "text"; }
  else { method = "unclear"; evidence = ""; }
  const methodAdj = method.startsWith("oauth") ? "oauth" : method === "static" ? "static" : MAN.static.includes(srv.name) ? "static" : MAN.other.includes(srv.name) ? "other_not_a_key" : "unclear";
  rows.push({ name: srv.name, methodAdj, payment: money, inputKinds: [...new Set(xs.map((x) => x.kind))].join("|"), inputNames: xs.map((x) => x.name).join("|"),
    scopedTerm: text.match(SCOPED)?.[0]?.toLowerCase() ?? "", scopedStrict: SCOPED_STRICT.test(text), inSample: !!pr, probeOauth: !!pr?.oauth,
    method, evidence, oauthTerm: oauthT ?? "", staticTerm: (staticT ?? "").slice(0, 60) });
}

const count = (xs, f) => xs.reduce((m, r) => { const k = f(r); m[k] = (m[k] ?? 0) + 1; return m; }, {});
const grp = (xs) => ({ n: xs.length, method: count(xs, (r) => r.method), methodAdj: count(xs, (r) => r.methodAdj), evidence: count(xs.filter((r) => r.method.startsWith("oauth")), (r) => r.evidence), scopedTerm: count(xs, (r) => r.scopedTerm) });
const out = {
  generatedAt: new Date().toISOString(), registryFetchedAt: st.finishedAt, latest: latest.length, declares, moneyDeclares, scoped: rows.length,
  all: grp(rows), payment: grp(rows.filter((r) => r.payment)), nonPayment: grp(rows.filter((r) => !r.payment)),
  strict: grp(rows.filter((r) => r.scopedStrict)),
  sampleOverlap: { inSample: rows.filter((r) => r.inSample).length, probeOauth: rows.filter((r) => r.probeOauth).length },
};
fs.writeFileSync(path.join(HERE, "data", "scoped-split.json"), JSON.stringify(out, null, 2) + "\n");
const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const ks = Object.keys(rows[0]);
fs.writeFileSync(path.join(HERE, "data", "scoped-split.csv"), [ks.join(","), ...rows.map((r) => ks.map((k) => esc(r[k])).join(","))].join("\n") + "\n");
console.log(JSON.stringify(out, null, 1));
