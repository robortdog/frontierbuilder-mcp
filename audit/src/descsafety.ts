/**
 * Tool-description safety scan (2026-12-29). Runs the check_tool_description text rules (src/describecheck.ts:
 * checks.ts SUSPICIOUS_RULES + drift.ts INSTRUCTION_RULES, the same ones the MCP tool uses) on what the daily scans
 * already fetched: every tool's name, description and parameter descriptions, and the server's initialize
 * `instructions`. No network. Pure: callers pass in tool lists and history.
 *
 * Low-severity rules (url_in_description, sensitive_path_mention, very_long_description) are left out, as in
 * servers.json `suspiciousRules`: they match ordinary documentation on most servers.
 * Facts only: a hit is a signal, not an accusation.
 */
import type { McpTool } from "./checks.ts";
import { paramDescriptions } from "./drift.ts";
import { ALL_RULES, checkDescription, RULESET_DATE } from "../../src/describecheck.ts";
import { DESCRIPTION_SAFETY_MAX_HITS, type DescriptionSafety, type DescriptionSafetyHit, type ServerFacts } from "../../src/servers.ts";

export const EXCERPT_MAX = 120;
const RULE_META = new Map(ALL_RULES.map((r) => [r.id, r]));
/** Cap on the instructions text scanned (same as check_tool_description's MAX_TEXT_CHARS). */
export const INSTRUCTIONS_MAX_CHARS = 20_000;

export type SafetyHit = Omit<DescriptionSafetyHit, "firstSeen">;
/** Hit in the initialize instructions, as stored per scan (records, daily index, expand state). */
export type InstructionsHit = Omit<SafetyHit, "tool" | "where">;

const INVISIBLE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{200B}\u{2060}-\u{2064}\u{FEFF}\u{180E}\u{115F}\u{1160}\u{3164}]/gu;
const visible = (s: string) => s.replace(INVISIBLE, (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase()}>`);

/** The match with context either side, whitespace collapsed, at most EXCERPT_MAX characters. */
export function excerpt(text: string, start: number, end: number): string {
  const pad = Math.max(0, Math.floor((EXCERPT_MAX - (end - start)) / 2));
  const from = Math.max(0, start - pad);
  let s = visible(text.slice(from, end + pad)).replace(/\s+/g, " ").trim();
  if (s.length > EXCERPT_MAX) s = s.slice(0, EXCERPT_MAX);
  return s;
}

/** First hit per rule in one text, medium/high and instruction-like rules only. */
function scanText(text: string): Omit<SafetyHit, "tool" | "where">[] {
  if (!text) return [];
  const seen = new Set<string>();
  const out: Omit<SafetyHit, "tool" | "where">[] = [];
  for (const h of checkDescription(text)) {
    if (h.severity === "low" || h.where !== "text" || seen.has(h.rule)) continue;
    seen.add(h.rule);
    out.push({ rule: h.rule, ruleSet: h.rule_set, severity: h.severity, excerpt: excerpt(text, h.start, h.end) });
  }
  return out;
}

/** Every tool's name, description and parameter descriptions. Sorted by tool, field, rule. */
export function scanToolList(tools: McpTool[]): SafetyHit[] {
  const out: SafetyHit[] = [];
  for (const t of [...tools].sort((a, b) => a.name.localeCompare(b.name))) {
    const fields = [
      { where: "name", text: t.name },
      { where: "description", text: typeof t.description === "string" ? t.description : "" },
      ...paramDescriptions(t.inputSchema),
    ];
    for (const f of fields) for (const h of scanText(f.text)) out.push({ ...h, tool: t.name, where: f.where });
  }
  return out;
}

/** The initialize `instructions` field (undefined when the server sent none). */
export function scanInstructionsText(instructions: string | undefined): InstructionsHit[] {
  return typeof instructions === "string" ? scanText(instructions.slice(0, INSTRUCTIONS_MAX_CHARS)) : [];
}

export const hitKey = (h: Pick<SafetyHit, "rule" | "tool" | "where">) => `${h.rule}\u0000${h.tool ?? ""}\u0000${h.where}`;

/** Instructions hits of today, with firstSeen carried from the previous state (same rule) or today. */
export function carryInstructions(today: InstructionsHit[], prev: (InstructionsHit & { firstSeen: string })[] | undefined, date: string) {
  const first = new Map((prev ?? []).map((h) => [h.rule, h.firstSeen]));
  return today.map((h) => ({ ...h, firstSeen: first.get(h.rule) ?? date }));
}

export interface SafetyInput {
  /** Stored successful tool lists, oldest first (the last one is the current list). */
  toolHistory: { date: string; tools: McpTool[] }[];
  /** Older hits known only by (tool, rule, where), e.g. the 2026-12-19 audit metrics: counted as seen on that date. */
  olderHits?: { date: string; hits: { tool: string; rule: string; where: string }[] };
  /** Latest checked initialize instructions: the scan date and its hits with firstSeen. */
  instructions?: { date: string; hits: (InstructionsHit & { firstSeen: string })[] } | null;
  /** Memo for scanToolList by object id (sha), shared across servers. */
  scan?: (tools: McpTool[], id?: string) => SafetyHit[];
  ids?: (string | undefined)[];
}

/** Per-server facts. Undefined when there is no stored tool list and no checked instructions. */
export function descriptionSafety(inp: SafetyInput): DescriptionSafety | undefined {
  const cur = inp.toolHistory[inp.toolHistory.length - 1];
  if (!cur && !inp.instructions) return undefined;
  const scan = inp.scan ?? ((t: McpTool[]) => scanToolList(t));
  const first = new Map<string, string>();
  for (const h of inp.olderHits?.hits ?? []) {
    const k = hitKey(h);
    if (!first.has(k)) first.set(k, inp.olderHits!.date);
  }
  inp.toolHistory.forEach((p, i) => {
    for (const h of scan(p.tools, inp.ids?.[i])) {
      const k = hitKey(h);
      const d = first.get(k);
      if (!d || p.date < d) first.set(k, p.date);
    }
  });
  const toolHits: DescriptionSafetyHit[] = cur
    ? scan(cur.tools, inp.ids?.[inp.toolHistory.length - 1]).map((h) => ({ ...h, firstSeen: first.get(hitKey(h)) ?? cur.date }))
    : [];
  const instrHits: DescriptionSafetyHit[] = (inp.instructions?.hits ?? []).map((h) => ({ ...h, tool: null, where: "instructions" }));
  const all = [...instrHits, ...toolHits];
  return {
    rulesetDate: RULESET_DATE,
    toolsChecked: cur?.date ?? null,
    instructionsChecked: inp.instructions?.date ?? null,
    hitCount: all.length,
    rules: [...new Set(all.map((h) => h.rule))].sort(),
    hits: all.slice(0, DESCRIPTION_SAFETY_MAX_HITS),
  };
}

/** Memoised scanToolList keyed by object sha (tool lists are shared by many runs and servers). */
export function memoScan(): (tools: McpTool[], id?: string) => SafetyHit[] {
  const m = new Map<string, SafetyHit[]>();
  return (tools, id) => {
    if (!id) return scanToolList(tools);
    let v = m.get(id);
    if (!v) { v = scanToolList(tools); m.set(id, v); }
    return v;
  };
}

// ---------------------------------------------------------------------------
// Totals for the daily report ("now" and "new" counts)
// ---------------------------------------------------------------------------

export interface SafetyTotals {
  latestScan: string;
  rulesetDate: string;
  /** Servers with a checked tool list or checked instructions. */
  serversChecked: number;
  serversInstructionsChecked: number;
  /** Servers with at least one hit now. */
  serversWithHits: number;
  /** Servers with at least one hit first seen on latestScan. */
  serversWithNewHits: number;
  /** ... of which the server was already tracked before latestScan (not first scanned today). */
  serversWithNewHitsTracked: number;
  hitsNow: number;
  hitsNew: number;
  /** Per rule: servers hit now / servers with that rule first seen on latestScan. */
  byRule: Record<string, { ruleSet: string; severity: string | null; servers: number; newServers: number; inInstructions: number }>;
  byList: Record<string, { checked: number; withHits: number; withNewHits: number }>;
}

export function safetyTotals(servers: ServerFacts[], latestScan: string): SafetyTotals {
  const t: SafetyTotals = {
    latestScan, rulesetDate: RULESET_DATE, serversChecked: 0, serversInstructionsChecked: 0, serversWithHits: 0,
    serversWithNewHits: 0, serversWithNewHitsTracked: 0, hitsNow: 0, hitsNew: 0, byRule: {}, byList: {},
  };
  for (const s of servers) {
    const d = s.descriptionSafety;
    if (!d) continue;
    const list = (t.byList[s.scanList ?? "cohort"] ??= { checked: 0, withHits: 0, withNewHits: 0 });
    t.serversChecked++; list.checked++;
    if (d.instructionsChecked) t.serversInstructionsChecked++;
    if (!d.hitCount) continue;
    t.serversWithHits++; list.withHits++;
    t.hitsNow += d.hitCount;
    const isNew = (h: DescriptionSafetyHit) => h.firstSeen === latestScan;
    const newHits = d.hits.filter(isNew);
    t.hitsNew += newHits.length;
    if (newHits.length) {
      t.serversWithNewHits++; list.withNewHits++;
      if ((s.trackedSince ?? "") < latestScan) t.serversWithNewHitsTracked++;
    }
    const rules = new Map<string, DescriptionSafetyHit[]>((d.rules ?? []).map((r) => [r, []]));
    for (const h of d.hits) rules.set(h.rule, [...(rules.get(h.rule) ?? []), h]);
    for (const [rule, hs] of rules) {
      const meta = RULE_META.get(rule);
      const r = (t.byRule[rule] ??= { ruleSet: meta?.set ?? "suspicious_text", severity: meta?.severity ?? null, servers: 0, newServers: 0, inInstructions: 0 });
      r.servers++;
      if (hs.some(isNew)) r.newServers++;
      if (hs.some((h) => h.tool === null)) r.inInstructions++;
    }
  }
  t.byRule = Object.fromEntries(Object.entries(t.byRule).sort((a, b) => b[1].servers - a[1].servers || a[0].localeCompare(b[0])));
  return t;
}

export const SAFETY_SECTION = "## Tool-description safety scan";

/** Markdown section for drift-summary.md / the Actions summary. */
export function safetyMarkdown(t: SafetyTotals): string {
  const rows = Object.entries(t.byRule).map(([rule, r]) => `| ${rule} | ${r.ruleSet === "suspicious_text" ? `suspicious-text, ${r.severity}` : "instruction-like"} | ${r.servers} | ${r.newServers} | ${r.inInstructions} |`);
  return [
    SAFETY_SECTION,
    "",
    `check_tool_description rules (rule set ${t.rulesetDate}, medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list, and on the initialize instructions. Latest scan ${t.latestScan}. No extra requests: only what the scan already fetched. Signals, not accusations.`,
    "",
    `Now: ${t.serversWithHits} of ${t.serversChecked} checked servers have at least one hit (${t.hitsNow} hits). New (first seen ${t.latestScan}): ${t.serversWithNewHits} servers (${t.serversWithNewHitsTracked} of them tracked before today), ${t.hitsNew} hits. Instructions checked on ${t.serversInstructionsChecked} servers.`,
    "",
    ...Object.entries(t.byList).map(([l, v]) => `- ${l === "cohort" ? "Daily cohort" : "Registry-wide list"}: ${v.withHits} of ${v.checked} servers with hits, ${v.withNewHits} with new hits`),
    "",
    "| rule | kind | servers now | new | in instructions |",
    "|---|---|---:|---:|---:|",
    ...(rows.length ? rows : ["| (none) | | 0 | 0 | 0 |"]),
    "",
  ].join("\n");
}

/** Replace (or append) the safety section in an existing markdown report. */
export function withSafetySection(md: string, section: string): string {
  const i = md.indexOf(SAFETY_SECTION);
  if (i < 0) return `${md.replace(/\s*$/, "")}\n\n${section}`;
  const rest = md.slice(i + SAFETY_SECTION.length);
  const next = rest.search(/\n## /);
  return `${md.slice(0, i)}${section}${next >= 0 ? rest.slice(next + 1) : ""}`;
}
