// Bulk download of the tracked-server facts: drift-data/latest/export/servers.{json,csv}, written by
// audit/scripts/daily.ts `servers` after every index build (daily scan and registry expansion), and served at
// https://mcp.frontierbuilder.ai/data/servers.json and /data/servers.csv. Pure: no Workers or Node APIs.
import { ATTRIBUTION } from "./radar";
import { METHOD_URL, pageUrl, type ServerFacts } from "./servers";

export const REGISTRY_URL = "https://registry.modelcontextprotocol.io";

export const EXPORT_LICENCE = {
  scan_data: {
    name: "CC BY 4.0",
    url: "https://creativecommons.org/licenses/by/4.0/",
    applies_to: "Frontier Builder's own scan facts (last scan, status, auth seen, tool counts, write/delete-type tools, tool changes).",
    cite: "Source: Frontier Builder — https://frontierbuilder.ai",
  },
  registry_data: {
    applies_to: "Server names, registry names and endpoint URLs come from the official MCP Registry and keep its own terms.",
    source: REGISTRY_URL,
  },
} as const;

/** Column order of the CSV and key order of each JSON row, with what each holds. */
export const EXPORT_FIELDS: Record<string, string> = {
  slug: "Frontier Builder id of the server (stable).",
  name: "Server name as listed in the official MCP Registry.",
  registry_id: "MCP Registry name, e.g. io.github.owner/repo.",
  url: "Remote endpoint URL as listed in the registry.",
  transport: "streamable-http or sse.",
  scan_list: "cohort (fixed 2026-12-19 sample, re-scanned daily), registry (registry-wide daily list) or once (scanned once on 2026-12-19).",
  tracked_since: "First scan date on the current list (YYYY-MM-DD).",
  last_scanned: "Date of the latest scan of this server, whatever the outcome.",
  last_status: "ok (tools/list answered), auth_required, payment_required (HTTP 402 with a payment offer, e.g. x402), unreachable or error.",
  last_ok: "Date of the latest scan where tools/list answered; empty if never.",
  auth_seen: "none (answered without credentials), unknown (credentials required; scheme not recorded), api_key or oauth.",
  auth_scheme: "When refused: the scheme the server advertised (WWW-Authenticate / OAuth metadata); empty otherwise.",
  tool_count: "Tools in the latest successful tools/list; empty if never answered.",
  write_tools_count: "Write-type tools (annotations or name/description verb), delete-type included.",
  destructive_tools_count: "Of those, destructive/delete-type tools.",
  write_tools: "Write-type tool names (CSV: separated by '; ').",
  destructive_tools: "Destructive/delete-type tool names (CSV: separated by '; ').",
  last_tool_change: "Date of the latest successful scan whose tool list differed from the previous one; empty = none seen (or not recorded yet).",
  page_url: "Server page on frontierbuilder.ai; empty when it has no page.",
};

export interface ExportRow {
  slug: string;
  name: string;
  registry_id: string;
  url: string;
  transport: string;
  scan_list: "cohort" | "registry" | "once";
  tracked_since: string | null;
  last_scanned: string;
  last_status: string;
  last_ok: string | null;
  auth_seen: string;
  auth_scheme: string | null;
  tool_count: number | null;
  write_tools_count: number;
  destructive_tools_count: number;
  write_tools: string[];
  destructive_tools: string[];
  last_tool_change: string | null;
  page_url: string | null;
}

export function exportRow(s: ServerFacts): ExportRow {
  return {
    slug: s.slug,
    name: s.name,
    registry_id: s.registryId,
    url: s.url,
    transport: s.transport,
    scan_list: s.tracking !== "daily" ? "once" : s.scanList === "registry" ? "registry" : "cohort",
    tracked_since: s.trackedSince ?? null,
    last_scanned: s.lastScanned,
    last_status: s.lastStatus,
    last_ok: s.lastOk,
    auth_seen: s.auth,
    auth_scheme: s.authScheme ?? null,
    tool_count: s.toolCount,
    write_tools_count: s.writeTools.length,
    destructive_tools_count: s.destructiveTools.length,
    write_tools: s.writeTools,
    destructive_tools: s.destructiveTools,
    last_tool_change: s.lastToolChange ?? null,
    page_url: pageUrl(s),
  };
}

export interface ExportFile {
  generated: string;
  latest_scan: string;
  count: number;
  method_url: string;
  licence: typeof EXPORT_LICENCE;
  attribution: string;
  fields: Record<string, string>;
  /** Column names, in EXPORT_FIELDS order. A table, not objects, to keep the file small (~270 B a server). */
  columns: (keyof ExportRow)[];
  /** One array per server, values in `columns` order (tool-name lists stay arrays). */
  rows: unknown[][];
}

export const EXPORT_COLUMNS = Object.keys(EXPORT_FIELDS) as (keyof ExportRow)[];

/** Rows of an export file back as objects (what a reader would do: zip columns with each row). */
export function exportObjects(file: Pick<ExportFile, "columns" | "rows">): ExportRow[] {
  return file.rows.map((r) => Object.fromEntries(file.columns.map((c, i) => [c, r[i]])) as unknown as ExportRow);
}

export function buildExport(servers: ServerFacts[], latestScan: string, generated: string): ExportFile {
  const rows = [...servers].sort((a, b) => a.slug.localeCompare(b.slug)).map(exportRow);
  return {
    generated,
    latest_scan: latestScan,
    count: rows.length,
    method_url: METHOD_URL,
    licence: EXPORT_LICENCE,
    attribution: ATTRIBUTION,
    fields: EXPORT_FIELDS,
    columns: EXPORT_COLUMNS,
    rows: rows.map((r) => EXPORT_COLUMNS.map((c) => r[c])),
  };
}

/** RFC 4180 field: quoted when it holds a comma, quote, CR or LF; a leading = + - @ is prefixed with ' (spreadsheet formula guard). */
export function csvField(v: unknown): string {
  let s = v === null || v === undefined ? "" : Array.isArray(v) ? v.join("; ") : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Number of CSV records (header included): line ends outside quoted fields. */
export function csvRecords(csv: string): number {
  let n = 0, quoted = false;
  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (ch === '"') quoted = !quoted;
    else if (ch === "\n" && !quoted) n++;
  }
  return csv.length && !csv.endsWith("\n") ? n + 1 : n;
}

/** CSV with a header row; CRLF line ends (RFC 4180). Licence and source are in the JSON file and on /data/. */
export function exportCsv(file: Pick<ExportFile, "columns" | "rows">): string {
  const lines = [file.columns.join(",")];
  for (const r of file.rows) lines.push(r.map(csvField).join(","));
  return `${lines.join("\r\n")}\r\n`;
}
