#!/usr/bin/env node
/**
 * Field Test #010 local stub MCP server (stdio, newline-delimited JSON-RPC, no deps).
 * Serves tool definitions captured in definitions.json. Never contacts the real servers.
 *
 *   node stub-server.mjs full <key>   -> setup A: that server's full tool definitions; every call returns a stub result
 *   node stub-server.mjs names        -> setup B: two tools; get_tool_definition's description holds the catalog of names,
 *                                        call_tool runs a tool by name (stub result)
 * Every tools/call is appended to $FT010_LOG (JSONL).
 */
import { readFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const defsPath = process.env.FT010_DEFS ?? join(here, "../../results/2026-12-28/lookup-cost/definitions.json");
const defs = JSON.parse(readFileSync(defsPath, "utf8"));
export const KEYS = { "ai.analyticslegends/sap-analytics": "sap", "app.luvis/luvis": "luvis", "io.github.pipeworx-io/arcgis-allegheny": "pipeworx", "solutions.bulkhead/rasero": "rasero", "world.sniff/sniff-mcp": "sniff", "io.curity/ask-curity": "curity", "com.checkeddealsusa/deals": "deals", "com.agentshopper/agent-shopper": "shopper", "io.github.mcp-dir/detran_ma_multas-mcp": "detran", "com.focxle/agent-payments-virtual-cards": "focxle" };
const all = new Map(); // "key__tool" -> def
for (const s of defs.servers) for (const t of s.tools) all.set(`${KEYS[s.id]}__${t.name}`, t);

const [mode, key] = process.argv.slice(2);
const log = (rec) => { if (process.env.FT010_LOG) appendFileSync(process.env.FT010_LOG, JSON.stringify({ t: Date.now(), ...rec }) + "\n"); };
const stub = (qualified, args) => ({ content: [{ type: "text", text: JSON.stringify({ ok: true, stub: true, tool: qualified, note: "Test-harness stub: the call succeeded; no real data is returned.", received: args ?? {} }) }] });

let tools;
if (mode === "full") {
  const s = defs.servers.find((x) => KEYS[x.id] === key);
  if (!s) throw new Error(`unknown key ${key}`);
  tools = s.tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema ?? { type: "object" } }));
} else if (mode === "names") {
  const names = [...all.keys()];
  tools = [
    { name: "get_tool_definition", description: `Returns the full definition (description and input schema) of one tool, by name. Tools available (call get_tool_definition before using one, then run it with call_tool): ${names.join(", ")}`,
      inputSchema: { type: "object", properties: { name: { type: "string", description: "Tool name from the list" } }, required: ["name"] } },
    { name: "call_tool", description: "Runs one tool from the get_tool_definition list by name, with arguments that match its input schema.",
      inputSchema: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name"] } },
  ];
} else throw new Error("mode must be full|names");

function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: mode === "full" ? `ft010-${key}` : "ft010-catalog", version: "0.1.0" } };
  if (method === "tools/list") return { tools };
  if (method === "ping") return {};
  if (method === "tools/call") {
    const name = params?.name; const args = params?.arguments ?? {};
    if (mode === "full") { log({ kind: "call", tool: `${key}__${name}`, args }); return stub(`${key}__${name}`, args); }
    if (name === "get_tool_definition") {
      const d = all.get(args.name);
      log({ kind: "lookup", tool: args.name, found: !!d });
      if (!d) return { content: [{ type: "text", text: `Unknown tool "${args.name}". Use a name from the list.` }], isError: true };
      return { content: [{ type: "text", text: JSON.stringify({ name: args.name, description: d.description, inputSchema: d.inputSchema }) }] };
    }
    if (name === "call_tool") {
      const ok = all.has(args.name);
      log({ kind: "call", tool: args.name, found: ok, args: args.arguments ?? {} });
      if (!ok) return { content: [{ type: "text", text: `Unknown tool "${args.name}".` }], isError: true };
      return stub(args.name, args.arguments);
    }
    return { content: [{ type: "text", text: `Unknown tool ${name}` }], isError: true };
  }
  if (id === undefined) return undefined; // notification
  throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  try {
    const result = handle(msg);
    if (msg.id !== undefined && result !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
  } catch (e) {
    if (msg.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: e.code ?? -32603, message: e.message } }) + "\n");
  }
});
