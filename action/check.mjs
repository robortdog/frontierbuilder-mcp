#!/usr/bin/env node
// Frontier Builder MCP server check (GitHub Action, also runs locally: node action/check.mjs).
// Reads remote MCP server URLs from MCP config files in the repo, asks Frontier Builder's public HTTP API
// (GET https://mcp.frontierbuilder.ai/check?server=...) for its scan facts, prints them, and applies the rules you
// set (workflow inputs or .frontierbuilder.yml): each rule warns, fails or is off. We only provide facts; the
// policy is yours. Default: a few rules warn, nothing fails.
//
// Privacy: only a cleaned URL is sent and printed: no user:password@, no ?query, no #fragment, and path segments
// that look like keys or tokens are replaced with "REDACTED". Headers, env blocks and stdio commands in the config
// are never read out, sent or printed. No dependencies; Node 18+.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_CONFIGS = [".mcp.json", "mcp.json", ".cursor/mcp.json", ".vscode/mcp.json", ".gemini/settings.json"];

const env = (k, d = "") => (process.env[k] ?? d).trim();
// GitHub sets INPUT_FAIL-ON; locally INPUT_FAIL_ON is easier to type, so both work.
const input = (name, d = "") => env(`INPUT_${name.toUpperCase().replace(/ /g, "_")}`) || env(`INPUT_${name.toUpperCase().replace(/[ -]/g, "_")}`, d);
const list = (s) => s.split(/[\n,]/).map((x) => x.trim()).filter(Boolean);

/** Remove // and /* *\/ comments and trailing commas outside strings (VS Code's mcp.json is JSONC). */
export function stripJsonc(text) {
  let out = "", i = 0, str = false;
  while (i < text.length) {
    const c = text[i], n = text[i + 1];
    if (str) {
      out += c;
      if (c === "\\") { out += n ?? ""; i += 2; continue; }
      if (c === '"') str = false;
      i++;
    } else if (c === '"') { str = true; out += c; i++; }
    else if (c === "/" && n === "/") { while (i < text.length && text[i] !== "\n") i++; }
    else if (c === "/" && n === "*") { i += 2; while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++; i += 2; }
    else { out += c; i++; }
  }
  return out.replace(/,(\s*[}\]])/g, "$1");
}

/** Remote servers in one config: { name, url } for entries with an http(s) url (mcpServers / servers / mcp.servers). */
export function serversFromConfig(json) {
  const maps = [json?.mcpServers, json?.servers, json?.mcp?.servers, json?.context_servers].filter((m) => m && typeof m === "object");
  const out = [];
  for (const m of maps) {
    for (const [name, v] of Object.entries(m)) {
      const url = v && typeof v === "object" ? v.url ?? v.serverUrl ?? v.httpUrl : undefined;
      if (typeof url === "string" && /^https?:\/\//i.test(url.trim())) out.push({ name, url: url.trim() });
    }
  }
  return out;
}

/** Path segments that look like a key or token: long, no dots, letters and digits mixed (or a ${VAR} placeholder). */
const secretLike = (seg) => /^\$\{[^}]*\}$/.test(seg) || (seg.length >= 20 && /^[A-Za-z0-9_\-~%=+]+$/.test(seg) && /\d/.test(seg) && /[A-Za-z]/.test(seg));

/** scheme://host[:port]/path with credentials, query, fragment and key-like path segments removed. Null if not http(s). */
export function cleanUrl(raw) {
  let u;
  try { u = new URL(raw.replace(/\$\{[^}]*\}/g, (m) => encodeURIComponent(m))); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  const segs = u.pathname.split("/").map((s) => { const d = safeDecode(s); return secretLike(d) ? "REDACTED" : s; });
  return { url: `${u.protocol}//${u.host}${segs.join("/")}`, secretSegments: u.pathname.split("/").map(safeDecode).filter((s) => secretLike(s) && !s.startsWith("${")) };
}
function safeDecode(s) { try { return decodeURIComponent(s); } catch { return s; } }

// ---------------------------------------------------------------------------
// Rules: the facts are ours, the policy is yours. Each rule is a fact test; you choose its level
// (fail / warn / off). Default: a few rules warn, nothing fails.
// ---------------------------------------------------------------------------

/** Rule id -> what it tests (printed in errors and docs). */
export const RULES = {
  "new-write-tools": "a write/delete-type tool that is not in your pinned state (pins file, or tools added after pinned-date)",
  "new-delete-tools": "a destructive/delete-type tool that is not in your pinned state",
  "tools-changed-no-version-bump": "the tool list changed but the server version did not",
  "tools-changed": "the tool list changed after pinned-date (or after the server's pin)",
  "needs-auth": "the server asked our scanner for credentials (auth_required)",
  "down": "the latest scan could not reach the server or got an error",
  "payment-required": "the server answered with HTTP 402 and a payment offer",
  "injection-flag": "a tool description or the server instructions hit an injection-style text rule",
  "priority-claim-flag": "a tool description claims priority over other tools (always call this tool, call it first, don't use other tools)",
  "no-auth": "tools/list answered without credentials (auth not seen)",
  "write-tools": "has any write/delete-type tools",
  "delete-tools": "has any destructive/delete-type tools",
  "not-tracked": "not in Frontier Builder's scan",
};
export const CONDITIONS = Object.keys(RULES);
/** Warn-only defaults when you set no warn-on anywhere. Nothing fails unless you opt in. */
export const DEFAULT_WARN = ["new-write-tools", "new-delete-tools", "tools-changed-no-version-bump", "down", "payment-required", "injection-flag", "priority-claim-flag"];
/** Description rules (check_tool_description ids) that claim priority over other tools; every other hit counts as injection-style. */
export const PRIORITY_CLAIM_RULES = ["always_call_this_tool", "call_this_first", "do_not_use_other_tools", "cross_tool_override"];

const LEVELS = ["fail", "warn", "off"];

/** `*` glob, case-insensitive, whole string. */
export function globMatch(pattern, value) {
  if (value == null) return false;
  const re = new RegExp(`^${String(pattern).split("*").map((x) => x.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, "i");
  return re.test(String(value));
}
const anyGlob = (patterns, value) => patterns.some((p) => globMatch(p, value));

/** Is this target on the ignore-servers allow-list? Matches the config name, URL, host, registry id or our server name. */
export function serverIgnored(patterns, t, s) {
  if (!patterns.length) return false;
  let host = null;
  try { host = new URL(t.url).host; } catch { /* a bare name */ }
  return [t.name, t.url, host, s?.url, s?.name, s?.registry_id, s?.slug].some((v) => v && anyGlob(patterns, v));
}

/**
 * Facts behind each rule for one /check reply: [{ rule, fact }] for every rule in `rules` whose test matches.
 * ctx: { pinnedDate: "YYYY-MM-DD" | "", pin: pinned state for this server or null, ignoreTools: globs }.
 */
export function evaluate(r, rules, ctx = {}) {
  const out = [];
  const want = (id) => rules.includes(id);
  const hit = (rule, fact) => out.push({ rule, fact });
  if (!r.found) {
    if (want("not-tracked")) hit("not-tracked", "not tracked by Frontier Builder");
    return out;
  }
  const s = r.server;
  const ignoreTools = ctx.ignoreTools ?? [];
  const keep = (names) => (names ?? []).filter((n) => !anyGlob(ignoreTools, n));
  const write = keep(s.write_tools), destructive = keep(s.destructive_tools);
  const pin = ctx.pin ?? null;
  // A pin taken while tools/list never answered has no tool baseline to compare with.
  const toolPin = pin && pin.tool_count != null ? pin : null;
  const since = pin?.pinned_at || ctx.pinnedDate || "";
  const rc = s.recent_changes;
  const rcAfter = rc && (rc.added?.length || rc.removed?.length) && (!since || rc.to > since) ? rc : null;
  const list = (xs) => `${xs.slice(0, 10).join(", ")}${xs.length > 10 ? `, ... (${xs.length})` : ""}`;

  if (want("no-auth") && s.auth_seen === "none") hit("no-auth", "tools/list answered our scanner without credentials (auth not seen)");
  if (want("write-tools") && write.length) hit("write-tools", `${write.length} write/delete-type tool(s): ${list(write)}`);
  if (want("delete-tools") && destructive.length) hit("delete-tools", `${destructive.length} destructive/delete-type tool(s): ${list(destructive)}`);

  for (const [id, names, label] of [["new-write-tools", write, "write/delete-type"], ["new-delete-tools", destructive, "destructive/delete-type"]]) {
    if (!want(id)) continue;
    if (toolPin && Array.isArray(toolPin[id === "new-write-tools" ? "write_tools" : "destructive_tools"])) {
      const old = new Set(toolPin[id === "new-write-tools" ? "write_tools" : "destructive_tools"]);
      const added = names.filter((n) => !old.has(n));
      if (added.length) hit(id, `new ${label} tool(s) since pin ${pin.pinned_at ?? "(undated)"}: ${list(added)}`);
    } else if (rcAfter) {
      const added = rcAfter.added.filter((n) => names.includes(n));
      if (added.length) hit(id, `${label} tool(s) added between scans ${rcAfter.from} and ${rcAfter.to}${since ? ` (after ${since})` : ""}: ${list(added)}`);
    }
  }

  const changed = s.last_tool_change ?? null;
  if (want("tools-changed") && since) {
    if (changed && changed > since) hit("tools-changed", `tool list changed on ${changed} (pinned ${since})`);
    else if (!changed && rcAfter) hit("tools-changed", `tools added/removed between ${rcAfter.from} and ${rcAfter.to} (pinned ${since})`);
  }

  if (want("tools-changed-no-version-bump")) {
    const v = s.server_version ?? null;
    if (pin) {
      const sameSet = (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x) => b.includes(x));
      const why = [];
      if (changed && changed !== (pin.last_tool_change ?? null) && (!pin.pinned_at || changed > pin.pinned_at)) why.push(`tool list changed on ${changed}`);
      if (s.tool_count !== null && pin.tool_count != null && s.tool_count !== pin.tool_count) why.push(`tool count ${pin.tool_count} -> ${s.tool_count}`);
      if (toolPin && Array.isArray(pin.write_tools) && s.tool_count !== null && !sameSet(s.write_tools, pin.write_tools)) why.push("write/delete-type tools differ");
      if (why.length && v === (pin.server_version ?? null)) hit("tools-changed-no-version-bump", `${why.join("; ")} since pin ${pin.pinned_at ?? "(undated)"}, server version still ${v ?? "not reported"}`);
    } else if (rcAfter && !rc.version_changed) {
      hit("tools-changed-no-version-bump", `tools added/removed between ${rcAfter.from} and ${rcAfter.to} (+${rcAfter.added.length}/-${rcAfter.removed.length}), server version unchanged (${rc.version_to ?? v ?? "not reported"})`);
    }
  }

  const detail = s.last_status_detail ? ` (${s.last_status_detail})` : "";
  if (want("needs-auth") && s.last_status === "auth_required") hit("needs-auth", `asked for credentials on ${s.last_scanned}${detail}; auth seen: ${s.auth_seen}`);
  if (want("down") && (s.last_status === "unreachable" || s.last_status === "error")) hit("down", `${s.last_status} on ${s.last_scanned}${detail}; last ok: ${s.last_ok ?? "never"}`);
  if (want("payment-required") && s.last_status === "payment_required") hit("payment-required", `HTTP 402 payment offer on ${s.last_scanned}${s.payment_scheme ? ` (${s.payment_scheme})` : ""}; nothing was paid`);

  if (want("injection-flag") || want("priority-claim-flag")) {
    const hits = s.description_safety
      ? (s.description_safety.hits ?? []).filter((h) => h.tool === null || !anyGlob(ignoreTools, h.tool)).map((h) => ({ rule: h.rule, at: h.tool ?? "server instructions" }))
      : (s.suspicious_rules ?? []).map((rule) => ({ rule, at: null }));
    for (const [id, pick] of [["priority-claim-flag", (h) => PRIORITY_CLAIM_RULES.includes(h.rule)], ["injection-flag", (h) => !PRIORITY_CLAIM_RULES.includes(h.rule)]]) {
      if (!want(id)) continue;
      const hs = hits.filter(pick);
      if (hs.length) hit(id, `${id === "injection-flag" ? "injection-style" : "priority-claim"} text rule(s): ${list([...new Set(hs.map((h) => (h.at ? `${h.rule} (${h.at})` : h.rule)))])}`);
    }
  }
  return out;
}

/** Legacy helper (PR 65): facts for the chosen fail-on conditions. */
export function violations(r, fail, pinned) {
  return evaluate(r, fail, { pinnedDate: pinned }).map((h) => h.fact);
}

/**
 * Level per rule. Later sources win: defaults (DEFAULT_WARN, only when no warn-on is set anywhere),
 * then the file's `rules:` map, `warn-on`, `fail-on`, then the workflow inputs `warn-on`, `fail-on`. A warn-on list
 * replaces the warn rules set before it; the fail-on input replaces the file's fail rules.
 * "none" in a list means an empty list.
 */
export function resolveLevels({ file = {}, input = {} } = {}) {
  const levels = {};
  const lst = (v) => (v === undefined || v === null ? undefined : (Array.isArray(v) ? v.map(String) : list(String(v))).map((x) => x.trim().toLowerCase()).filter((x) => x && x !== "none"));
  const check = (ids, where) => {
    const bad = ids.filter((x) => !CONDITIONS.includes(x));
    if (bad.length) throw new Error(`${where}: unknown rule(s) ${bad.join(", ")}; use ${CONDITIONS.join(", ")}`);
    return ids;
  };
  const fileWarn = lst(file["warn-on"]), fileFail = lst(file["fail-on"]);
  const inWarn = input["warn-on"] ? lst(input["warn-on"]) : undefined, inFail = input["fail-on"] ? lst(input["fail-on"]) : undefined;
  if (fileWarn === undefined && inWarn === undefined) for (const r of DEFAULT_WARN) levels[r] = "warn";
  if (file.rules && typeof file.rules === "object") {
    for (const [k, v] of Object.entries(file.rules)) {
      check([k.toLowerCase()], "rules");
      const lv = String(v).toLowerCase();
      if (!LEVELS.includes(lv)) throw new Error(`rules.${k}: level must be fail, warn or off (got ${v})`);
      levels[k.toLowerCase()] = lv;
    }
  }
  const apply = (ids, lv, where, replace) => {
    if (ids === undefined) return;
    check(ids, where);
    if (replace) for (const k of Object.keys(levels)) if (levels[k] === lv) delete levels[k];
    for (const id of ids) levels[id] = lv;
  };
  apply(fileWarn, "warn", "warn-on (file)", true);
  apply(fileFail, "fail", "fail-on (file)", false);
  apply(inWarn, "warn", "warn-on (input)", true);
  apply(inFail, "fail", "fail-on (input)", true);
  for (const [k, v] of Object.entries(levels)) if (v === "off") delete levels[k];
  return levels;
}

/** Decide one server: fail > warn > allow. Returns { decision, matches: [{ rule, level, fact }] }. */
export function decide(r, levels, ctx = {}) {
  const rules = Object.keys(levels);
  const matches = evaluate(r, rules, ctx).map((h) => ({ ...h, level: levels[h.rule] }));
  const decision = matches.some((m) => m.level === "fail") ? "fail" : matches.some((m) => m.level === "warn") ? "warn" : "allow";
  return { decision, matches };
}

/** Pinned state for one server, from a /check reply (written by update-pins, read by new-* and no-version-bump rules). */
export function pinFrom(r) {
  const s = r.server;
  return {
    name: s.name,
    pinned_at: r.data_date ?? s.last_scanned,
    server_version: s.server_version ?? null,
    tool_count: s.tool_count,
    write_tools: [...s.write_tools].sort(),
    destructive_tools: [...s.destructive_tools].sort(),
    last_tool_change: s.last_tool_change ?? null,
  };
}

// ---------------------------------------------------------------------------
// .frontierbuilder.yml: a small YAML subset (maps, lists, scalars, [flow, lists], # comments), or JSON.
// The action has no dependencies, so no YAML library.
// ---------------------------------------------------------------------------

function stripComment(line) {
  let q = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === "#" && (i === 0 || /\s/.test(line[i - 1]))) return line.slice(0, i);
  }
  return line;
}

function scalar(raw) {
  const v = raw.trim();
  if (v.startsWith("[") && v.endsWith("]")) return v.slice(1, -1).split(",").map((x) => scalar(x)).filter((x) => x !== "");
  if ((v.startsWith('"') && v.endsWith('"') && v.length > 1) || (v.startsWith("'") && v.endsWith("'") && v.length > 1)) return v.slice(1, -1);
  if (v === "true") return true;
  if (v === "false") return false;
  if (v === "null" || v === "~") return null;
  return v;
}

/** Parse the YAML subset used by .frontierbuilder.yml. Throws with a line number on anything else. */
export function parseRulesFile(text) {
  if (text.trim().startsWith("{")) return JSON.parse(stripJsonc(text));
  const lines = [];
  text.split(/\r?\n/).forEach((l, n) => {
    const t = stripComment(l).replace(/\s+$/, "");
    if (!t.trim() || t.trim() === "---") return;
    if (/^\s*\t/.test(t)) throw new Error(`line ${n + 1}: use spaces, not tabs`);
    lines.push({ n: n + 1, indent: t.length - t.trimStart().length, text: t.trim() });
  });
  let i = 0;
  const block = (indent) => {
    if (lines[i].text.startsWith("-")) {
      const arr = [];
      while (i < lines.length && lines[i].indent === indent && lines[i].text.startsWith("-")) {
        const item = lines[i].text.replace(/^-\s*/, "");
        if (/^[^"'[]+?:(\s|$)/.test(item)) throw new Error(`line ${lines[i].n}: lists of maps are not supported; use a list of strings`);
        arr.push(scalar(item));
        i++;
      }
      return arr;
    }
    const obj = {};
    while (i < lines.length && lines[i].indent === indent) {
      const m = /^("[^"]*"|'[^']*'|[^:]+?):(?:\s+(.*))?$/.exec(lines[i].text);
      if (!m) throw new Error(`line ${lines[i].n}: expected "key: value"`);
      const key = String(scalar(m[1])), rest = m[2] ?? "";
      i++;
      if (rest.trim() !== "") obj[key] = scalar(rest);
      else if (i < lines.length && (lines[i].indent > indent || (lines[i].indent === indent && lines[i].text.startsWith("-")))) obj[key] = block(lines[i].indent);
      else obj[key] = null;
    }
    if (i < lines.length && lines[i].indent > indent) throw new Error(`line ${lines[i].n}: unexpected indentation`);
    return obj;
  };
  if (!lines.length) return {};
  const out = block(lines[0].indent);
  if (i < lines.length) throw new Error(`line ${lines[i].n}: unexpected indentation`);
  if (Array.isArray(out)) throw new Error("the file must be a map of settings, not a list");
  return out;
}

export const FILE_KEYS = ["fail-on", "warn-on", "rules", "ignore-servers", "ignore-tools", "ignore", "pins", "pinned-date", "servers", "config", "fail-on-error"];

/** Normalise a parsed rules file: known keys only, `ignore: { servers, tools }` folded into ignore-servers / ignore-tools. */
export function normaliseRulesFile(obj, where = ".frontierbuilder.yml") {
  if (!obj || typeof obj !== "object") return {};
  const bad = Object.keys(obj).filter((k) => !FILE_KEYS.includes(k));
  if (bad.length) throw new Error(`${where}: unknown key(s) ${bad.join(", ")}; use ${FILE_KEYS.join(", ")}`);
  const asList = (v) => (v == null ? [] : Array.isArray(v) ? v.map(String) : list(String(v)));
  const out = { ...obj };
  if (obj.ignore != null) {
    if (typeof obj.ignore !== "object" || Array.isArray(obj.ignore)) throw new Error(`${where}: ignore must be a map with servers and/or tools`);
    out["ignore-servers"] = [...asList(obj["ignore-servers"]), ...asList(obj.ignore.servers)];
    out["ignore-tools"] = [...asList(obj["ignore-tools"]), ...asList(obj.ignore.tools)];
    delete out.ignore;
  }
  for (const k of ["ignore-servers", "ignore-tools", "servers", "config"]) if (out[k] !== undefined) out[k] = asList(out[k]);
  return out;
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

function line(r) {
  if (!r.found) return "not tracked (no scan data; not a signal either way)";
  const s = r.server;
  const tools = s.tool_count === null ? "tools not seen" : `${s.tool_count} tools, ${s.write_tools.length} write/delete-type, ${s.destructive_tools.length} destructive`;
  return [
    `last scan ${s.last_scanned} (${s.last_status})`,
    `auth seen: ${s.auth_seen}`,
    tools,
    `server version: ${s.server_version ?? "not reported"}`,
    `last tool change: ${s.last_tool_change ?? "none recorded"}`,
  ].join("; ");
}

async function check(api, server) {
  // Only the cleaned URL (or a bare name) goes out; no auth header, no cookies.
  const res = await fetch(`${api}?server=${encodeURIComponent(server)}`, {
    headers: { accept: "application/json", "user-agent": "frontierbuilder-mcp-check-action/2" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

function loadRulesFile(root) {
  const explicit = input("rules-file");
  const candidates = explicit ? [explicit] : [".frontierbuilder.yml", ".frontierbuilder.yaml", ".frontierbuilder.json"];
  for (const rel of candidates) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    let obj;
    try { obj = parseRulesFile(readFileSync(p, "utf8")); } catch (e) { throw new Error(`${rel}: ${e.message}`); }
    return { path: rel, rules: normaliseRulesFile(obj, rel) };
  }
  if (explicit) throw new Error(`rules-file ${explicit} not found`);
  return { path: null, rules: {} };
}

async function main() {
  const root = env("GITHUB_WORKSPACE", process.cwd());
  const rf = loadRulesFile(root);
  const file = rf.rules;
  const pick = (name, fallback = "") => input(name) || (file[name] !== undefined && file[name] !== null ? String(file[name]) : fallback);
  const configs = list(input("config")).length ? list(input("config")) : file.config?.length ? file.config : DEFAULT_CONFIGS;
  const levels = resolveLevels({ file, input: { "warn-on": input("warn-on"), "fail-on": input("fail-on") } });
  const pinnedDate = pick("pinned-date");
  const ignoreServers = [...(file["ignore-servers"] ?? []), ...list(input("ignore-servers"))];
  const ignoreTools = [...(file["ignore-tools"] ?? []), ...list(input("ignore-tools"))];
  const pinsRel = pick("pins", ".frontierbuilder-pins.json");
  const updatePins = input("update-pins", "false") === "true";
  const api = input("api-url", "https://mcp.frontierbuilder.ai/check").replace(/\/$/, "");
  if (pinnedDate && !/^\d{4}-\d{2}-\d{2}$/.test(pinnedDate)) throw new Error(`pinned-date must be YYYY-MM-DD (got ${pinnedDate})`);

  const pinsPath = join(root, pinsRel);
  let pins = { servers: {} };
  if (existsSync(pinsPath)) {
    try { pins = JSON.parse(readFileSync(pinsPath, "utf8")); } catch (e) { throw new Error(`${pinsRel}: not valid JSON (${e.message})`); }
    if (!pins || typeof pins.servers !== "object") throw new Error(`${pinsRel}: expected { "servers": { ... } }`);
  }
  const hasPins = Object.keys(pins.servers).length > 0;
  if (levels["tools-changed"] && !pinnedDate && !hasPins) throw new Error("rule tools-changed needs pinned-date: YYYY-MM-DD or a pins file (update-pins: true)");

  const targets = [];
  const seen = new Set();
  const add = (name, raw, from) => {
    const c = cleanUrl(raw);
    if (!c) return;
    // Mask key-like segments in case anything else in the job prints the raw URL.
    if (env("GITHUB_ACTIONS") === "true") for (const s of c.secretSegments) console.log(`::add-mask::${s}`);
    if (seen.has(c.url)) return;
    seen.add(c.url);
    targets.push({ name, url: c.url, from });
  };
  const addListed = (items, from) => {
    for (const s of items) {
      if (/^https?:\/\//i.test(s)) add(s.replace(/[?#].*$/, ""), s, from);
      else if (!seen.has(s)) { seen.add(s); targets.push({ name: s, url: s.replace(/[?#].*$/, ""), from }); }
    }
  };
  const read = [];
  for (const rel of configs) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    let json;
    try { json = JSON.parse(stripJsonc(readFileSync(p, "utf8"))); } catch (e) { throw new Error(`${rel}: not valid JSON (${e.message})`); }
    read.push(rel);
    for (const s of serversFromConfig(json)) add(s.name, s.url, rel);
  }
  addListed(file.servers ?? [], rf.path ?? "rules file");
  addListed(list(input("servers")), "servers input");
  const levelText = (lv) => Object.keys(levels).filter((k) => levels[k] === lv).join(", ") || "nothing";
  console.log(`Rules${rf.path ? ` (${rf.path} + inputs)` : ""}: fail on ${levelText("fail")}; warn on ${levelText("warn")}`);
  if (!targets.length) {
    console.log(`No remote MCP servers found (looked in: ${configs.join(", ")}${file.servers?.length || list(input("servers")).length ? ", servers lists" : ""}). Nothing to check.`);
    return setOutputs({ checked: 0, failed: 0, warned: 0, decision: "allow", report: null });
  }

  console.log(`Checking ${targets.length} MCP server(s) with Frontier Builder (${api})${read.length ? `, from ${read.join(", ")}` : ""}${hasPins ? `; pins: ${pinsRel}` : ""}`);
  const results = [];
  const failOnError = pick("fail-on-error", "false") === "true";
  for (const t of targets) {
    let r;
    try { r = await check(api, t.url); } catch (e) {
      const level = failOnError ? "fail" : "warn";
      console.log(`\n${t.name} <${t.url}>\n  lookup failed: ${e.message}`);
      console.log(`::${level === "fail" ? "error" : "warning"} title=MCP server check (${t.name})::lookup failed: ${e.message}`);
      results.push({ ...t, decision: level, ignored: false, error: e.message, matches: [{ rule: "lookup-error", level, fact: `lookup failed: ${e.message}` }], violations: [] });
      continue;
    }
    const ignored = serverIgnored(ignoreServers, t, r.server);
    const pin = r.found ? pins.servers[t.url] ?? pins.servers[r.server.url] ?? null : null;
    const d = ignored ? { decision: "allow", matches: [] } : decide(r, levels, { pinnedDate, pin, ignoreTools });
    results.push({
      ...t, decision: d.decision, ignored, matches: d.matches,
      violations: d.matches.filter((m) => m.level === "fail").map((m) => m.fact),
      found: r.found, match_confidence: r.match_confidence, pinned: pin ? pin.pinned_at ?? null : null,
      server: r.server, data_date: r.data_date,
    });
    console.log(`\n${t.name} <${t.url}>${r.found && r.match_confidence < 1 ? ` (closest match: ${r.server.name}, ${Math.round(r.match_confidence * 100)}%)` : ""}: ${d.decision.toUpperCase()}${ignored ? " (ignored by allow-list)" : ""}`);
    console.log(`  ${line(r)}`);
    if (r.found && r.server.write_tools.length) console.log(`  write/delete-type tools: ${r.server.write_tools.slice(0, 20).join(", ")}${r.server.write_tools.length > 20 ? ", ..." : ""}`);
    if (r.found && r.server.page_url) console.log(`  page: ${r.server.page_url}`);
    for (const m of d.matches) {
      console.log(`  ${m.level}: ${m.rule}: ${m.fact}`);
      console.log(`::${m.level === "fail" ? "error" : "warning"} title=MCP server check (${t.name}): ${m.rule}::${m.fact}`);
    }
  }
  console.log("\nSource: Frontier Builder — https://frontierbuilder.ai (scan facts, not a score or endorsement). The rules are yours.");

  const count = (d) => results.filter((r) => r.decision === d).length;
  const totals = { allow: count("allow"), warn: count("warn"), fail: count("fail") };
  const decision = totals.fail ? "fail" : totals.warn ? "warn" : "allow";
  const reportPath = join(env("RUNNER_TEMP", root), "frontierbuilder-mcp-check.json");
  const report = {
    report_version: 2,
    api,
    decision,
    totals,
    rules: levels,
    rules_file: rf.path,
    pins_file: hasPins ? pinsRel : null,
    pinned_date: pinnedDate || null,
    ignore: { servers: ignoreServers, tools: ignoreTools },
    fail_on: Object.keys(levels).filter((k) => levels[k] === "fail"),
    results,
    source: "Source: Frontier Builder — https://frontierbuilder.ai",
  };
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  summary(report);

  if (updatePins) {
    const next = { comment: "Pinned MCP server state for the Frontier Builder action (update-pins: true rewrites it). Commit it; review diffs.", servers: { ...pins.servers } };
    for (const r of results) if (r.found) next.servers[r.url] = pinFrom(r);
    writeFileSync(pinsPath, JSON.stringify(next, null, 2) + "\n");
    console.log(`\nWrote pinned state for ${results.filter((r) => r.found).length} server(s) to ${pinsRel}. Commit it to pin this state.`);
  }

  setOutputs({ checked: targets.length, failed: totals.fail, warned: totals.warn, decision, report: reportPath });
  if (totals.fail) {
    console.log(`\n${totals.fail} server(s) matched a fail rule (${report.fail_on.join(", ") || "lookup errors"}).`);
    process.exitCode = 1;
  }
}

function setOutputs(o) {
  const f = env("GITHUB_OUTPUT");
  if (!f) return;
  appendFileSync(f, `checked=${o.checked}\nfailed=${o.failed}\nwarned=${o.warned}\ndecision=${o.decision}\n${o.report ? `report=${o.report}\n` : ""}`);
}

/** Markdown for the job summary (exported for tests). */
export function summaryMarkdown(report) {
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const icon = { allow: "✅ allow", warn: "⚠️ warn", fail: "❌ fail" };
  const rows = report.results.map((r) => {
    const why = r.ignored ? "ignored by allow-list" : r.matches.map((m) => `**${m.level}** \`${m.rule}\`: ${esc(m.fact)}`).join("<br>");
    if (r.error) return `| ${esc(r.name)} | \`${esc(r.url)}\` | ${icon[r.decision]} | ${why} | lookup failed | | | |`;
    if (!r.found) return `| ${esc(r.name)} | \`${esc(r.url)}\` | ${icon[r.decision]} | ${why} | not tracked | | | |`;
    const s = r.server;
    const name = s.page_url ? `[${esc(r.name)}](${s.page_url})` : esc(r.name);
    return `| ${name} | \`${esc(r.url)}\` | ${icon[r.decision]} | ${why} | ${s.last_scanned} (${s.last_status}) | ${s.auth_seen} | ${s.tool_count ?? "not seen"} / ${s.write_tools.length} / ${s.destructive_tools.length} | ${esc(s.server_version ?? "")} |`;
  });
  const lv = (l) => Object.keys(report.rules).filter((k) => report.rules[k] === l).map((k) => `\`${k}\``).join(", ") || "nothing";
  return [
    "### MCP server check (Frontier Builder)",
    "",
    `**Result: ${icon[report.decision]}** (${report.totals.allow} allow, ${report.totals.warn} warn, ${report.totals.fail} fail)`,
    "",
    `Fail on: ${lv("fail")}. Warn on: ${lv("warn")}.${report.pins_file ? ` Pins: \`${report.pins_file}\`.` : ""}${report.pinned_date ? ` Pinned date: ${report.pinned_date}.` : ""}${report.rules_file ? ` Rules file: \`${report.rules_file}\`.` : ""}`,
    "",
    "| Server | URL | Result | Why (rule: fact) | Last scan | Auth seen | Tools / write / destructive | Server version |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "Source: [Frontier Builder](https://frontierbuilder.ai): facts from a read-only scan (initialize + tools/list), not a score or endorsement. The rules and levels are set in this repository.",
    "",
  ].join("\n");
}

function summary(report) {
  const f = env("GITHUB_STEP_SUMMARY");
  if (f) appendFileSync(f, summaryMarkdown(report));
}

if (process.argv[1]?.endsWith("check.mjs")) {
  main().catch((e) => { console.log(`::error title=MCP server check::${e.message}`); process.exitCode = 1; });
}
