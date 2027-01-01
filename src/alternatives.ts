// alternatives: other tracked MCP servers (or radar AI tools) that look like the same kind of thing,
// by our own data only, with their facts side by side. Similar by our data, not endorsements.
// Pure: no Workers APIs.
//
// MCP servers: the MCP Registry has no category field, so similarity is keyword overlap of tool names
// plus the server's own name, weighted by rarity across all tracked servers (IDF cosine). A match needs
// at least MIN_SHARED shared keywords and a score of at least MIN_SCORE; otherwise nothing is returned.
// AI tools: same radar category, other products only (not variants of the same product).

import { z } from "zod";
import { READ_VERBS, WRITE_VERBS, tokenizeName } from "../audit/src/checks.ts";
import { deadlineOut, deadlineSchema, type UpcomingDeadline } from "./deadlines";
import { ATTRIBUTION, normalize, type RadarRecord } from "./radar";
import { SERVERS_PAGE_URL, AUTH_TEXT, pageUrl, brandLabels, footer, listNames, urlKey, type ServerFacts, type ServersIndex } from "./servers";
import { SOURCE, dataDateField, loadedFromField, radarEntry, radarEntrySchema, sourceField } from "./structured";

export const MIN_SHARED = 2;
export const MIN_SCORE = 0.35;
export const DEFAULT_ALT_LIMIT = 3;
export const MAX_ALT_LIMIT = 10;
export const LABEL = "Similar by our data, not endorsements.";

const STOP = new Set([
  "the", "and", "for", "with", "from", "all", "any", "by", "id", "ids", "info", "data", "details", "detail", "item", "items",
  "list", "new", "one", "api", "mcp", "tool", "tools", "v1", "v2", "v3", "help", "about", "status", "config", "settings", "to", "of",
  "in", "on", "my", "me", "com", "io", "ai", "site", "server", "app", "github", "dev", "org", "net", "www", "http", "https", "remote",
]);
const stem = (t: string) => (t.length > 4 && t.endsWith("ies") ? `${t.slice(0, -3)}y` : t.length > 3 && t.endsWith("s") && !t.endsWith("ss") ? t.slice(0, -1) : t);

/** Domain keywords of a server: tool-name and server-name tokens minus verbs, stop words and its own brand. */
export function serverKeywords(s: ServerFacts): Set<string> {
  const brand = new Set(brandLabels(s));
  const out = new Set<string>();
  const names = [...(s.toolNames ?? []), s.name.split(/[(—–|:]/)[0], s.registryId.split("/").pop() ?? ""];
  for (const n of names) {
    for (const t of tokenizeName(n)) {
      if (t.length < 3 || /^\d+$/.test(t) || STOP.has(t) || READ_VERBS.has(t) || WRITE_VERBS.has(t) || brand.has(t)) continue;
      out.add(stem(t));
    }
  }
  return out;
}

interface Model { kw: Map<string, Set<string>>; idf: (t: string) => number; norm: Map<string, number> }
const models = new WeakMap<ServersIndex, Model>();

function model(idx: ServersIndex): Model {
  const hit = models.get(idx);
  if (hit) return hit;
  const kw = new Map<string, Set<string>>();
  for (const s of idx.servers) if ((s.toolNames?.length ?? 0) > 0) kw.set(s.slug, serverKeywords(s));
  const df = new Map<string, number>();
  for (const k of kw.values()) for (const t of k) df.set(t, (df.get(t) ?? 0) + 1);
  const n = Math.max(kw.size, 1);
  const idf = (t: string) => Math.log(n / (df.get(t) ?? 1));
  const norm = new Map<string, number>();
  for (const [slug, k] of kw) norm.set(slug, Math.sqrt([...k].reduce((a, t) => a + idf(t) ** 2, 0)));
  const m = { kw, idf, norm };
  models.set(idx, m);
  return m;
}

export interface ServerAlternative { server: ServerFacts; score: number; shared: string[] }

const hostOf = (u: string) => urlKey(u)?.split("/")[0] ?? u;

/** Other tracked servers of the same kind; [] when the server has no tool names or nothing is close enough. */
export function similarServers(idx: ServersIndex, target: ServerFacts, limit = DEFAULT_ALT_LIMIT): ServerAlternative[] {
  const m = model(idx);
  const ka = m.kw.get(target.slug) ?? ((target.toolNames?.length ?? 0) > 0 ? serverKeywords(target) : null);
  if (!ka || ka.size === 0) return [];
  const na = Math.sqrt([...ka].reduce((a, t) => a + m.idf(t) ** 2, 0)) || 1;
  const host = hostOf(target.url);
  const out: ServerAlternative[] = [];
  for (const s of idx.servers) {
    if (s.slug === target.slug || hostOf(s.url) === host) continue;
    const kb = m.kw.get(s.slug);
    if (!kb) continue;
    const shared = [...ka].filter((t) => kb.has(t));
    if (shared.length < MIN_SHARED) continue;
    const dot = shared.reduce((a, t) => a + m.idf(t) ** 2, 0);
    const score = dot / (na * (m.norm.get(s.slug) || 1));
    if (score >= MIN_SCORE) out.push({ server: s, score, shared: shared.sort((a, b) => m.idf(b) - m.idf(a)) });
  }
  // Same score (e.g. templated servers): daily-tracked and answering first, then name.
  out.sort(
    (a, b) =>
      b.score - a.score ||
      Number(b.server.lastStatus === "ok") - Number(a.server.lastStatus === "ok") ||
      Number(b.server.tracking === "daily") - Number(a.server.tracking === "daily") ||
      a.server.name.localeCompare(b.server.name),
  );
  return out.slice(0, limit);
}

/** Short name without a parenthetical variant: "Claude Code (headless / CI)" -> "claude code". */
const family = (name: string) => normalize(name.split("(")[0]);
const sameFamily = (a: string, b: string) => {
  const fa = family(a), fb = family(b);
  return !!fa && !!fb && (fa === fb || ` ${fa} `.includes(` ${fb} `) || ` ${fb} `.includes(` ${fa} `));
};

/** Same-category radar entries for other products (one entry per product family); confirmed before watch, then newest. */
export function similarTools(records: RadarRecord[], target: RadarRecord, limit = DEFAULT_ALT_LIMIT): RadarRecord[] {
  const cat = normalize(target.category);
  if (!cat || cat === "uncategorized") return [];
  const out: RadarRecord[] = [];
  const pool = records
    .filter((r) => r !== target && r.id !== target.id && normalize(r.category) === cat && !sameFamily(r.name, target.name))
    .sort((a, b) => Number(a.tier === "watch") - Number(b.tier === "watch") || b.date.localeCompare(a.date) || a.name.localeCompare(b.name));
  for (const r of pool) {
    if (out.length >= limit) break;
    if (!out.some((o) => sameFamily(o.name, r.name))) out.push(r);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

function recentShort(s: ServerFacts): string {
  const r = s.recent;
  if (!r) return "n/a";
  const bits = [`+${r.added.length}/-${r.removed.length} tools`];
  if (r.versionChanged) bits.push(`version ${r.versionFrom ?? "none"} -> ${r.versionTo ?? "none"}`);
  return `${bits.join(", ")} (${r.from} -> ${r.to})`;
}

function deadlineShort(list: UpcomingDeadline[]): string {
  return list.length ? list.map((d) => `${d.date} ${d.change_type} (${d.tool})`).join("; ") : "none in the next 90 days";
}

export function serverRow(s: ServerFacts, deadlines: UpcomingDeadline[]): string[] {
  return [
    `  URL: ${s.url}`,
    `  Last scanned: ${s.lastScanned} (${s.tracking === "daily" ? "daily" : "once"}), auth seen: ${AUTH_TEXT[s.auth]}`,
    `  Tools: ${s.toolCount ?? "not seen"}; write/delete-type: ${s.writeTools.length}${s.writeTools.length ? ` (${listNames(s.writeTools, 8)})` : ""}; destructive: ${s.destructiveTools.length}`,
    `  Suspicious-text rule hits: ${s.suspiciousRules.length ? s.suspiciousRules.join(", ") : "none"}; recent changes: ${recentShort(s)}`,
    `  Upcoming deadlines: ${deadlineShort(deadlines)}`,
    `  Page: ${pageUrl(s) ?? "none on frontierbuilder.ai yet"}`,
  ];
}

export function formatServerAlternatives(
  query: string,
  target: ServerFacts,
  alts: ServerAlternative[],
  deadlinesOf: (s: ServerFacts) => UpcomingDeadline[],
  idx: ServersIndex,
  score: number,
): string {
  const L: string[] = [];
  if (score < 1) L.push(`Closest match for "${query}" (match confidence ${Math.round(score * 100)}%).`);
  L.push(`MCP server: ${target.name}`, ...serverRow(target, deadlinesOf(target)), "");
  if (!alts.length) {
    L.push(
      (target.toolNames?.length ?? 0) === 0
        ? "No alternatives: we have no tool list for this server, so there is nothing to compare by."
        : `No alternatives: no other tracked server shares at least ${MIN_SHARED} distinctive tool or name keywords with it. We return nothing rather than weak matches.`,
    );
  } else {
    L.push(`${alts.length} other tracked server${alts.length === 1 ? " that looks" : "s that look"} like the same kind (shared tool/name keywords). ${LABEL}`);
    alts.forEach((a, i) => {
      L.push("", `${i + 1}. ${a.server.name} (similarity ${Math.round(a.score * 100)}%, shared keywords: ${a.shared.slice(0, 8).join(", ")})`, ...serverRow(a.server, deadlinesOf(a.server)));
    });
  }
  L.push("", `Compared within the ${idx.servers.length.toLocaleString("en-US")} servers of the ${idx.baselineScan || "2026-12-19"} random sample of the official MCP Registry${idx.parts?.total ? ` (alternatives does not yet search the ${idx.parts.total.toLocaleString("en-US")} more on the registry-wide scan list)` : ""}, so the best option may not be among them.`, "", footer(idx.latestScan, idx.methodUrl));
  return L.join("\n");
}

function toolRow(r: RadarRecord, deadlines: UpcomingDeadline[]): string[] {
  return [
    `  Category: ${r.category || "n/a"}; tier: ${r.tier}; pricing: ${r.pricing || "n/a"}; tracked since ${r.date || "n/a"}`,
    r.tier === "watch" ? `  Claim: ${r.claim || "n/a"}` : `  Known pitfalls: ${r.pain_points.length}${r.pain_points[0] ? ` (first: ${r.pain_points[0]})` : ""}`,
    `  URL: ${r.url || "n/a"}${r.source_url ? `; evidence: ${r.source_url}` : ""}`,
    `  Upcoming deadlines: ${deadlineShort(deadlines)}`,
  ];
}

export function formatToolAlternatives(
  query: string,
  target: RadarRecord,
  alts: RadarRecord[],
  deadlinesOf: (r: RadarRecord) => UpcomingDeadline[],
  dataDate: string,
  score: number,
): string {
  const L: string[] = [];
  if (score < 1) L.push(`Closest match for "${query}" (match confidence ${Math.round(score * 100)}%).`);
  L.push(`AI tool: ${target.name}`, ...toolRow(target, deadlinesOf(target)), "");
  if (!alts.length) {
    L.push(`No alternatives: no other product in the radar category "${target.category || "n/a"}". We return nothing rather than weak matches.`);
  } else {
    L.push(`${alts.length} other radar entr${alts.length === 1 ? "y" : "ies"} in the same category "${target.category}". ${LABEL}`);
    alts.forEach((a, i) => L.push("", `${i + 1}. ${a.name}`, ...toolRow(a, deadlinesOf(a))));
  }
  L.push("", `Data date: ${dataDate || "n/a"} (newest radar entry).`, ATTRIBUTION);
  return L.join("\n");
}

export function formatAlternativesNotFound(query: string): string {
  return [
    `"${query}" matches neither a tracked MCP server nor an AI tool on the Frontier Builder radar, so we have nothing to compare it with.`,
    "That is not a signal either way.",
    "",
    ATTRIBUTION,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Structured output
// ---------------------------------------------------------------------------

const serverSide = z.looseObject({
  name: z.string(),
  url: z.string(),
  slug: z.string(),
  page_url: z.string().nullable(),
  tracking: z.enum(["daily", "once"]),
  last_scanned: z.string(),
  auth_seen: z.enum(["none", "api_key", "oauth", "unknown"]),
  tool_count: z.number().int().nullable(),
  write_tools: z.array(z.string()),
  destructive_tools: z.array(z.string()),
  suspicious_rules: z.array(z.string()),
  recent_added: z.array(z.string()),
  recent_removed: z.array(z.string()),
  upcoming_deadlines: z.array(deadlineSchema),
});

export const alternativesOutput = z.looseObject({
  query: z.string(),
  kind: z.enum(["mcp_server", "ai_tool", "not_found"]),
  match_confidence: z.number().nullable(),
  label: z.literal(LABEL),
  basis: z.string().describe("How similarity was decided."),
  target_server: serverSide.nullable(),
  server_alternatives: z.array(serverSide.extend({ similarity: z.number(), shared_keywords: z.array(z.string()) })),
  target_tool: radarEntrySchema.extend({ upcoming_deadlines: z.array(deadlineSchema) }).nullable(),
  tool_alternatives: z.array(radarEntrySchema.extend({ upcoming_deadlines: z.array(deadlineSchema) })),
  count: z.number().int(),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

export type AlternativesOut = z.infer<typeof alternativesOutput>;

export function serverSideOut(s: ServerFacts, deadlines: UpcomingDeadline[]): z.infer<typeof serverSide> {
  return {
    name: s.name,
    url: s.url,
    slug: s.slug,
    page_url: pageUrl(s),
    tracking: s.tracking,
    last_scanned: s.lastScanned,
    auth_seen: s.auth,
    tool_count: s.toolCount,
    write_tools: s.writeTools,
    destructive_tools: s.destructiveTools,
    suspicious_rules: s.suspiciousRules,
    recent_added: s.recent?.added ?? [],
    recent_removed: s.recent?.removed ?? [],
    upcoming_deadlines: deadlines.map(deadlineOut),
  };
}

export const SERVER_BASIS = `MCP servers: shared distinctive tool-name and server-name keywords (IDF-weighted, at least ${MIN_SHARED} shared, similarity >= ${MIN_SCORE}); the MCP Registry has no category field.`;
export const TOOL_BASIS = "AI tools: same Frontier Builder radar category, other products only.";

export function emptyAlternatives(query: string, dataDate: string, loadedFrom: "live" | "snapshot"): AlternativesOut {
  return {
    query,
    kind: "not_found",
    match_confidence: null,
    label: LABEL,
    basis: `${SERVER_BASIS} ${TOOL_BASIS}`,
    target_server: null,
    server_alternatives: [],
    target_tool: null,
    tool_alternatives: [],
    count: 0,
    data_date: dataDate,
    loaded_from: loadedFrom,
    source: SOURCE,
  };
}

export const toolSideOut = (r: RadarRecord, deadlines: UpcomingDeadline[]) => ({ ...radarEntry(r), upcoming_deadlines: deadlines.map(deadlineOut) });
