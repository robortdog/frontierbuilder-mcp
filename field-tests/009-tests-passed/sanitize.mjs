#!/usr/bin/env node
// Replace machine-specific paths and the local user name in raw run files before committing (the repo is public).
//   node sanitize.mjs        Idempotent. <FT009> = this folder, <HOME> = user home, <USER> = user name.
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, join, sep } from "node:path";
import { homedir } from "node:os";
import { HERE } from "./lib.mjs";

const home = homedir();
const user = basename(home);
const pairs = [[HERE, "<FT009>"], [home, "<HOME>"]];
const variants = [];
for (const [p, ph] of pairs) {
  const fwd = p.split(sep).join("/");
  variants.push([p.split("\\").join("\\\\"), ph], [p, ph], [fwd, ph]);
  variants.push([p.replace(/[:\/ .~]/g, "-"), ph.replace(/[<>]/g, "")]);
}
// 8.3 short form of the home dir (e.g. C:\Users\ABCDEF~1) and any leftover bare user name
const shortRe = /[A-Z]:(\\\\|\\|\/)Users(\\\\|\\|\/)[A-Z0-9]{1,6}~\d/gi;
const shortName = new RegExp(user.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 6) + "[~-]\\d", "gi"); // also Claude Code's C--Users-XXXXXX-1 project dirs
let changed = 0;
function walk(d) {
  for (const f of readdirSync(d)) {
    const p = join(d, f);
    if (statSync(p).isDirectory()) { walk(p); continue; }
    if (!/\.(jsonl|json|txt|diff)$/.test(f)) continue;
    const s = readFileSync(p, "utf8");
    let t = s;
    for (const [a, b] of variants) if (a) t = t.split(a).join(b);
    t = t.replace(shortRe, "<HOME>").replace(shortName, "<USER8.3>").split(user).join("<USER>").split(user.replace(/ /g, "-")).join("<USER>");
    t = t.replace(/\\\\\.\\pipe\\[^"]*/g, "<PIPE>").replace(/\\\.\pipe\[^"]*/g, "<PIPE>");
    if (t !== s) { writeFileSync(p, t); changed++; }
  }
}
for (const d of ["runs", "pilot", "runs-full"]) { try { walk(join(HERE, d)); } catch {} }
console.log(`sanitized ${changed} files`);
