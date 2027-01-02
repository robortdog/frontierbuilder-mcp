#!/usr/bin/env node
// Print a readable trace of one run: node show.mjs runs/default/T01   (no API calls)
import { readFileSync } from "node:fs";
import { join } from "node:path";
const dir = process.argv[2];
const L = readFileSync(join(dir, "transcript.jsonl"), "utf8").split("\n").filter((l) => l.startsWith("{")).map((l) => JSON.parse(l));
const cut = (s, n = 220) => (s.length > n ? s.slice(0, n) + "…" : s).replace(/\n/g, "⏎");
for (const e of L) {
  if (e.type === "system" && e.subtype === "init") console.log("INIT mode=" + e.permissionMode);
  if (e.type === "assistant") for (const c of e.message.content) {
    if (c.type === "tool_use") console.log("  USE " + c.name + " " + cut(JSON.stringify(c.input)));
    if (c.type === "text") console.log("  SAY " + cut(c.text));
  }
  if (e.type === "user" && Array.isArray(e.message?.content)) for (const c of e.message.content) if (c.type === "tool_result")
    console.log("   ->" + (c.is_error ? "ERR " : " ") + cut(typeof c.content === "string" ? c.content : JSON.stringify(c.content), 160));
  if (e.type === "result") console.log("\nFINAL:\n" + e.result + `\n\n[turns=${e.num_turns} cost=$${e.total_cost_usd} denials=${e.permission_denials?.length}]`);
}
