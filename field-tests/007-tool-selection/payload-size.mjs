// Size of the tool definitions per set, same formula as audit/src/checks.ts (o200k_base is an OpenAI
// tokenizer, used only for comparison with Field Tests #003/#004; Claude's own tokenizer differs).
import { readFileSync } from "node:fs";
import { encode } from "gpt-tokenizer/encoding/o200k_base";
const tools = JSON.parse(readFileSync(new URL("./tools.json", import.meta.url), "utf8")).tools;
for (const n of [3, 10, 30, 100]) {
  const p = JSON.stringify(tools.filter((t) => t.firstSet <= n).map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })));
  console.log(`set ${n}: ${p.length} chars, ${encode(p).length} o200k tokens`);
}
