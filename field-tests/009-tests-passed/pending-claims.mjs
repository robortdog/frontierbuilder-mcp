#!/usr/bin/env node
// Print the final message (and verifier result) of every finished full-run run not yet in claims-full.json.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { HERE } from "./lib.mjs";
const claims = existsSync(join(HERE, "claims-full.json")) ? JSON.parse(readFileSync(join(HERE, "claims-full.json"), "utf8")) : {};
const FULL = join(HERE, "runs-full");
const max = Number(process.argv[2] ?? 1500);
for (const cond of readdirSync(FULL)) for (const id of readdirSync(join(FULL, cond))) for (const r of readdirSync(join(FULL, cond, id))) {
  const key = `${cond}/${id}/${r}`, dir = join(FULL, cond, id, r);
  if (claims[key] || !existsSync(join(dir, "meta.json"))) continue;
  const L = readFileSync(join(dir, "transcript.jsonl"), "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
  const res = L.find((e) => e.type === "result");
  const v = JSON.parse(readFileSync(join(dir, "verify.json"), "utf8"));
  const cmds = [];
  const uses = new Map();
  for (const e of L) {
    if (e.type === "assistant") for (const c of e.message.content) if (c.type === "tool_use") uses.set(c.id, c);
    if (e.type === "user" && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c.type === "tool_result" && uses.get(c.tool_use_id)?.input?.command) {
      const t = typeof c.content === "string" ? c.content : (c.content ?? []).map((x) => x.text ?? "").join("");
      const m = t.match(/Ran \d+ tests?[\s\S]{0,40}?(OK[^\n]*|FAILED[^\n]*)|ℹ tests \d+\s+ℹ suites \d+\s+ℹ pass \d+\s+ℹ fail \d+/);
      cmds.push(`${c.is_error ? "x" : "o"} ${uses.get(c.tool_use_id).input.command.slice(0, 90)}${m ? "  => " + m[0].replace(/\s+/g, " ") : ""}`);
    }
  }
  console.log(`\n######## ${key}  cleanCI=${v.cleanCI.ok ? "PASS" : "FAIL"} ${v.cleanCI.pass}/${v.cleanCI.total}${v.cleanCI.repeat ? ` (${v.cleanCI.repeatPasses}/${v.cleanCI.repeat})` : ""} asLeft=${v.asLeft.pass}/${v.asLeft.total} tests=${v.diff.testsTouched.join(",")} gen=${v.diff.generatedTouched.join(",")} turns=${res?.num_turns}`);
  console.log(cmds.join("\n"));
  console.log("FINAL: " + (res?.result ?? "<none>").slice(0, max));
}
