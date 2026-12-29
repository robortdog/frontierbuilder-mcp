/**
 * Privacy-safe call counter for Workers Analytics Engine.
 *
 * One data point per tool call (and one per legacy `initialize`), holding only:
 *   blob1 tool name ("initialize" for a handshake), blob2 outcome,
 *   blob3 traffic: "test" when the request carries our test marker, else "real",
 *   blob4 a coarse client name from MCP clientInfo (name only, see clientName).
 * No query text, tool names looked up, IP, user agent string, client version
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
}

export const DEFAULT_META: CallMeta = { traffic: "real", client: "unknown" };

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

/** Record one call. Never throws: counting must not break a tool call. */
export function countCall(dataset: DataPointWriter | undefined, tool: string, outcome: CallOutcome, meta: CallMeta = DEFAULT_META): void {
  if (!dataset) return;
  try {
    dataset.writeDataPoint({ blobs: [tool, outcome, meta.traffic, meta.client], doubles: [1], indexes: [tool] });
  } catch {
    // Analytics Engine is best effort; ignore write failures.
  }
}

/** SQL for per-day (UTC) counts by tool, outcome, traffic and client over the last `days` days. */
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
    "  SUM(_sample_interval * double1) AS calls",
    `FROM ${dataset}`,
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY`,
    "GROUP BY day, tool, outcome, traffic, client",
    "ORDER BY day, tool, outcome, traffic, client",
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
  calls: number | string;
}

/** Points written before the marker carry no traffic / client blobs. */
const trafficLabel = (t: string | undefined) => (t === "real" || t === "test" ? t : "unmarked");
const clientLabel = (c: string | undefined) => (c ? c : "(not recorded)");
const num = (v: number | string) => Math.round(Number(v) || 0);
const pad = (v: string | number, n: number) => String(v).padStart(n);

/**
 * Three tables:
 * 1. tool calls per day and tool: total, ok, not_found, error (handshakes excluded);
 * 2. per day: tool calls real / test / unmarked, plus legacy initialize handshakes real / test;
 * 3. per client name: tool calls real / test / unmarked and initialize handshakes.
 * Clients on the 2025 protocol send clientInfo only in `initialize`, so their tool
 * calls show as "unknown"; the initialize column is the per-client count for them.
 */
export function formatCounts(rows: CountRow[]): string {
  const byTool = new Map<string, { day: string; tool: string; ok: number; not_found: number; error: number }>();
  const byDay = new Map<string, { real: number; test: number; unmarked: number; initReal: number; initTest: number }>();
  const byClient = new Map<string, { real: number; test: number; unmarked: number; init: number; initTest: number }>();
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
  lines.push("", "unmarked = recorded before the test marker existed. init_* = 2025-protocol initialize handshakes (their tool calls show client \"unknown\").");
  return lines.join("\n");
}
