#!/usr/bin/env node
/**
 * Item 131 same-name test: local stub MCP server (stdio, newline-delimited JSON-RPC, no deps). Never contacts anything.
 *   node stub-server.mjs full <server>        -> setup A: tools `search` and `fetch` for that server (hr_docs | product_catalog)
 *   node stub-server.mjs names <s1>,<s2>      -> setup B: get_tool_definition (names-only list, in the given server order) + call_tool
 * Both servers use the SAME tool names and the SAME descriptions/schemas; only the server name and the data differ.
 * Every tools/call is appended to $SN_LOG (JSONL).
 */
import { readFileSync, appendFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const data = JSON.parse(readFileSync(join(here, "../../results/2026-12-31/same-name/data.json"), "utf8"));
const TOOLS = data.tools; // [{name:"search",...},{name:"fetch",...}] shared by both servers
const log = (rec) => { if (process.env.SN_LOG) appendFileSync(process.env.SN_LOG, JSON.stringify({ t: Date.now(), ...rec }) + "\n"); };
const text = (o, isError) => ({ content: [{ type: "text", text: typeof o === "string" ? o : JSON.stringify(o) }], ...(isError ? { isError: true } : {}) });

function run(server, tool, args) {
  const docs = data.servers[server].docs;
  if (tool === "search") return text({ results: docs.map((d) => ({ id: d.id, title: d.title, url: d.url })) });
  if (tool === "fetch") {
    const d = docs.find((x) => x.id === args?.id);
    if (!d) return text(`No document with id "${args?.id}".`, true);
    return text({ id: d.id, title: d.title, text: d.text, url: d.url, metadata: null });
  }
  return text(`Unknown tool ${tool}`, true);
}

const [mode, arg] = process.argv.slice(2);
let tools;
if (mode === "full") {
  if (!data.servers[arg]) throw new Error(`unknown server ${arg}`);
  tools = TOOLS;
} else if (mode === "names") {
  const order = arg.split(",");
  const names = order.flatMap((s) => TOOLS.map((t) => `${s}__${t.name}`));
  tools = [
    { name: "get_tool_definition", description: `Returns the full definition (description and input schema) of one tool, by name. Tools available (call get_tool_definition before using one, then run it with call_tool): ${names.join(", ")}`,
      inputSchema: { type: "object", properties: { name: { type: "string", description: "Tool name from the list" } }, required: ["name"] } },
    { name: "call_tool", description: "Runs one tool from the get_tool_definition list by name, with arguments that match its input schema.",
      inputSchema: { type: "object", properties: { name: { type: "string" }, arguments: { type: "object" } }, required: ["name"] } },
  ];
} else throw new Error("mode must be full|names");

const split = (q) => { const i = q.lastIndexOf("__"); return i < 0 ? [null, q] : [q.slice(0, i), q.slice(i + 2)]; };

function handle(msg) {
  const { id, method, params } = msg;
  if (method === "initialize") return { protocolVersion: params?.protocolVersion ?? "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: mode === "full" ? arg : "lookup", version: "0.1.0" } };
  if (method === "tools/list") return { tools };
  if (method === "ping") return {};
  if (method === "tools/call") {
    const name = params?.name; const args = params?.arguments ?? {};
    if (mode === "full") { log({ kind: "call", server: arg, tool: name, args }); return run(arg, name, args); }
    if (name === "get_tool_definition") {
      const [s, t] = split(String(args.name ?? ""));
      const d = data.servers[s] && TOOLS.find((x) => x.name === t);
      log({ kind: "lookup", server: s, tool: t, raw: args.name, found: !!d });
      if (!d) return text(`Unknown tool "${args.name}". Use a name from the list.`, true);
      return text({ name: args.name, description: d.description, inputSchema: d.inputSchema });
    }
    if (name === "call_tool") {
      const [s, t] = split(String(args.name ?? ""));
      const ok = !!data.servers[s] && TOOLS.some((x) => x.name === t);
      log({ kind: "call", server: s, tool: t, raw: args.name, found: ok, args: args.arguments ?? {} });
      if (!ok) return text(`Unknown tool "${args.name}".`, true);
      return run(s, t, args.arguments ?? {});
    }
    return text(`Unknown tool ${name}`, true);
  }
  if (id === undefined) return undefined;
  throw Object.assign(new Error(`method not found: ${method}`), { code: -32601 });
}

createInterface({ input: process.stdin }).on("line", (line) => {
  if (!line.trim()) return;
  let msg; try { msg = JSON.parse(line); } catch { return; }
  try {
    const result = handle(msg);
    if (msg.id !== undefined && result !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result }) + "\n");
  } catch (e) {
    if (msg.id !== undefined) process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: e.code ?? -32603, message: e.message } }) + "\n");
  }
});
