/**
 * Privacy-safe call counter for Workers Analytics Engine.
 *
 * One data point per tool call (and one per legacy `initialize`), holding only:
 *   blob1 tool name ("initialize" for a handshake), blob2 outcome,
 *   blob3 traffic: "test" when the request carries our test marker, else "real",
 *   blob4 a coarse client name from MCP clientInfo (name only, see clientName),
 *   blob5 the client's major.minor version from MCP clientInfo (see clientVersion),
 *   blob6 the HTTP User-Agent family: a fixed label such as "claude-user", "curl",
 *         "browser" or "other" (see uaFamily), never the User-Agent string itself.
 * No query text, tool names looked up, IP, full user agent string, patch version
 * or session id: those never reach this module.
 */

/** Analytics Engine dataset name; must match wrangler.jsonc. */
export const CALL_COUNTER_DATASET = "frontierbuilder_mcp_calls";

export type CallOutcome = "ok" | "not_found" | "error";

/** The subset of Cloudflare's AnalyticsEngineDataset this module uses. */
export interface DataPointWriter {
  writeDataPoint(event: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

export type Traffic = "real" | "test";

/** Per-request facts the counter may record (both coarse by construction). */
export interface CallMeta {
  traffic: Traffic;
  /** Already coarsened with clientName(). */
  client: string;
  /** Already coarsened with clientVersion(). */
  version?: string;
  /** Already coarsened with uaFamily(). */
  ua?: string;
}

export const DEFAULT_META: CallMeta = { traffic: "real", client: "unknown", version: "unknown", ua: "unknown" };

/** Request header our own scripts and tests send so their calls are counted as test traffic. */
export const TEST_HEADER = "x-fb-test";
/** Query-string alternative for clients that cannot set headers: /mcp?fb_test=1. */
export const TEST_QUERY = "fb_test";

/** "test" when the request carries X-FB-Test: 1 (or true) or ?fb_test=1, else "real". */
export function trafficOf(request: Request | undefined): Traffic {
  if (!request) return "real";
  const on = (v: string | null) => v !== null && /^(1|true)$/i.test(v.trim());
  if (on(request.headers.get(TEST_HEADER))) return "test";
  try {
    if (on(new URL(request.url).searchParams.get(TEST_QUERY))) return "test";
  } catch {
    /* relative or odd URL: no query flag */
  }
  return "real";
}

const MAX_CLIENT_CHARS = 32;

/**
 * Coarse client name from MCP clientInfo.name: lowercased, version-like tokens
 * (1.2, v3.4.5) and other digits-with-dots removed, anything outside
 * [a-z0-9._-] turned into "-", capped at 32 chars. No version is ever kept.
 * Missing or empty -> "unknown".
 */
export function clientName(name: unknown): string {
  if (typeof name !== "string") return "unknown";
  const s = name
    .toLowerCase()
    .replace(/\bv?\d+(\.\d+)+\b/g, " ")
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-._]+|[-._]+$/g, "")
    .slice(0, MAX_CLIENT_CHARS)
    .replace(/[-._]+$/, "");
  return s || "unknown";
}

/**
 * Coarse client version from MCP clientInfo.version: "major.minor" (or "major")
 * when the value starts with digits, else "unknown". Patch, pre-release and build
 * parts are dropped, so the value identifies a release line, not an install.
 */
export function clientVersion(version: unknown): string {
  if (typeof version !== "string") return "unknown";
  const m = /^\s*v?(\d{1,5})(?:\.(\d{1,5}))?/i.exec(version);
  if (!m) return "unknown";
  return m[2] === undefined ? String(Number(m[1])) : `${Number(m[1])}.${Number(m[2])}`;
}

/**
 * Known User-Agent families, checked in order against the lowercased header.
 * AI assistants' fetchers first (they are what we want to see), then search and
 * directory crawlers, then HTTP libraries and tools. Labels are fixed strings.
 */
const UA_FAMILIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/claude-user/, "claude-user"],
  [/claude-searchbot/, "claude-searchbot"],
  [/claudebot|anthropic-ai/, "claudebot"],
  [/claude-code|claude code/, "claude-code"],
  [/chatgpt-user/, "chatgpt-user"],
  [/oai-searchbot/, "oai-searchbot"],
  [/gptbot/, "gptbot"],
  [/openai/, "openai-other"],
  [/perplexity-user/, "perplexity-user"],
  [/perplexitybot/, "perplexitybot"],
  [/mistralai-user/, "mistral-user"],
  [/google-extended|googleother|google-cloudvertexbot/, "google-ai"],
  [/googlebot/, "googlebot"],
  [/bingbot|bingpreview/, "bingbot"],
  [/applebot/, "applebot"],
  [/duckduckbot|duckassistbot/, "duckduckbot"],
  [/meta-externalagent|meta-externalfetcher|facebookexternalhit/, "meta"],
  [/bytespider/, "bytespider"],
  [/amazonbot/, "amazonbot"],
  [/ccbot/, "ccbot"],
  [/cursor/, "cursor"],
  [/glama/, "glama"],
  [/smithery/, "smithery"],
  [/pulsemcp/, "pulsemcp"],
  [/frontierbuilder-mcp-check-action/, "fb-github-action"],
  [/frontierbuilder-mcp-audit/, "fb-audit"],
  [/github-camo|github-hookshot/, "github"],
  [/postmanruntime/, "postman"],
  [/insomnia/, "insomnia"],
  [/^curl\//, "curl"],
  [/^wget\//, "wget"],
  [/^httpie\//, "httpie"],
  [/python-requests/, "python-requests"],
  [/python-httpx/, "python-httpx"],
  [/aiohttp/, "python-aiohttp"],
  [/python-urllib|^python\//, "python-other"],
  [/^node-fetch|^undici|^node$|^node\//, "node"],
  [/^axios\//, "axios"],
  [/^deno\//, "deno"],
  [/^bun\//, "bun"],
  [/^go-http-client\//, "go"],
  [/^okhttp\//, "okhttp"],
  [/^java\/|apache-httpclient/, "java"],
  [/^ruby|faraday/, "ruby"],
  [/^rust|reqwest/, "rust"],
  [/^dart\//, "dart"],
  [/^mcp-remote|modelcontextprotocol|mcp-client/, "mcp-client-lib"],
  [/bot\b|crawler|spider|slurp/, "other-bot"],
  [/mozilla\/|applewebkit|gecko\//, "browser"],
];

/**
 * Fixed User-Agent family label for one request: one of the UA_FAMILIES labels,
 * "none" without the header, else "other". Never returns any part of the header,
 * so free-form User-Agents (which can carry names or emails) cannot leak into the counter.
 */
export function uaFamily(request: { headers: { get(name: string): string | null } } | undefined): string {
  const ua = request?.headers.get("user-agent")?.trim().toLowerCase().slice(0, 512);
  if (!ua) return "none";
  for (const [re, label] of UA_FAMILIES) if (re.test(ua)) return label;
  return "other";
}

/** Record one call. Never throws: counting must not break a tool call. */
export function countCall(dataset: DataPointWriter | undefined, tool: string, outcome: CallOutcome, meta: CallMeta = DEFAULT_META): void {
  if (!dataset) return;
  try {
    dataset.writeDataPoint({
      blobs: [tool, outcome, meta.traffic, meta.client, meta.version ?? "unknown", meta.ua ?? "unknown"],
      doubles: [1],
      indexes: [tool],
    });
  } catch {
    // Analytics Engine is best effort; ignore write failures.
  }
}

/** SQL for per-day (UTC) counts by tool, outcome, traffic, client, client version and User-Agent family over the last `days` days. */
export function dailyCountsSql(days = 7, dataset = CALL_COUNTER_DATASET): string {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("days must be an integer from 1 to 90");
  if (!/^[A-Za-z0-9_]+$/.test(dataset)) throw new Error("invalid dataset name");
  return [
    "SELECT",
    "  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,",
    "  blob1 AS tool,",
    "  blob2 AS outcome,",
    "  blob3 AS traffic,",
    "  blob4 AS client,",
    "  blob5 AS client_version,",
    "  blob6 AS ua_family,",
    "  SUM(_sample_interval * double1) AS calls",
    `FROM ${dataset}`,
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY`,
    "GROUP BY day, tool, outcome, traffic, client, client_version, ua_family",
    "ORDER BY day, tool, outcome, traffic, client, client_version, ua_family",
    "FORMAT JSON",
  ].join("\n");
}

export interface CountRow {
  day: string;
  tool: string;
  outcome: string;
  /** Empty on data points written before the traffic marker existed. */
  traffic?: string;
  client?: string;
  /** Empty on data points written before 2027-01-01 (no version / UA family recorded). */
  client_version?: string;
  ua_family?: string;
  calls: number | string;
}

/** Points written before the marker carry no traffic / client blobs. */
const trafficLabel = (t: string | undefined) => (t === "real" || t === "test" ? t : "unmarked");
const clientLabel = (c: string | undefined) => (c ? c : "(not recorded)");
/** Points written before 2027-01-01 carry no version / UA family. */
const recordedLabel = (v: string | undefined) => (v ? v : "(not recorded)");
const num = (v: number | string) => Math.round(Number(v) || 0);
const pad = (v: string | number, n: number) => String(v).padStart(n);

/**
 * Three tables:
 * 1. tool calls per day and tool: total, ok, not_found, error (handshakes excluded);
 * 2. per day: tool calls real / test / unmarked, plus legacy initialize handshakes real / test;
 * 3. per client name: tool calls real / test / unmarked and initialize handshakes;
 * 4. per client name and major.minor version (real traffic): tool calls and initialize handshakes;
 * 5. per User-Agent family (real traffic): MCP tool calls, initialize handshakes, HTTP /check and bulk downloads.
 * Clients on the 2025 protocol send clientInfo only in `initialize`, so their tool
 * calls show as "unknown"; the initialize column is the per-client count for them.
 */
export function formatCounts(rows: CountRow[]): string {
  const byTool = new Map<string, { day: string; tool: string; ok: number; not_found: number; error: number }>();
  const byDay = new Map<string, { real: number; test: number; unmarked: number; initReal: number; initTest: number }>();
  const byClient = new Map<string, { real: number; test: number; unmarked: number; init: number; initTest: number }>();
  const byVersion = new Map<string, { calls: number; init: number }>();
  const byUa = new Map<string, { mcp: number; init: number; check: number; data: number }>();
  for (const r of rows) {
    const day = String(r.day).slice(0, 10);
    const n = num(r.calls);
    const traffic = trafficLabel(r.traffic);
    const d = byDay.get(day) ?? { real: 0, test: 0, unmarked: 0, initReal: 0, initTest: 0 };
    const client = clientLabel(r.client);
    const c = byClient.get(client) ?? { real: 0, test: 0, unmarked: 0, init: 0, initTest: 0 };
    if (r.tool === "initialize") {
      if (traffic === "test") {
        d.initTest += n;
        c.initTest += n;
      } else {
        d.initReal += n;
        c.init += n;
      }
    } else {
      const key = `${day}\t${r.tool}`;
      const e = byTool.get(key) ?? { day, tool: r.tool, ok: 0, not_found: 0, error: 0 };
      if (r.outcome === "ok" || r.outcome === "not_found" || r.outcome === "error") e[r.outcome] += n;
      byTool.set(key, e);
      d[traffic] += n;
      c[traffic] += n;
    }
    byDay.set(day, d);
    byClient.set(client, c);
    if (traffic !== "test") {
      const isInit = r.tool === "initialize";
      const isHttp = r.tool.startsWith("http_");
      if (!isHttp) {
        const vKey = `${client}@${recordedLabel(r.client_version)}`;
        const v = byVersion.get(vKey) ?? { calls: 0, init: 0 };
        if (isInit) v.init += n;
        else v.calls += n;
        byVersion.set(vKey, v);
      }
      const uaKey = recordedLabel(r.ua_family);
      const u = byUa.get(uaKey) ?? { mcp: 0, init: 0, check: 0, data: 0 };
      if (isInit) u.init += n;
      else if (r.tool === "http_check" || r.tool === "http_diagnose") u.check += n;
      else if (isHttp) u.data += n;
      else u.mcp += n;
      byUa.set(uaKey, u);
    }
  }

  const lines = ["day         tool             total     ok  not_found  error"];
  for (const e of [...byTool.values()].sort((a, b) => (a.day + a.tool < b.day + b.tool ? -1 : 1))) {
    const total = e.ok + e.not_found + e.error;
    lines.push(`${e.day}  ${e.tool.padEnd(15)} ${pad(total, 6)} ${pad(e.ok, 6)} ${pad(e.not_found, 10)} ${pad(e.error, 6)}`);
  }
  if (byTool.size === 0) lines.push("(no calls recorded in this window)");

  lines.push("", "day         calls_real  calls_test  unmarked  init_real  init_test");
  for (const [day, d] of [...byDay].sort()) {
    lines.push(`${day}  ${pad(d.real, 10)}  ${pad(d.test, 10)}  ${pad(d.unmarked, 8)}  ${pad(d.initReal, 9)}  ${pad(d.initTest, 9)}`);
  }

  lines.push("", "client                            calls_real  calls_test  unmarked  init_real  init_test");
  const clients = [...byClient].sort((a, b) => b[1].real + b[1].init - (a[1].real + a[1].init) || (a[0] < b[0] ? -1 : 1));
  for (const [name, c] of clients) {
    lines.push(`${name.padEnd(32)}  ${pad(c.real, 10)}  ${pad(c.test, 10)}  ${pad(c.unmarked, 8)}  ${pad(c.init, 9)}  ${pad(c.initTest, 9)}`);
  }
  lines.push("", "client@version (real)                          calls  init");
  const versions = [...byVersion].sort((a, b) => b[1].calls + b[1].init - (a[1].calls + a[1].init) || (a[0] < b[0] ? -1 : 1));
  for (const [key, v] of versions) lines.push(`${key.slice(0, 44).padEnd(44)}  ${pad(v.calls, 6)}  ${pad(v.init, 4)}`);
  if (byVersion.size === 0) lines.push("(none)");

  lines.push("", "user-agent family (real)   mcp_calls  mcp_init  http_check  http_data");
  const uas = [...byUa].sort((a, b) => {
    const t = (u: { mcp: number; init: number; check: number; data: number }) => u.mcp + u.init + u.check + u.data;
    return t(b[1]) - t(a[1]) || (a[0] < b[0] ? -1 : 1);
  });
  for (const [name, u] of uas) lines.push(`${name.padEnd(25)}  ${pad(u.mcp, 9)}  ${pad(u.init, 8)}  ${pad(u.check, 10)}  ${pad(u.data, 9)}`);
  if (byUa.size === 0) lines.push("(none)");

  lines.push("", "unmarked = recorded before the test marker existed. init_* = 2025-protocol initialize handshakes (their tool calls show client \"unknown\"). (not recorded) = written before version / user-agent family were recorded (2027-01-01). http_check counts GET /check and GET /diagnose.");
  return lines.join("\n");
}
