/**
 * Privacy-safe call counter for Workers Analytics Engine.
 *
 * One data point per tool call, holding only the tool name and an outcome.
 * No query text, tool names looked up, IP, user agent or session id: those
 * never reach this module.
 */

/** Analytics Engine dataset name; must match wrangler.jsonc. */
export const CALL_COUNTER_DATASET = "frontierbuilder_mcp_calls";

export type CallOutcome = "ok" | "not_found" | "error";

/** The subset of Cloudflare's AnalyticsEngineDataset this module uses. */
export interface DataPointWriter {
  writeDataPoint(event: { blobs?: string[]; doubles?: number[]; indexes?: string[] }): void;
}

/** Record one call. Never throws: counting must not break a tool call. */
export function countCall(dataset: DataPointWriter | undefined, tool: string, outcome: CallOutcome): void {
  if (!dataset) return;
  try {
    dataset.writeDataPoint({ blobs: [tool, outcome], doubles: [1], indexes: [tool] });
  } catch {
    // Analytics Engine is best effort; ignore write failures.
  }
}

/** SQL for per-tool, per-day (UTC) call counts over the last `days` days. */
export function dailyCountsSql(days = 7, dataset = CALL_COUNTER_DATASET): string {
  if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("days must be an integer from 1 to 90");
  if (!/^[A-Za-z0-9_]+$/.test(dataset)) throw new Error("invalid dataset name");
  return [
    "SELECT",
    "  toStartOfInterval(timestamp, INTERVAL '1' DAY) AS day,",
    "  blob1 AS tool,",
    "  blob2 AS outcome,",
    "  SUM(_sample_interval * double1) AS calls",
    `FROM ${dataset}`,
    `WHERE timestamp > NOW() - INTERVAL '${days}' DAY`,
    "GROUP BY day, tool, outcome",
    "ORDER BY day, tool, outcome",
    "FORMAT JSON",
  ].join("\n");
}

export interface CountRow {
  day: string;
  tool: string;
  outcome: string;
  calls: number | string;
}

/** Pivot rows {day, tool, outcome, calls} into one line per day and tool: total, ok, not_found, error. */
export function formatCounts(rows: CountRow[]): string {
  const byKey = new Map<string, { day: string; tool: string; ok: number; not_found: number; error: number }>();
  for (const r of rows) {
    const day = String(r.day).slice(0, 10);
    const key = `${day}\t${r.tool}`;
    const e = byKey.get(key) ?? { day, tool: r.tool, ok: 0, not_found: 0, error: 0 };
    const n = Math.round(Number(r.calls) || 0);
    if (r.outcome === "ok" || r.outcome === "not_found" || r.outcome === "error") e[r.outcome] += n;
    byKey.set(key, e);
  }
  const lines = ["day         tool             total     ok  not_found  error"];
  for (const e of byKey.values()) {
    const total = e.ok + e.not_found + e.error;
    lines.push(
      `${e.day}  ${e.tool.padEnd(15)} ${String(total).padStart(6)} ${String(e.ok).padStart(6)} ${String(e.not_found).padStart(10)} ${String(e.error).padStart(6)}`,
    );
  }
  if (byKey.size === 0) lines.push("(no calls recorded in this window)");
  return lines.join("\n");
}
