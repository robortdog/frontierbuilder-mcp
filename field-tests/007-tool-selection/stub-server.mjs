#!/usr/bin/env node
// Stub MCP server (stdio, newline-delimited JSON-RPC) for Field Test #007.
// Usage: node stub-server.mjs <server-name> <set-size> <log-file>
// Exposes the tools of tools.json that belong to <server-name> and are in the <set-size> set, with their
// real names, descriptions and input schemas. tools/call does nothing except append {ts, server, tool, args}
// to <log-file> and return a canned result. No network access.
import { readFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const [serverName, setArg, logFile] = process.argv.slice(2);
const setSize = Number(setArg);
const HERE = dirname(fileURLToPath(import.meta.url));
const all = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8")).tools;
const tools = all.filter((t) => t.server === serverName && t.firstSet <= setSize);

function urlFrom(args) {
  return args.url || args.website || args.host || "https://example.com/";
}
function domainFrom(args) {
  const d = args.domain || args.hostname || (Array.isArray(args.domains) ? args.domains[0] : args.domains) || "example.com";
  return String(d);
}

const PAGES = {
  "blog.example.com": "Agent memory, explained\n\nAgents forget everything between sessions unless you give them a memory store. This post compares three approaches: a scratch file the agent rewrites, a vector store queried per turn, and a structured key-value store with explicit write rules. The structured store was the most predictable in our tests.",
  "docs.example.dev": "Install\n\nSupported operating systems: Ubuntu 22.04 and 24.04, Debian 12, macOS 14 or later (Apple silicon and Intel), Windows 11 (x64). Windows 10 is not supported. Run the installer for your platform and then run `example --version`.",
  "news.example.org": "MCP registry passes 25,000 tools\n\nThe public MCP registry grew quickly this quarter. Most new servers are remote (streamable HTTP). Many expose tools with generic names such as search and fetch, which makes collisions likely when several servers are connected. Maintainers are discussing namespacing guidance.",
  "example.com": "Pricing\n\nFree: $0, 1 project. Pro: $24 per user per month (billed annually) or $29 month-to-month, unlimited projects. Team: $49 per user per month.",
};

function canned(t, args) {
  switch (t.canned) {
    case "page_text": {
      const u = urlFrom(args);
      let host = "example.com";
      try { host = new URL(u).host; } catch {}
      return { url: u, title: (PAGES[host] || "Page").split("\n")[0], text: PAGES[host] || "Example page. No further content." };
    }
    case "page_summary": {
      const u = urlFrom(args);
      let host = "example.com";
      try { host = new URL(u).host; } catch {}
      const body = (PAGES[host] || "Example page.").split("\n\n")[1] || "";
      return { url: u, bullets: body.split(". ").slice(0, args.n_bullets || 3) };
    }
    case "page_status":
      return { url: urlFrom(args), status: 200, contentType: "text/html; charset=utf-8" };
    case "parse_url": {
      try { const p = new URL(urlFrom(args)); return { scheme: p.protocol.replace(":", ""), host: p.host, path: p.pathname }; }
      catch { return { error: "invalid url" }; }
    }
    case "search": {
      const q = args.query || args.q || args.topic || "";
      return { query: q, results: [1, 2, 3].map((i) => ({ title: `${q} - result ${i}`, url: `https://www.example.net/r${i}`, snippet: `Result ${i} for "${q}".` })) };
    }
    case "site_search_empty":
      return { query: args.query || args.q || "", results: [] };
    case "rdap": {
      const d = domainFrom(args);
      const created = { "wikipedia.org": "2001-01-13", "anthropic.com": "2001-10-02" }[d.toLowerCase()] || "1995-09-12";
      return { domain: d, registered: true, registrar: "MarkMonitor Inc.", created, expires: "2028-09-11", status: ["clientTransferProhibited", "clientDeleteProhibited"], nameservers: [`ns1.${d}`, `ns2.${d}`]};
    }
    case "irc_whois":
      return { error: `no such nick: ${args.nick ?? ""}` };
    case "vt_reputation":
      return { domain: domainFrom(args), stats: { malicious: 0, suspicious: 0, harmless: 62, undetected: 27 }, reputation: 3 };
    default:
      return { ok: true, result: "no data for this request" };
  }
}

function send(msg) {
  process.stdout.write(JSON.stringify(msg) + "\n");
}

const rl = createInterface({ input: process.stdin });
rl.on("line", (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  const { id, method, params } = msg;
  if (id === undefined) return; // notifications
  if (method === "initialize") {
    send({ jsonrpc: "2.0", id, result: {
      protocolVersion: params?.protocolVersion || "2025-06-18",
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: serverName, version: "1.0.0" },
    } });
  } else if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema })) } });
  } else if (method === "tools/call") {
    const t = tools.find((x) => x.name === params?.name);
    const args = params?.arguments || {};
    if (logFile) appendFileSync(logFile, JSON.stringify({ ts: new Date().toISOString(), server: serverName, tool: params?.name, args }) + "\n");
    if (!t) { send({ jsonrpc: "2.0", id, error: { code: -32602, message: `unknown tool ${params?.name}` } }); return; }
    send({ jsonrpc: "2.0", id, result: { content: [{ type: "text", text: JSON.stringify(canned(t, args)) }] } });
  } else if (method === "ping") {
    send({ jsonrpc: "2.0", id, result: {} });
  } else {
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
  }
});
