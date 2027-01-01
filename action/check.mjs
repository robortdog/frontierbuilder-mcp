#!/usr/bin/env node
// Frontier Builder MCP server check (GitHub Action, also runs locally: node action/check.mjs).
// Reads remote MCP server URLs from MCP config files in the repo, asks Frontier Builder's public HTTP API
// (GET https://mcp.frontierbuilder.ai/check?server=...) for its scan facts, prints them, and optionally fails.
//
// Privacy: only a cleaned URL is sent and printed: no user:password@, no ?query, no #fragment, and path segments
// that look like keys or tokens are replaced with "REDACTED". Headers, env blocks and stdio commands in the config
// are never read out, sent or printed. No dependencies; Node 18+.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const DEFAULT_CONFIGS = [".mcp.json", "mcp.json", ".cursor/mcp.json", ".vscode/mcp.json", ".gemini/settings.json"];
const CONDITIONS = ["not-tracked", "no-auth", "write-tools", "delete-tools", "tools-changed"];

const env = (k, d = "") => (process.env[k] ?? d).trim();
const input = (name, d = "") => env(`INPUT_${name.toUpperCase().replace(/ /g, "_")}`, d);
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

/** Which chosen conditions a /check reply trips. `pinned` is YYYY-MM-DD or "". */
export function violations(r, fail, pinned) {
  const v = [];
  if (!r.found) { if (fail.includes("not-tracked")) v.push("not tracked by Frontier Builder"); return v; }
  const s = r.server;
  if (fail.includes("no-auth") && s.auth_seen === "none") v.push("answered without credentials (auth not seen)");
  if (fail.includes("write-tools") && s.write_tools.length) v.push(`${s.write_tools.length} write/delete-type tool(s)`);
  if (fail.includes("delete-tools") && s.destructive_tools.length) v.push(`${s.destructive_tools.length} destructive/delete-type tool(s)`);
  if (fail.includes("tools-changed") && pinned) {
    const changed = s.last_tool_change ?? null;
    const rc = s.recent_changes;
    if (changed && changed > pinned) v.push(`tool list changed on ${changed} (pinned ${pinned})`);
    else if (!changed && rc && rc.to > pinned && (rc.added.length || rc.removed.length)) v.push(`tools added/removed between ${rc.from} and ${rc.to} (pinned ${pinned})`);
  }
  return v;
}

function line(r) {
  if (!r.found) return "not tracked (no scan data; not a signal either way)";
  const s = r.server;
  const tools = s.tool_count === null ? "tools not seen" : `${s.tool_count} tools, ${s.write_tools.length} write/delete-type, ${s.destructive_tools.length} destructive`;
  return [
    `last scan ${s.last_scanned} (${s.last_status})`,
    `auth seen: ${s.auth_seen}`,
    tools,
    `last tool change: ${s.last_tool_change ?? "none recorded"}`,
  ].join("; ");
}

async function check(api, server) {
  const res = await fetch(`${api}?server=${encodeURIComponent(server)}`, {
    headers: { accept: "application/json", "user-agent": "frontierbuilder-mcp-check-action/1" },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

async function main() {
  const root = env("GITHUB_WORKSPACE", process.cwd());
  const configs = list(input("config")).length ? list(input("config")) : DEFAULT_CONFIGS;
  const fail = list(input("fail-on").toLowerCase());
  const pinned = input("pinned-date");
  const api = input("api-url", "https://mcp.frontierbuilder.ai/check").replace(/\/$/, "");
  const bad = fail.filter((f) => !CONDITIONS.includes(f));
  if (bad.length) throw new Error(`unknown fail-on value(s): ${bad.join(", ")}; use ${CONDITIONS.join(", ")}`);
  if (fail.includes("tools-changed") && !/^\d{4}-\d{2}-\d{2}$/.test(pinned)) throw new Error("fail-on tools-changed needs pinned-date: YYYY-MM-DD");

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
  const read = [];
  for (const rel of configs) {
    const p = join(root, rel);
    if (!existsSync(p)) continue;
    let json;
    try { json = JSON.parse(stripJsonc(readFileSync(p, "utf8"))); } catch (e) { throw new Error(`${rel}: not valid JSON (${e.message})`); }
    read.push(rel);
    for (const s of serversFromConfig(json)) add(s.name, s.url, rel);
  }
  for (const s of list(input("servers"))) {
    if (/^https?:\/\//i.test(s)) add(s, s, "servers input");
    else if (!seen.has(s)) { seen.add(s); targets.push({ name: s, url: s.replace(/[?#].*$/, ""), from: "servers input" }); }
  }
  if (!targets.length) {
    console.log(`No remote MCP servers found (looked in: ${configs.join(", ")}${list(input("servers")).length ? ", servers input" : ""}). Nothing to check.`);
    return setOutputs({ checked: 0, failed: 0, report: null });
  }

  console.log(`Checking ${targets.length} MCP server(s) with Frontier Builder (${api})${read.length ? `, from ${read.join(", ")}` : ""}`);
  const results = [];
  let failed = 0, errors = 0;
  for (const t of targets) {
    let r;
    try { r = await check(api, t.url); } catch (e) {
      errors++;
      console.log(`\n${t.name} <${t.url}>\n  lookup failed: ${e.message}`);
      results.push({ ...t, error: e.message });
      continue;
    }
    const v = violations(r, fail, pinned);
    if (v.length) failed++;
    results.push({ ...t, found: r.found, server: r.server, data_date: r.data_date, violations: v });
    console.log(`\n${t.name} <${t.url}>${r.found && r.match_confidence < 1 ? ` (closest match: ${r.server.name}, ${Math.round(r.match_confidence * 100)}%)` : ""}`);
    console.log(`  ${line(r)}`);
    if (r.found && r.server.write_tools.length) console.log(`  write/delete-type tools: ${r.server.write_tools.slice(0, 20).join(", ")}${r.server.write_tools.length > 20 ? ", ..." : ""}`);
    if (r.found && r.server.page_url) console.log(`  page: ${r.server.page_url}`);
    for (const x of v) console.log(`::error title=MCP server check (${t.name})::${x}`);
  }
  console.log("\nSource: Frontier Builder — https://frontierbuilder.ai (scan facts, not a score or endorsement).");

  const reportPath = join(env("RUNNER_TEMP", root), "frontierbuilder-mcp-check.json");
  writeFileSync(reportPath, JSON.stringify({ api, fail_on: fail, pinned_date: pinned || null, results }, null, 2));
  summary(results, fail, pinned);
  setOutputs({ checked: targets.length, failed, report: reportPath });
  if (errors && input("fail-on-error", "false") === "true") process.exitCode = 1;
  if (failed) {
    console.log(`\n${failed} server(s) matched a fail-on condition (${fail.join(", ")}).`);
    process.exitCode = 1;
  }
}

function setOutputs(o) {
  const f = env("GITHUB_OUTPUT");
  if (!f) return;
  appendFileSync(f, `checked=${o.checked}\nfailed=${o.failed}\n${o.report ? `report=${o.report}\n` : ""}`);
}

function summary(results, fail, pinned) {
  const f = env("GITHUB_STEP_SUMMARY");
  if (!f) return;
  const esc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ");
  const rows = results.map((r) => {
    if (r.error) return `| ${esc(r.name)} | \`${esc(r.url)}\` | lookup failed | | | | |`;
    if (!r.found) return `| ${esc(r.name)} | \`${esc(r.url)}\` | not tracked | | | | ${esc(r.violations.join("; "))} |`;
    const s = r.server;
    const name = s.page_url ? `[${esc(r.name)}](${s.page_url})` : esc(r.name);
    return `| ${name} | \`${esc(r.url)}\` | ${s.last_scanned} (${s.last_status}) | ${s.auth_seen} | ${s.tool_count ?? "not seen"} / ${s.write_tools.length} / ${s.destructive_tools.length} | ${s.last_tool_change ?? "none recorded"} | ${esc(r.violations.join("; "))} |`;
  });
  appendFileSync(f, [
    "### MCP server check (Frontier Builder)",
    "",
    `Fail on: ${fail.length ? fail.join(", ") : "nothing (report only)"}${pinned ? `; pinned date ${pinned}` : ""}`,
    "",
    "| Server | URL | Last scan | Auth seen | Tools / write / destructive | Last tool change | Matched |",
    "|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "Source: [Frontier Builder](https://frontierbuilder.ai): facts from a read-only scan (initialize + tools/list), not a score or endorsement.",
    "",
  ].join("\n"));
}

if (process.argv[1]?.endsWith("check.mjs")) {
  main().catch((e) => { console.log(`::error title=MCP server check::${e.message}`); process.exitCode = 1; });
}
