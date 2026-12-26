#!/usr/bin/env node
// Replace machine-specific paths in raw run files with placeholders before committing (the repo is public).
//   node field-tests/007-tool-selection/sanitize.mjs
// <FT007> = this folder, <TMP> = OS temp dir, <HOME> = user home. Idempotent.
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, tmpdir } from "node:os";
import { execFileSync } from "node:child_process";

const HERE = dirname(fileURLToPath(import.meta.url));
let shortTmp = null;
try { shortTmp = execFileSync("cmd", ["/c", "echo %TEMP%"], { encoding: "utf8" }).trim(); } catch {}
const pairs = [[HERE, "<FT007>"], [tmpdir(), "<TMP>"], ...(shortTmp ? [[shortTmp, "<TMP>"]] : []), [homedir(), "<HOME>"]];
// node.exe location is not personal but differs per machine
pairs.push([process.execPath, "node"]);
const variants = [];
for (const [p, ph] of pairs) {
  const fwd = p.split(sep).join("/");
  variants.push([p.split("\\").join("\\\\"), ph], [p, ph], [fwd, ph]); // JSON-escaped, raw, forward-slash
  // Claude Code derives project dirs like C--Users-Name-... from paths
  variants.push([p.replace(/[:\\/ .~]/g, "-"), ph.replace(/[<>]/g, "")]);
}
let changed = 0;
function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(jsonl|json|txt)$/.test(f)) continue;
    const s = readFileSync(p, "utf8");
    let t = s;
    for (const [a, b] of variants) if (a) t = t.split(a).join(b);
    t = t.replace(/\\\\\\\\\.\\\\pipe\\\\[^"]*/g, "<PIPE>").replace(/\\\\\.\\pipe\\[^"]*/g, "<PIPE>");
    if (t !== s) { writeFileSync(p, t); changed++; }
  }
}
for (const d of ["runs", "pilot", "runs-full"]) { try { walk(join(HERE, d)); } catch {} }
console.log(`sanitized ${changed} files`);
