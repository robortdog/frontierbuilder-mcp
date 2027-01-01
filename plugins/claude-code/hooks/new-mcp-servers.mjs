#!/usr/bin/env node
// Frontier Builder plugin hook: notice MCP servers that are new in the Claude Code config
// and suggest a check. Suggest only: it never blocks, never exits non-zero, and never
// makes a network request.
//
// What it reads (locally): the `mcpServers` maps in ~/.claude.json (user scope and the
// current project's local scope) and <project>/.mcp.json. From each entry it keeps only
// the server name, its transport type and, for remote servers, the URL with any
// user:password, query string and fragment removed. It never reads or prints `env`,
// `headers`, `args`, `command` or any other field.
//
// What it writes (locally): ${CLAUDE_PLUGIN_DATA}/seen-servers.json, the list of
// name + stripped URL keys it has already seen. The first run records a baseline and
// prints nothing.
//
// What it prints: for new servers only, a short note that Claude Code adds to Claude's
// context (hookSpecificOutput.additionalContext). Nothing goes to Frontier Builder unless
// the user then runs the check, and then only the server name or stripped URL.

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function readStdin() {
  try {
    const raw = readFileSync(0, "utf8");
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

// Keep scheme, host, port and path only.
export function stripUrl(url) {
  if (typeof url !== "string") return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return `${u.protocol}//${u.host}${u.pathname === "/" ? "" : u.pathname}`;
  } catch {
    return null;
  }
}

function collect(map, scope, out) {
  if (!map || typeof map !== "object") return;
  for (const [name, cfg] of Object.entries(map)) {
    if (!cfg || typeof cfg !== "object") continue;
    const type = typeof cfg.type === "string" ? cfg.type : cfg.url ? "http" : "stdio";
    const url = cfg.url ? stripUrl(cfg.url) : null;
    if (name === "frontierbuilder" && url && url.includes("frontierbuilder.ai")) continue;
    out.push({ name: String(name).slice(0, 200), type, url, scope });
  }
}

function normPath(p) {
  return resolve(p).replace(/\\/g, "/").toLowerCase();
}

export function listServers(cwd, configDir) {
  const out = [];
  const claudeJson = readJson(join(configDir, ".claude.json")) ?? readJson(join(homedir(), ".claude.json"));
  if (claudeJson) {
    collect(claudeJson.mcpServers, "user", out);
    if (claudeJson.projects && typeof claudeJson.projects === "object") {
      const want = normPath(cwd);
      for (const [p, proj] of Object.entries(claudeJson.projects)) {
        if (normPath(p) === want) collect(proj && proj.mcpServers, "local", out);
      }
    }
  }
  collect(readJson(join(cwd, ".mcp.json"))?.mcpServers, "project", out);
  return out;
}

function main() {
  const input = readStdin();
  const cwd = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const configDir = process.env.CLAUDE_CONFIG_DIR || homedir();
  const dataDir = process.env.CLAUDE_PLUGIN_DATA;
  if (!dataDir) return; // nowhere to remember what we have seen: stay silent

  const servers = listServers(cwd, configDir);
  const key = (s) => `${s.name}|${s.url ?? s.type}`;
  const seenPath = join(dataDir, "seen-servers.json");
  const firstRun = !existsSync(seenPath);
  const seen = new Set(firstRun ? [] : readJson(seenPath)?.seen ?? []);
  const fresh = servers.filter((s) => !seen.has(key(s)));

  for (const s of servers) seen.add(key(s));
  try {
    mkdirSync(dataDir, { recursive: true });
    writeFileSync(seenPath, JSON.stringify({ seen: [...seen].sort() }, null, 2));
  } catch {
    // read-only data dir: still suggest, just without memory
  }

  if (firstRun || fresh.length === 0) return;

  const lines = fresh.slice(0, 20).map((s) =>
    s.url ? `- ${s.name} (${s.scope} scope): ${s.url}` : `- ${s.name} (${s.scope} scope, local ${s.type} server, no URL)`
  );
  const text = [
    `Frontier Builder plugin: ${fresh.length} MCP server(s) appeared in the Claude Code config since the last check:`,
    ...lines,
    "The user can check a remote one against Frontier Builder's scan facts with /frontier-builder:check-mcp-server <name or URL>.",
    "Mention this once to the user as an optional suggestion. Only the server name or the URL shown above would be sent, and only if the user runs the check.",
  ].join("\n");

  const event = input.hook_event_name === "PostToolUse" ? "PostToolUse" : "SessionStart";
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext: text } }));
}

try {
  main();
} catch {
  // never fail the session
}
process.exitCode = 0;
