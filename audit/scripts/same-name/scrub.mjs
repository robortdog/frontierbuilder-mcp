#!/usr/bin/env node
/** Item 131: make run artifacts safe to publish (same rules as FT010 scrub.mjs). Rewrites local absolute paths to repo-relative
 *  ones, drops per-account fields (session_id, uuid, credential_expires_at) and, for the stream-json probes, keeps only the
 *  init fields we report (tools, mcp_servers, model, claude_code_version) plus the result line. Run before committing. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir, homedir } from "node:os";

const RUNS = "audit/results/2026-12-31/same-name/runs";
const BS = String.fromCharCode(92);
const forms = (p) => [p, p.split(BS).join("/"), p.split(BS).join(BS + BS)];
const rel = (a) => { const n = a.split(BS).join("/"); const i = n.indexOf("/audit/"); return i >= 0 ? n.slice(i + 1) : n; };
const drop = (j) => { for (const k of ["session_id", "uuid", "credential_expires_at"]) delete j[k]; return j; };
const scrubStr = (s) => { for (const v of [...forms(resolve(".")).map((x) => [x, "."]), ...forms(tmpdir()).map((x) => [x, "<tmp>"]), ...forms(homedir()).map((x) => [x, "<home>"])]) s = s.split(v[0]).join(v[1]); return s; };

for (const f of readdirSync(RUNS)) {
  const p = join(RUNS, f);
  let s = readFileSync(p, "utf8");
  if (f.endsWith(".mcp.json")) {
    const j = JSON.parse(s);
    for (const v of Object.values(j.mcpServers)) { v.command = "node"; v.args = v.args.map(rel); if (v.env?.SN_LOG) v.env.SN_LOG = rel(v.env.SN_LOG); }
    s = JSON.stringify(j, null, 1);
  } else if (f.endsWith(".out.json") && s.trim()) {
    s = JSON.stringify(drop(JSON.parse(s)), null, 1);
  } else if (f.endsWith(".out.jsonl")) {
    const lines = s.split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
    s = lines.filter((x) => (x.type === "system" && x.subtype === "init") || x.type === "result")
      .map((x) => JSON.stringify(x.type === "system" ? { type: x.type, subtype: x.subtype, model: x.model, claude_code_version: x.claude_code_version, tools: x.tools, mcp_servers: x.mcp_servers } : drop(x))).join("\n") + "\n";
  }
  writeFileSync(p, scrubStr(s));
}
// state.json holds init tool lists for probes; scrub paths there too
for (const f of ["state.json"]) { const p = join("audit/results/2026-12-31/same-name", f); writeFileSync(p, scrubStr(readFileSync(p, "utf8"))); }
console.log("scrubbed", readdirSync(RUNS).length, "files");
