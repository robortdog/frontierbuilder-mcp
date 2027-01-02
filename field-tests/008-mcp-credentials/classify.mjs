// Offline classification (no network). Run with: npx tsx field-tests/008-mcp-credentials/classify.mjs
// Inputs: audit 2026-12-19 sample + 2026-12-26 snapshots, data/auth-probe.jsonl, data/sample-registry.json,
// registry cache, data/readme-fetch.jsonl + .cache/readmes. Outputs: data/*.csv, data/summary.json, results.md
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { writeSignal } from "../../audit/src/drift.ts";
import { HERE, loadRegistry, loadSample, readJsonl, credName, keyClass, SCOPED, LIMIT_DOC, CAP_TOOL, MONEY_PREFIX, CAP_DESC, PLACE, leaks, SCOPED_STRICT, SPEND_LIMIT } from "./lib.mjs";

const D = (p) => path.join(HERE, "data", p);
const pct = (a, b) => (b ? ((100 * a) / b).toFixed(1) + "%" : "–");
const reg = loadRegistry();
const sample = loadSample();
const sreg = JSON.parse(fs.readFileSync(D("sample-registry.json"), "utf8"));
const sregBy = new Map(sreg.servers.map((s) => [s.url, s]));
const probe = new Map(readJsonl(D("auth-probe.jsonl")).map((r) => [r.url, r]));
const snaps = new Map(zlib.gunzipSync(fs.readFileSync(path.join(HERE, "../../audit/results/2026-12-26/drift-scan/snapshots.jsonl.gz"))).toString("utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((s) => [s.url, s]));
const rf = new Map(readJsonl(D("readme-fetch.jsonl")).map((r) => [r.id, r]));
const M = JSON.parse(fs.readFileSync(D("manual-labels.json"), "utf8"));
const urlIn = (u, list) => list.some((x) => u.includes(x));
const readme = (id) => { const r = rf.get(id); return r?.result === "ok" ? fs.readFileSync(path.join(HERE, ".cache", "readmes", r.file), "utf8") : null; };

// ---------- secret inputs declared in a registry entry ----------
function secretInputs(srv, { remotesOnly = false } = {}) {
  const xs = [];
  for (const r of srv.remotes ?? []) {
    for (const h of r.headers ?? []) if (h.isSecret || credName(h.name)) xs.push({ kind: "remote_header", name: h.name, isSecret: !!h.isSecret, text: [h.name, h.description, h.placeholder].join(" ") });
    for (const [k, v] of Object.entries(r.variables ?? {})) if (v?.isSecret || credName(k)) xs.push({ kind: "url_variable", name: k, isSecret: !!v?.isSecret, text: [k, v?.description, v?.placeholder].join(" ") });
  }
  if (!remotesOnly) for (const p of srv.packages ?? []) {
    for (const e of p.environmentVariables ?? []) if (e.isSecret || credName(e.name)) xs.push({ kind: "env_var", name: e.name, isSecret: !!e.isSecret, text: [e.name, e.description, e.placeholder, e.default].join(" ") });
    for (const a of [...(p.packageArguments ?? []), ...(p.runtimeArguments ?? [])]) { const n = a.name ?? a.valueHint ?? a.value; if (a.isSecret || credName(n)) xs.push({ kind: "argument", name: n, isSecret: !!a.isSecret, text: [n, a.description, a.placeholder, a.valueHint].join(" ") }); }
  }
  return xs;
}
const urlSecret = (srv) => (srv.remotes ?? []).some((r) => /[?&/{](api[_-]?key|apikey|token|key|access[_-]?token|secret)[}=]/i.test(r.url));
const rank = { scoped: 1, api_key_unspecified: 2, full_access: 3 };
function strongestClass(xs, desc) {
  let best = null;
  for (const x of xs) { const c = keyClass(x.text + " " + (desc ?? "")); if (!best || rank[c] > rank[best]) best = c; }
  return best;
}
function descCaps(text) {
  return Object.entries(CAP_DESC).filter(([, res]) => res.every((re) => re.test(text))).map(([k]) => k);
}

// ---------- S: per-server classification ----------
const S = [];
for (const s of sample.servers) {
  const sr = sregBy.get(s.url);
  const srv = sr?.entry?.server;
  const p = probe.get(s.url);
  const snap = snaps.get(s.url);
  const tools = snap?.tools ?? null;
  const toolNames12 = s.metrics?.friendliness?.perTool?.map((t) => t.name) ?? [];
  const write12 = new Set(s.metrics?.blastRadius?.writeToolNames ?? []);
  const xs = srv ? secretInputs(srv) : [];
  const oauth = !!(p && (p.status === 401 || p.status === 403 || p.status === 200 && !p.initializeOk || p.baseStatus === "auth_required") && (/resource_metadata=/i.test(p.wwwAuth ?? "") || p.prm?.authorization_servers?.length || p.asMeta?.authorization_endpoint));
  const authSignal = p ? (p.status === 401 || p.status === 403 || (!p.initializeOk && p.bodyAuthHint) || (s.status === "auth_required" && !p.initializeOk)) : false;
  const toolArgSecret = tools ? tools.filter((t) => Object.keys(t.inputSchema?.properties ?? {}).some((k) => credName(k))).map((t) => t.name + "(" + Object.keys(t.inputSchema.properties).filter((k) => credName(k)).join(",") + ")") : [];
  let mech;
  if (oauth) mech = "oauth";
  else if (xs.length) mech = "declared_secret";
  else if (srv && urlSecret(srv)) mech = "secret_in_url";
  else if (s.status === "ok" && toolArgSecret.length) mech = "tool_arg_secret";
  else if (s.status === "auth_required" || authSignal) mech = "auth_undeclared";
  else if (s.status === "ok" || p?.initializeOk) mech = "none";
  else mech = "unclassifiable";
  const kclass = mech === "declared_secret" ? strongestClass(xs, srv?.description) : null;
  // capabilities
  const toolCaps = new Set();
  const capTools = {};
  if (tools) for (const t of tools) {
    const w = writeSignal(t);
    for (const [cat, re] of Object.entries(CAP_TOOL)) if ((re.test(t.name) && w.write) || (cat === "money" && MONEY_PREFIX.test(t.name))) { toolCaps.add(cat); (capTools[cat] ??= []).push(t.name); }
    if (w.destructive) { toolCaps.add("delete_any"); (capTools.delete_any ??= []).push(t.name); }
  } else for (const n of toolNames12) {
    for (const [cat, re] of Object.entries(CAP_TOOL)) if ((re.test(n) && write12.has(n)) || (cat === "money" && MONEY_PREFIX.test(n))) { toolCaps.add(cat); (capTools[cat] ??= []).push(n); }
  }
  if (!tools && (s.metrics?.blastRadius?.destructiveTools ?? 0) > 0) toolCaps.add("delete_any");
  const dtext = [srv?.title, srv?.description, s.name].filter(Boolean).join(" ");
  const dCaps = descCaps(dtext);
  const rm = readme("S:" + s.url);
  const place = rm ? Object.entries(PLACE).filter(([, f]) => f(rm)).map(([k]) => k) : null;
  const scopedDoc = SCOPED.test((rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" "));
  const limitDoc = LIMIT_DOC.test((rm ?? "") + " " + dtext);
  const allText = (rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" ") + " " + (tools ? tools.map((t) => t.description ?? "").join(" ") : "");
  const scopedStrict = SCOPED_STRICT.test(allText);
  const spendLimit = SPEND_LIMIT.test(allText);
  const leakHits = [...leaks(rm ?? ""), ...leaks(JSON.stringify(srv ?? {}))];
  const mechAdj = mech === "tool_arg_secret" && !urlIn(s.url, M.toolArgCredential.true) ? "none" : mech;
  const moneyManual = toolCaps.has("money") ? (urlIn(s.url, M.moneyTool.direct) ? "direct" : urlIn(s.url, M.moneyTool.prepares) ? "prepares" : "no") : "";
  S.push({
    id: s.registryId, url: s.url, status1219: s.status, probe1226: p ? (p.error ? "err" : String(p.status)) : "", mech, mechAdj, keyClass: kclass ?? "", moneyManual,
    secretKinds: [...new Set(xs.map((x) => x.kind))].join("|"), secretNames: xs.map((x) => x.name).join("|"), secretNotMarked: xs.filter((x) => !x.isSecret).length,
    oauthScopes: (p?.prm?.scopes_supported ?? []).join(" "), dcr: !!p?.asMeta?.registration_endpoint,
    toolSource: tools ? "2026-12-26" : toolNames12.length ? "2026-12-19-names" : "none", toolCount: tools?.length ?? toolNames12.length,
    toolCaps: [...toolCaps].join("|"), capTools: Object.entries(capTools).map(([k, v]) => `${k}:${v.slice(0, 4).join(",")}`).join(" "), descCaps: dCaps.join("|"),
    toolArgSecret: toolArgSecret.slice(0, 3).join(" "),
    repo: srv?.repository?.url ?? "", readme: rf.get("S:" + s.url)?.result ?? "", place: place?.join("|") ?? "", scopedDoc, limitDoc, scopedStrict, spendLimit, spendGenuine: spendLimit && urlIn(s.url, M.spendLimit.true), leakCount: leakHits.length, leakKinds: [...new Set(leakHits)].join("|"),
  });
}

// ---------- P: package sample ----------
const pkgNames = JSON.parse(fs.readFileSync(D("package-sample.json"), "utf8"));
const P = pkgNames.names.map((n) => {
  const srv = reg.byName.get(n).server;
  const xs = secretInputs(srv);
  const rm = readme("P:" + n);
  const dtext = [srv.title, srv.description].filter(Boolean).join(" ");
  const leakHits = [...leaks(rm ?? ""), ...leaks(JSON.stringify(srv))];
  return { id: n, registryType: [...new Set((srv.packages ?? []).map((p) => p.registryType))].join("|"), keyClass: strongestClass(xs, srv.description), secretKinds: [...new Set(xs.map((x) => x.kind))].join("|"), secretNames: xs.map((x) => x.name).join("|"), secretNotMarked: xs.filter((x) => !x.isSecret).length,
    descCaps: descCaps(dtext).join("|"), repo: srv.repository?.url ?? "", readme: rf.get("P:" + n)?.result ?? "", place: rm ? Object.entries(PLACE).filter(([, f]) => f(rm)).map(([k]) => k).join("|") : "",
    scopedDoc: SCOPED.test((rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" ")), limitDoc: LIMIT_DOC.test((rm ?? "") + " " + dtext),
    scopedStrict: SCOPED_STRICT.test((rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" ")), spendLimit: SPEND_LIMIT.test((rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" ")), spendGenuine: SPEND_LIMIT.test((rm ?? "") + " " + dtext + " " + xs.map((x) => x.text).join(" ")) && M.spendLimit.true.includes(n), leakCount: leakHits.length, leakKinds: [...new Set(leakHits)].join("|") };
});

// ---------- R: whole registry, metadata only ----------
const R = { latest: reg.latest.length, withRemotes: 0, withPackages: 0, declares: 0, declaresRemote: 0, declaresPackage: 0, kinds: {}, classes: {}, notMarkedSecret: 0, credInputs: 0, urlSecret: 0, capsDesc: {}, capsDescDeclares: {}, capsDescNoDeclare: {}, leaks: [] };
for (const e of reg.latest) {
  const srv = e.server;
  const hasR = (srv.remotes ?? []).length > 0, hasP = (srv.packages ?? []).length > 0;
  if (hasR) R.withRemotes++;
  if (hasP) R.withPackages++;
  const xs = secretInputs(srv);
  const caps = descCaps([srv.title, srv.description].filter(Boolean).join(" "));
  for (const c of caps) R.capsDesc[c] = (R.capsDesc[c] ?? 0) + 1;
  if (urlSecret(srv)) R.urlSecret++;
  if (xs.length) {
    R.declares++;
    if (xs.some((x) => x.kind === "remote_header" || x.kind === "url_variable")) R.declaresRemote++;
    if (xs.some((x) => x.kind === "env_var" || x.kind === "argument")) R.declaresPackage++;
    for (const k of new Set(xs.map((x) => x.kind))) R.kinds[k] = (R.kinds[k] ?? 0) + 1;
    const c = strongestClass(xs, srv.description); R.classes[c] = (R.classes[c] ?? 0) + 1;
    for (const c2 of caps) R.capsDescDeclares[c2 + ":" + c] = (R.capsDescDeclares[c2 + ":" + c] ?? 0) + 1;
    R.credInputs += xs.length; R.notMarkedSecret += xs.filter((x) => !x.isSecret).length;
  } else for (const c2 of caps) R.capsDescNoDeclare[c2] = (R.capsDescNoDeclare[c2] ?? 0) + 1;
  const lk = leaks(JSON.stringify(srv));
  if (lk.length) R.leaks.push({ id: srv.name, kinds: [...new Set(lk)] });
}

// ---------- write ----------
function csv(rows) {
  const ks = Object.keys(rows[0]);
  const esc = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return [ks.join(","), ...rows.map((r) => ks.map((k) => esc(r[k])).join(","))].join("\n") + "\n";
}
fs.writeFileSync(D("classified-sample.csv"), csv(S));
fs.writeFileSync(D("classified-packages.csv"), csv(P));
const count = (rows, f) => rows.reduce((m, r) => { for (const k of [].concat(f(r)).filter((x) => x !== "" && x != null)) m[k] = (m[k] ?? 0) + 1; return m; }, {});
const summary = {
  generatedAt: new Date().toISOString(), registryFetchedAt: reg.fetchedAt, sampleRegistryJoin: { fromLatest: sreg.fromLatest, fromVersion: sreg.fromVersion, missing: sreg.missing, versionChanged: sreg.versionChanged },
  S: { n: S.length, mech: count(S, (r) => r.mech), mechAdj: count(S, (r) => r.mechAdj), moneyManual: count(S, (r) => r.moneyManual),
    moneyRealByMech: count(S.filter((r) => r.moneyManual === "direct" || r.moneyManual === "prepares"), (r) => r.moneyManual + ":" + r.mechAdj + (r.keyClass ? "/" + r.keyClass : "")),
    capToolNonMoneyByMech: count(S.filter((r) => /messaging|db_write|repo_write|delete_any/.test(r.toolCaps)), (r) => r.mechAdj + (r.keyClass ? "/" + r.keyClass : "")),
    writeAnyByMech: count(S.filter((r) => r.moneyManual === "direct" || r.moneyManual === "prepares" || /messaging|db_write|repo_write|delete_any/.test(r.toolCaps)), (r) => r.mechAdj + (r.keyClass ? "/" + r.keyClass : "")),
    writeAnyN: S.filter((r) => r.moneyManual === "direct" || r.moneyManual === "prepares" || /messaging|db_write|repo_write|delete_any/.test(r.toolCaps)).length, keyClass: count(S, (r) => r.keyClass), secretKinds: count(S, (r) => r.secretKinds.split("|")),
    oauthDcr: S.filter((r) => r.mech === "oauth" && r.dcr).length, oauthWithScopes: S.filter((r) => r.mech === "oauth" && r.oauthScopes).length,
    oauthAlsoDeclaresHeader: S.filter((r) => r.mech === "oauth" && r.secretKinds).length,
    toolSource: count(S, (r) => r.toolSource), toolCaps: count(S, (r) => r.toolCaps.split("|")), descCaps: count(S, (r) => r.descCaps.split("|")),
    capableTool: S.filter((r) => r.toolCaps).length, capableAny: S.filter((r) => r.toolCaps || r.descCaps).length,
    capableByMech: count(S.filter((r) => r.toolCaps || r.descCaps), (r) => r.mech), capableToolByMech: count(S.filter((r) => r.toolCaps), (r) => r.mech),
    moneyByMech: count(S.filter((r) => /money/.test(r.toolCaps + r.descCaps)), (r) => r.mech), moneyToolByMech: count(S.filter((r) => /money/.test(r.toolCaps)), (r) => r.mech),
    readme: count(S, (r) => r.readme), readmeCred: count(S.filter((r) => r.readme === "ok" && ["oauth", "declared_secret", "auth_undeclared", "secret_in_url", "tool_arg_secret"].includes(r.mechAdj)), (r) => r.place ? r.place.split("|") : ["(no placement match)"]),
    readmeCredN: S.filter((r) => r.readme === "ok" && ["oauth", "declared_secret", "auth_undeclared", "secret_in_url", "tool_arg_secret"].includes(r.mechAdj)).length,
    scopedDoc: S.filter((r) => r.scopedDoc).length, limitDoc: S.filter((r) => r.limitDoc).length, scopedDocCapable: S.filter((r) => r.scopedDoc && (r.toolCaps || r.descCaps)).length, limitDocCapable: S.filter((r) => r.limitDoc && (r.toolCaps || r.descCaps)).length,
    scopedStrict: S.filter((r) => r.scopedStrict).length, spendLimit: S.filter((r) => r.spendLimit).length, spendGenuine: S.filter((r) => r.spendGenuine).length,
    spendGenuineMoney: S.filter((r) => r.spendGenuine && (r.moneyManual === "direct" || r.moneyManual === "prepares")).length,
    oauthScopeShape: count(S.filter((r) => r.mech === "oauth"), (r) => { const sc = r.oauthScopes.split(" ").filter((x) => x && !/^(openid|profile|email|offline_access)$/.test(x)); return !r.oauthScopes ? "no scopes advertised" : sc.length === 0 ? "OIDC scopes only" : sc.length === 1 ? "one non-OIDC scope" : "2+ non-OIDC scopes"; }),
    scopedStrictWrite: S.filter((r) => r.scopedStrict && (r.moneyManual === "direct" || r.moneyManual === "prepares" || /messaging|db_write|repo_write|delete_any/.test(r.toolCaps))).length,
    spendLimitMoney: S.filter((r) => r.spendLimit && (r.moneyManual === "direct" || r.moneyManual === "prepares")).length,
    leaks: S.filter((r) => r.leakCount).map((r) => ({ id: r.id, kinds: r.leakKinds })) },
  P: { population: pkgNames.population, n: P.length, keyClass: count(P, (r) => r.keyClass), secretKinds: count(P, (r) => r.secretKinds.split("|")), readme: count(P, (r) => r.readme), place: count(P.filter((r) => r.readme === "ok"), (r) => r.place ? r.place.split("|") : ["(no placement match)"]), readmeOk: P.filter((r) => r.readme === "ok").length,
    descCaps: count(P, (r) => r.descCaps.split("|")), capable: P.filter((r) => r.descCaps).length, capableByClass: count(P.filter((r) => r.descCaps), (r) => r.keyClass), moneyByClass: count(P.filter((r) => /money/.test(r.descCaps)), (r) => r.keyClass),
    scopedDoc: P.filter((r) => r.scopedDoc).length, limitDoc: P.filter((r) => r.limitDoc).length, scopedStrict: P.filter((r) => r.scopedStrict).length, spendLimit: P.filter((r) => r.spendLimit).length, spendGenuine: P.filter((r) => r.spendGenuine).length, moneyScopedStrict: P.filter((r) => r.scopedStrict && /money/.test(r.descCaps)).length, notMarkedSecret: P.reduce((a, r) => a + r.secretNotMarked, 0), leaks: P.filter((r) => r.leakCount).map((r) => ({ id: r.id, kinds: r.leakKinds })) },
  R,
};
fs.writeFileSync(D("summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 1).slice(0, 6000));
