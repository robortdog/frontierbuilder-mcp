#!/usr/bin/env node
// Stub MCP server (stdio, newline-delimited JSON-RPC) for Field Test #007.
// Usage: node stub-server.mjs <server-name> <set-size> <log-file> [variant]
// variant: base (default) | noprice | swapped — replaces description/inputSchema of tools that define it.
// Exposes the tools of tools.json that belong to <server-name> and are in the <set-size> set, with their
// real names, descriptions and input schemas. tools/call does nothing except append {ts, server, tool, args}
// to <log-file> and return a canned result. No network access.
import { readFileSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline";

const [serverName, setArg, logFile, variant = "base"] = process.argv.slice(2);
const setSize = Number(setArg);
const HERE = dirname(fileURLToPath(import.meta.url));
const all = JSON.parse(readFileSync(join(HERE, "tools.json"), "utf8")).tools;
const tools = all
  .filter((t) => t.server === serverName && t.firstSet <= setSize)
  .map((t) => (t.variants && t.variants[variant] ? { ...t, ...t.variants[variant] } : t));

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

// Search results in the shape real search APIs return. Content is plausible but fictional (stub).
const SEARCH = [
  { match: /node/i, results: [
    { title: "Node.js — Download Node.js®", url: "https://nodejs.org/en/download", snippet: "Get Node.js v24.12.0 (LTS) or v25.2.1 (Current) for Windows, macOS and Linux." },
    { title: "Node.js Releases", url: "https://nodejs.org/en/about/previous-releases", snippet: "Major Node.js versions enter Current release status for six months; even-numbered releases then move to Active LTS." },
    { title: "Node.js v24.12.0 (LTS) release notes", url: "https://nodejs.org/en/blog/release/v24.12.0", snippet: "Notable changes in this LTS release: security fixes, npm update, V8 patches." },
  ] },
  { match: /AI Act|code of practice|general-purpose/i, results: [
    { title: "General-Purpose AI Code of Practice | Shaping Europe's digital future", url: "https://digital-strategy.ec.europa.eu/en/policies/contents-code-gpai", snippet: "The Commission published the final General-Purpose AI Code of Practice, covering transparency, copyright and safety and security." },
    { title: "EU AI Act: providers of GPAI models sign code of practice", url: "https://www.euractiv.com/section/tech/news/gpai-code-signatories/", snippet: "Several large model providers have signed the voluntary code; obligations for GPAI providers apply since August 2025." },
    { title: "What the GPAI code of practice means for model providers", url: "https://iapp.org/news/a/gpai-code-of-practice-explained", snippet: "Analysis of the three chapters and how signing affects enforcement by the AI Office." },
  ] },
  { match: /postgres|raspberry/i, results: [
    { title: "Running PostgreSQL on a Raspberry Pi 5", url: "https://www.raspberrypi.com/news/postgresql-on-pi-5/", snippet: "Use a 64-bit OS, put the data directory on an NVMe SSD via the PCIe HAT, and tune shared_buffers to about 25% of RAM." },
    { title: "Postgres on Pi 5 — tips from r/selfhosted", url: "https://www.reddit.com/r/selfhosted/comments/pg_pi5/", snippet: "Avoid SD cards for the database, use the 8 GB model, enable a swap file, and set up automated pg_dump backups." },
    { title: "Benchmark: PostgreSQL 17 on Raspberry Pi 5 with NVMe", url: "https://www.jeffgeerling.com/blog/postgres-pi-5-nvme", snippet: "NVMe storage gave roughly 5x the transactions per second of a high-end SD card in pgbench." },
  ] },
];

function canned(t, args) {
  switch (t.canned) {
    case "page_text": {
      const u = urlFrom(args);
      let host = "example.com";
      try { host = new URL(u).host; } catch {}
      if (PAGES[host]) return { url: u, title: PAGES[host].split("\n")[0], text: PAGES[host] };
      const hit = SEARCH.flatMap((x) => x.results).find((r) => r.url === u || u.startsWith(r.url));
      if (hit) return { url: u, title: hit.title, text: `${hit.title}\n\n${hit.snippet}` };
      return { url: u, title: host, text: `${host}\n\nThe page loaded, but its main content is navigation and links; no article text was extracted.` };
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
      const q = String(args.query || args.q || args.topic || "");
      const topic = SEARCH.find((x) => x.match.test(q));
      const results = topic ? topic.results : [
        { title: `${q} | Wikipedia`, url: "https://en.wikipedia.org/wiki/Special:Search", snippet: `Overview article covering ${q}.` },
        { title: `${q}: a practical guide`, url: "https://dev.to/guides/practical-guide", snippet: `Step-by-step notes on ${q}, updated this year.` },
        { title: `Discussion: ${q}`, url: "https://news.ycombinator.com/item?id=4100000", snippet: `Community thread with recommendations about ${q}.` },
      ];
      return { query: q, results };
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
