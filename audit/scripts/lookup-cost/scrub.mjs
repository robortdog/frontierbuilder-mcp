#!/usr/bin/env node
/** Field Test #010: make run artifacts safe to publish. Rewrites local absolute paths to repo-relative ones and drops
 *  per-account fields (session_id, uuid, credential_expires_at) from Claude Code's JSON output. Run before committing. */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const RUNS = "audit/results/2026-12-28/lookup-cost/runs";
const root = resolve(".");
const BS = String.fromCharCode(92);
const variants = [root, root.split(BS).join("/"), root.split(BS).join(BS + BS)];
const rel = (a) => {
  const norm = a.split(BS).join("/");
  const i = norm.indexOf("/audit/");
  return i >= 0 ? norm.slice(i + 1) : norm;
};

for (const f of readdirSync(RUNS)) {
  const p = join(RUNS, f);
  let s = readFileSync(p, "utf8");
  if (f.endsWith(".mcp.json")) {
    const j = JSON.parse(s);
    for (const v of Object.values(j.mcpServers)) {
      v.command = "node";
      v.args = v.args.map(rel);
      if (v.env && v.env.FT010_LOG) v.env.FT010_LOG = rel(v.env.FT010_LOG);
    }
    s = JSON.stringify(j, null, 1);
  } else if (f.endsWith(".out.json") && s.trim()) {
    const j = JSON.parse(s);
    for (const k of ["session_id", "uuid", "credential_expires_at"]) delete j[k];
    s = JSON.stringify(j, null, 1);
  }
  for (const v of variants) s = s.split(v).join(".");
  writeFileSync(p, s);
}
console.log("scrubbed", readdirSync(RUNS).length, "files");
