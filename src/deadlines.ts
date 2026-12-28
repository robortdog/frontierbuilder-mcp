// AI tool deadline calendar (upcoming_deadlines). Pure data + matching + formatting, no Workers APIs.
//
// Data: https://frontierbuilder.ai/data/deadlines.json — dated, officially announced changes
// (shutdowns, deprecations, auth/key changes, pricing changes, API and model retirements),
// each with the vendor's own source_url. We only repeat what that file says.

import { z } from "zod";
import { ATTRIBUTION, editDistance, normalize } from "./radar";
import { SOURCE, dataDateField, loadedFromField, sourceField } from "./structured";

export const DEADLINES_PAGE_URL = "https://frontierbuilder.ai/deadlines/";
export const CHANGE_TYPES = ["model-retirement", "api-retirement", "shutdown", "deprecation", "auth-change", "pricing-change"] as const;

export interface Deadline {
  id: string;
  tool: string;
  vendor: string;
  change_type: string;
  /** YYYY-MM-DD as the vendor states it. */
  date: string;
  summary: string;
  agent_impact: string;
  source_url: string;
  evidence: string;
  checked_on: string;
}

export interface DeadlinesFile {
  updated: string;
  page: string;
  entries: Deadline[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Validate/clean an untrusted deadlines.json. Returns null if unusable. */
export function cleanDeadlines(raw: unknown): DeadlinesFile | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (!Array.isArray(o.entries)) return null;
  const entries: Deadline[] = [];
  for (const e of o.entries as unknown[]) {
    if (!e || typeof e !== "object") continue;
    const r = e as Record<string, unknown>;
    const d: Deadline = {
      id: str(r.id),
      tool: str(r.tool),
      vendor: str(r.vendor),
      change_type: str(r.change_type),
      date: str(r.date),
      summary: str(r.summary),
      agent_impact: str(r.agent_impact),
      source_url: str(r.source_url),
      evidence: str(r.evidence),
      checked_on: str(r.checked_on),
    };
    if (!d.tool || !DATE_RE.test(d.date)) continue;
    entries.push(d);
  }
  if (!entries.length) return null;
  return { updated: str(o.updated), page: str(o.page) || DEADLINES_PAGE_URL, entries };
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

export function utcToday(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

const tokens = (s: string) => normalize(s).split(" ").filter(Boolean);

/** One query token matches an entry token exactly, or (long tokens) within a small typo distance. */
function tokenMatches(q: string, words: string[]): boolean {
  for (const w of words) {
    if (w === q) return true;
    if (q.length >= 5 && w.length >= 5 && 1 - editDistance(q, w) / Math.max(q.length, w.length) >= 0.8) return true;
  }
  return false;
}

/**
 * Does `query` name this entry's tool? Every query word must appear in the tool text or id
 * (typos tolerated on longer words), or the compact query ("gpt4o") must appear in the compact text.
 */
export function toolMatches(query: string, d: Deadline): boolean {
  const q = tokens(query);
  if (!q.length) return true;
  const text = `${d.tool} ${d.id.replace(/-/g, " ")}`;
  const words = tokens(text);
  if (q.every((t) => tokenMatches(t, words))) return true;
  const qc = q.join("");
  return qc.length >= 4 && words.join("").includes(qc);
}

/** "Amazon Web Services" -> "aws", "Google Cloud" -> "gc". */
const initials = (s: string) => {
  const w = tokens(s);
  return w.length >= 2 ? w.map((x) => x[0]).join("") : "";
};

/** Vendor match: whole-word containment ("google" -> "Google Cloud"), initials ("aws"), or a close spelling. */
export function vendorMatches(query: string, d: Deadline): boolean {
  const q = normalize(query);
  if (!q) return true;
  const v = normalize(d.vendor);
  if (v === q || ` ${v} `.includes(` ${q} `)) return true;
  const qc = q.replace(/ /g, "");
  if (qc === initials(d.vendor)) return true;
  const vc = v.replace(/ /g, "");
  return qc.length >= 4 && 1 - editDistance(qc, vc) / Math.max(qc.length, vc.length) >= 0.8;
}

export function changeTypeMatches(query: string, d: Deadline): boolean {
  const q = normalize(query);
  return !q || normalize(d.change_type) === q;
}

export interface DeadlineQuery {
  tool?: string;
  vendor?: string;
  change_type?: string;
  within_days?: number;
  limit?: number;
}

export const DEFAULT_WITHIN_DAYS = 90;
export const MAX_WITHIN_DAYS = 365;
export const DEFAULT_DEADLINE_LIMIT = 20;
export const MAX_DEADLINE_LIMIT = 50;

export interface UpcomingDeadline extends Deadline {
  days_left: number;
}

export interface DeadlineResult {
  from: string;
  to: string;
  /** Entries in the window, soonest first, at most `limit`. */
  entries: UpcomingDeadline[];
  /** Entries in the window (before applying limit). */
  inWindow: number;
  /** Matching entries after the window: count and the earliest date. */
  later: { count: number; next: string | null };
}

export function upcoming(entries: Deadline[], q: DeadlineQuery, today: string): DeadlineResult {
  const within = Math.min(Math.max(Math.floor(q.within_days ?? DEFAULT_WITHIN_DAYS), 0), MAX_WITHIN_DAYS);
  const limit = Math.min(Math.max(Math.floor(q.limit ?? DEFAULT_DEADLINE_LIMIT), 1), MAX_DEADLINE_LIMIT);
  const to = addDays(today, within);
  const matching = entries
    .filter((d) => d.date >= today)
    .filter((d) => toolMatches(q.tool ?? "", d) && vendorMatches(q.vendor ?? "", d) && changeTypeMatches(q.change_type ?? "", d))
    .sort((a, b) => a.date.localeCompare(b.date) || a.vendor.localeCompare(b.vendor) || a.id.localeCompare(b.id));
  const inWindow = matching.filter((d) => d.date <= to);
  const after = matching.filter((d) => d.date > to);
  return {
    from: today,
    to,
    entries: inWindow.slice(0, limit).map((d) => ({ ...d, days_left: daysBetween(today, d.date) })),
    inWindow: inWindow.length,
    later: { count: after.length, next: after[0]?.date ?? null },
  };
}

/**
 * Deadlines that name a radar tool (check_tool): every word of its short name ("Stripe MCP",
 * "GitHub Copilot") appears in the entry's tool text.
 */
export function deadlinesForTool(entries: Deadline[], toolName: string, today: string, within = DEFAULT_WITHIN_DAYS): UpcomingDeadline[] {
  const short = toolName.split("(")[0].trim();
  if (tokens(short).length === 0) return [];
  return upcoming(entries, { tool: short, within_days: within, limit: 5 }, today).entries;
}

/**
 * Deadlines about an MCP server (check_mcp_server): the entry's tool text mentions MCP and one of
 * the server's brand labels ("stripe" for mcp.stripe.com) is its vendor or a word of its tool text.
 */
export function deadlinesForServer(entries: Deadline[], brands: string[], today: string, within = DEFAULT_WITHIN_DAYS): UpcomingDeadline[] {
  if (!brands.length) return [];
  const mcpEntries = entries.filter((d) => {
    const words = tokens(d.tool);
    if (!words.includes("mcp")) return false;
    const vendor = normalize(d.vendor).replace(/ /g, "");
    return brands.some((b) => b === vendor || words.includes(b));
  });
  return upcoming(mcpEntries, { within_days: within, limit: 5 }, today).entries;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export const DEADLINE_CAVEAT = "Vendors can move dates; re-check source_url before acting.";

const inDays = (n: number) => (n === 0 ? "today" : n === 1 ? "in 1 day" : `in ${n} days`);

export function formatDeadline(d: UpcomingDeadline): string {
  return [
    `- ${d.date} (${inDays(d.days_left)}): ${d.tool} [${d.vendor}, ${d.change_type}]`,
    `  What changes: ${d.summary || "n/a"}`,
    `  Agent impact: ${d.agent_impact || "n/a"}`,
    `  Vendor source: ${d.source_url || "n/a"} (${[d.evidence, `checked ${d.checked_on || "n/a"}`].filter(Boolean).join(", ")})`,
  ].join("\n");
}

/** Short block appended to check_tool / check_mcp_server replies. Empty string when nothing matches. */
export function formatDeadlineAppendix(list: UpcomingDeadline[], within: number, updated: string): string {
  if (!list.length) return "";
  return [
    `Upcoming deadlines (next ${within} days, from our deadline calendar updated ${updated || "n/a"}):`,
    ...list.map(formatDeadline),
    `${DEADLINE_CAVEAT} Calendar: ${DEADLINES_PAGE_URL}`,
  ].join("\n");
}

export function describeFilters(q: DeadlineQuery): string {
  const f = [
    q.tool ? `tool "${q.tool}"` : "",
    q.vendor ? `vendor "${q.vendor}"` : "",
    q.change_type ? `change_type "${q.change_type}"` : "",
  ].filter(Boolean);
  return f.length ? f.join(", ") : "no filters";
}

export function formatUpcoming(q: DeadlineQuery, r: DeadlineResult, file: DeadlinesFile): string {
  const L: string[] = [];
  const head = `Upcoming AI tool deadlines from ${r.from} to ${r.to} (${describeFilters(q)})`;
  if (!r.entries.length) {
    L.push(`${head}: none found.`);
    L.push(
      "Our calendar only lists officially announced, dated changes with a vendor source, so an empty result is not a signal that nothing changes.",
    );
  } else {
    const shown = r.entries.length < r.inWindow ? `, showing the first ${r.entries.length}` : "";
    L.push(`${head}: ${r.inWindow} found${shown}, soonest first.`, "");
    L.push(...r.entries.map(formatDeadline));
  }
  if (r.later.count) L.push("", `${r.later.count} more matching entr${r.later.count === 1 ? "y" : "ies"} after ${r.to} (next: ${r.later.next}); raise within_days to see them.`);
  L.push("", `${DEADLINE_CAVEAT} Calendar: ${file.page || DEADLINES_PAGE_URL}`);
  L.push(`Data date: ${file.updated || "n/a"} (deadline calendar last updated).`, ATTRIBUTION);
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// Structured output
// ---------------------------------------------------------------------------

export const deadlineSchema = z.looseObject({
  id: z.string(),
  tool: z.string().describe("Tool, model, endpoint or feature that changes."),
  vendor: z.string(),
  change_type: z.string().describe(CHANGE_TYPES.join(" | ")),
  date: z.string().describe("YYYY-MM-DD effective date as the vendor states it."),
  days_left: z.number().int().describe("Days from today (UTC) to `date`; 0 = today."),
  summary: z.string(),
  agent_impact: z.string().describe("What breaks or changes for an AI agent."),
  source_url: z.string().describe("Official vendor page that states the date."),
  evidence: z.string().describe("docs | changelog | official-blog"),
  checked_on: z.string().describe("YYYY-MM-DD the source was last checked by us."),
});

export const upcomingDeadlinesOutput = z.looseObject({
  filters: z.looseObject({ tool: z.string().nullable(), vendor: z.string().nullable(), change_type: z.string().nullable() }),
  window: z.looseObject({ from: z.string(), to: z.string(), within_days: z.number().int() }),
  count_in_window: z.number().int(),
  count: z.number().int(),
  deadlines: z.array(deadlineSchema),
  later: z.looseObject({ count: z.number().int(), next_date: z.string().nullable() }).describe("Matching entries after the window."),
  calendar_url: z.string(),
  caveat: z.string(),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

export const deadlineOut = (d: UpcomingDeadline): z.infer<typeof deadlineSchema> => ({
  id: d.id,
  tool: d.tool,
  vendor: d.vendor,
  change_type: d.change_type,
  date: d.date,
  days_left: d.days_left,
  summary: d.summary,
  agent_impact: d.agent_impact,
  source_url: d.source_url,
  evidence: d.evidence,
  checked_on: d.checked_on,
});

export function upcomingOut(q: DeadlineQuery, r: DeadlineResult, file: DeadlinesFile, loadedFrom: "live" | "snapshot"): z.infer<typeof upcomingDeadlinesOutput> {
  return {
    filters: { tool: q.tool || null, vendor: q.vendor || null, change_type: q.change_type || null },
    window: { from: r.from, to: r.to, within_days: daysBetween(r.from, r.to) },
    count_in_window: r.inWindow,
    count: r.entries.length,
    deadlines: r.entries.map(deadlineOut),
    later: { count: r.later.count, next_date: r.later.next },
    calendar_url: file.page || DEADLINES_PAGE_URL,
    caveat: DEADLINE_CAVEAT,
    data_date: file.updated,
    loaded_from: loadedFrom,
    source: SOURCE,
  };
}
