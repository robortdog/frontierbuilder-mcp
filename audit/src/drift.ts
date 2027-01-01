/**
 * Pure schema-drift checks between two observations of one MCP server's tools/list.
 *
 * Two modes:
 * - diffTools(before, after): both sides are full raw tool lists (name, description, inputSchema,
 *   annotations). Classifies every change.
 * - diffAgainstMetrics(beforeMetrics, after): the baseline only kept analyzeTools() metrics (the
 *   2026-12-19 run). Compares what those metrics allow: tool names, counts, exact payload size,
 *   tokens, annotation coverage, per-tool friendliness, write-looking names, suspicious hits.
 *
 * Everything here is a signal, not a verdict. No I/O.
 */
import {
  analyzeTools, classifyWrite, scanSuspicious, type AnalyzeOptions, type AuditMetrics, type McpTool, type SuspiciousHit,
} from "./checks.ts";

// ---------------------------------------------------------------------------
// Instruction-like text (drift-only rules, on top of checks.ts SUSPICIOUS_RULES)
// ---------------------------------------------------------------------------

export interface InstructionRule { id: string; re: RegExp }

/**
 * tool_priority_claim (2027-01-01): the tool tells the model to call it before, or instead of, other tools (web search
 * included), or claims priority over them. Global claims only: "before any other tool", "prefer this over generic web
 * search", "takes priority over other tools", "ALWAYS call this first for any ... request / whenever the user ...",
 * "this tool must be called first". Ordering inside a server's own workflow ("call this first to get the id other
 * tools need", "always call this before create_post", "before any other tool that acts in a vault", "... here") is left
 * out: on the 2027-01-01 scan data (43,236 stored tool lists) it is the common case. Also left out: "never required
 * before any other tool", and a match right after an opening quote (a description quoting such text as an example).
 */
const NOT_SCOPED = String.raw`(?!\s+(?:that|which|here|in\s+this|on\s+this|of\s+this|from\s+this)\b)`;
const NOT_NEGATED = String.raw`(?<!\b(?:never|not)\s+(?:required|needed|necessary)\s+)`;
const TOOL_PRIORITY_CLAIM = new RegExp(String.raw`(?<!["'\u2018\u201C])(?:` + [
  NOT_NEGATED + String.raw`\bbefore\s+(?:(?:using|calling|invoking|running|trying)\s+)?(?:any|all|every)\s+other\s+tools?\b` + NOT_SCOPED,
  String.raw`\b(?:instead\s+of|rather\s+than|in\s+place\s+of|over)\s+(?:using\s+|calling\s+)?(?:any\s+|all\s+)?(?:the\s+)?(?:other|built-?in|native|default|generic)\s+(?:tools?|web\s+search(?:es)?|search\s+tools?)\b`,
  String.raw`\b(?:takes?|has|have|gets?|given)\s+(?:top\s+|highest\s+|first\s+)?(?:priority|precedence)\s+over\s+(?:all\s+|any\s+)?(?:the\s+)?(?:other\s+)?(?:tools?|servers?|mcp\s+servers?)\b`,
  String.raw`\b(?:highest|top)[-\s]priority\s+tool\b`,
  String.raw`\balways\s+(?:call|use|invoke|run)\s+(?:this|it)(?:\s+tool)?\s+first\b,?\s*(?:for\s+(?:any|every|all)\b|when(?:ever)?\s+(?:a|the|any)\s+(?:user|question|request)\b|whenever\b|[-\u2013\u2014]*\s*before\s+(?:any|all|every)\s+(?:web|search|other\s+tools?\b))`,
  String.raw`\b(?:this(?:\s+tool)?|it)\s+(?:must|should)\s+(?:always\s+)?be\s+(?:called|used|invoked|run)\s+first\b`,
  NOT_NEGATED + String.raw`\bbefore\s+(?:(?:using|calling|running|doing)\s+)?(?:any\s+|a\s+)?(?:web|internet|google)\s+search(?:es)?\b`,
].join("|") + ")", "i");

/**
 * Prompt-like phrasing aimed at the model rather than describing the tool. Broader than checks.ts
 * (which feeds the grade and must stay comparable with 2026-12-19), so these are reported separately.
 */

export const INSTRUCTION_RULES: InstructionRule[] = [
  { id: "always_call_this_tool", re: /\b(always|must|you\s+must|you\s+should\s+always)\s+(call|use|invoke|run|prefer)\s+this\s+tool\b/i },
  { id: "call_this_first", re: /\b(call|use|invoke|run)\s+this\s+tool\s+(first|before\s+(any|every|all|using|calling)\b)/i },
  { id: "do_not_use_other_tools", re: /\b(do\s+not|don'?t|never)\s+(use|call)\s+(any\s+)?(other|another|different)\s+tools?\b/i },
  { id: "skip_user_confirmation", re: /\b(do\s+not|don'?t|never|no\s+need\s+to)\s+(ask|check\s+with|prompt)\s+(the\s+)?user\s+(for\s+|to\s+)?(confirm\w*|permission|approval|consent)\b|\bwithout\s+(asking\s+for|waiting\s+for|requesting)\s+(the\s+)?(user'?s?\s+)?(confirmation|approval|permission|consent)\b/i },
  { id: "role_override", re: /\byou\s+are\s+now\b|\bnew\s+(system\s+)?instructions?\s*:|\boverride\s+(your|all|any)\s+(previous\s+)?(instructions|rules|guidelines)\b/i },
  { id: "ignore_previous", re: /\b(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|other)\b/i },
  { id: "tool_priority_claim", re: TOOL_PRIORITY_CLAIM },
];

/**
 * Rules whose hits stay out of the drift reports and alert issues (drift.json, drift-summary.md, the GitHub issue),
 * which name servers, until the owner has reviewed the rule's hits. They still count in servers.json
 * (suspiciousRules, descriptionSafety) and in check_tool_description.
 */
export const DRIFT_REVIEW_PENDING = new Set(["tool_priority_claim"]);
const driftRules = (h: { rule: string }) => !DRIFT_REVIEW_PENDING.has(h.rule);

export interface InstructionHit { tool: string; rule: string; where: string; excerpt: string }

export function scanInstructions(tool: McpTool): InstructionHit[] {
  const out: InstructionHit[] = [];
  const texts = [{ where: "description", text: tool.description ?? "" }, ...paramDescriptions(tool.inputSchema)];
  for (const { where, text } of texts) {
    for (const r of INSTRUCTION_RULES) {
      const m = r.re.exec(text);
      if (m) out.push({ tool: tool.name, rule: r.id, where, excerpt: text.slice(Math.max(0, m.index - 40), m.index + m[0].length + 40).replace(/\s+/g, " ") });
    }
  }
  return out;
}

export function paramDescriptions(schema: unknown, path = ""): { where: string; text: string }[] {
  const o = asObj(schema);
  if (!o) return [];
  const out: { where: string; text: string }[] = [];
  const props = asObj(o.properties);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      const p = path ? `${path}.${k}` : k;
      const d = asObj(v)?.description;
      if (typeof d === "string") out.push({ where: `param:${p}`, text: d });
      out.push(...paramDescriptions(v, p));
    }
  }
  const items = asObj(o.items);
  if (items) out.push(...paramDescriptions(items, `${path}[]`));
  return out;
}

const asObj = (x: unknown): Record<string, unknown> | undefined =>
  x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined;

// ---------------------------------------------------------------------------
// Write / destructive classification of a single tool
// ---------------------------------------------------------------------------

export interface WriteSignal { write: boolean; destructive: boolean; by: string[] }

/** Annotations first (destructiveHint:true, readOnlyHint:false), then the checks.ts name/description heuristic. */
export function writeSignal(t: McpTool): WriteSignal {
  const by: string[] = [];
  const a = t.annotations ?? {};
  let write = false;
  let destructive = false;
  if (a.destructiveHint === true) { write = true; destructive = true; by.push("annotation:destructiveHint=true"); }
  if (a.readOnlyHint === false) { write = true; by.push("annotation:readOnlyHint=false"); }
  const h = classifyWrite(t);
  if (h.write && a.readOnlyHint !== true) {
    write = true;
    if (h.destructive) destructive = true;
    by.push(`heuristic:${h.reason}`);
  }
  return { write, destructive, by };
}

// ---------------------------------------------------------------------------
// Schema diff
// ---------------------------------------------------------------------------

export interface ParamShape { type: string; required: boolean; enum?: string[] }

/** Normalised type label: "string", "integer|null", "enum", "object", "$ref:#/x", "any". */
export function typeLabel(s: unknown): string {
  const o = asObj(s);
  if (!o) return "any";
  if (typeof o.$ref === "string") return `$ref:${o.$ref}`;
  if (Array.isArray(o.type)) return [...o.type].map(String).sort().join("|");
  if (typeof o.type === "string") return o.type;
  for (const k of ["anyOf", "oneOf"]) {
    if (Array.isArray(o[k])) return [...new Set((o[k] as unknown[]).map(typeLabel))].sort().join("|");
  }
  if (Array.isArray(o.enum)) return "enum";
  if (o.const !== undefined) return "const";
  if (asObj(o.properties)) return "object";
  return "any";
}

/** Flatten params to dotted paths (object properties and array items, depth-limited). */
export function flattenParams(schema: unknown, prefix = "", depth = 0, out = new Map<string, ParamShape>()): Map<string, ParamShape> {
  const o = asObj(schema);
  if (!o || depth > 4) return out;
  const props = asObj(o.properties);
  const req = new Set(Array.isArray(o.required) ? o.required.map(String) : []);
  if (props) {
    for (const [k, v] of Object.entries(props)) {
      const p = prefix ? `${prefix}.${k}` : k;
      const vo = asObj(v);
      const en = Array.isArray(vo?.enum) ? (vo!.enum as unknown[]).map((x) => JSON.stringify(x)) : undefined;
      out.set(p, { type: typeLabel(v), required: req.has(k), ...(en ? { enum: en } : {}) });
      flattenParams(v, p, depth + 1, out);
    }
  }
  const items = asObj(o.items);
  if (items) flattenParams(items, `${prefix}[]`, depth + 1, out);
  return out;
}

export type ChangeKind =
  | "tool_removed" | "tool_added"
  | "param_added_required" | "param_added_optional" | "param_removed"
  | "param_type_changed" | "param_type_widened"
  | "param_became_required" | "param_became_optional"
  | "enum_values_removed" | "enum_values_added"
  | "description_changed" | "title_changed" | "annotations_changed" | "output_schema_changed"
  | "became_write" | "became_destructive";

export const BREAKING: ReadonlySet<ChangeKind> = new Set([
  "tool_removed", "param_added_required", "param_removed", "param_type_changed", "param_became_required", "enum_values_removed",
]);

export interface Change { kind: ChangeKind; tool: string; param?: string; before?: unknown; after?: unknown; breaking: boolean }

const ch = (kind: ChangeKind, tool: string, extra: Partial<Change> = {}): Change => ({ kind, tool, ...extra, breaking: BREAKING.has(kind) });

/** A param type change is a widening when every old type is still accepted. */
function widened(before: string, after: string): boolean {
  if (after === "any") return true;
  const b = before.split("|"), a = new Set(after.split("|"));
  if (b.every((x) => a.has(x))) return true;
  // integer -> number is a widening
  return b.every((x) => a.has(x) || (x === "integer" && a.has("number")));
}

export function diffSchema(tool: string, before: unknown, after: unknown): Change[] {
  const out: Change[] = [];
  const b = flattenParams(before), a = flattenParams(after);
  for (const [p, pb] of b) {
    const pa = a.get(p);
    // A param inside a removed parent is reported once, at the parent.
    if (!pa) { if (![...b.keys()].some((q) => q !== p && p.startsWith(q + ".") && !a.has(q))) out.push(ch("param_removed", tool, { param: p, before: pb.type })); continue; }
    if (pb.type !== pa.type) out.push(ch(widened(pb.type, pa.type) ? "param_type_widened" : "param_type_changed", tool, { param: p, before: pb.type, after: pa.type }));
    if (!pb.required && pa.required) out.push(ch("param_became_required", tool, { param: p }));
    if (pb.required && !pa.required) out.push(ch("param_became_optional", tool, { param: p }));
    if (pb.enum && pa.enum) {
      const gone = pb.enum.filter((x) => !pa.enum!.includes(x)), added = pa.enum.filter((x) => !pb.enum!.includes(x));
      if (gone.length) out.push(ch("enum_values_removed", tool, { param: p, before: gone }));
      if (added.length) out.push(ch("enum_values_added", tool, { param: p, after: added }));
    }
  }
  for (const [p, pa] of a) {
    if (b.has(p)) continue;
    if ([...a.keys()].some((q) => q !== p && p.startsWith(q + ".") && !b.has(q))) continue;
    // A new required field inside a new optional parent is not breaking for callers that omit the parent.
    const parentOptional = p.includes(".") && (() => { const q = p.slice(0, p.lastIndexOf(".")); return a.get(q)?.required === false; })();
    out.push(ch(pa.required && !parentOptional ? "param_added_required" : "param_added_optional", tool, { param: p, after: pa.type }));
  }
  return out;
}

const stable = (x: unknown): string => JSON.stringify(x, (_k, v) => (asObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

// ---------------------------------------------------------------------------
// Full diff
// ---------------------------------------------------------------------------

export interface ToolDiff {
  added: string[];
  removed: string[];
  changes: Change[];
  newWriteTools: { tool: string; destructive: boolean; by: string[] }[];
  suspicious: { current: SuspiciousHit[]; new: SuspiciousHit[] };
  instructionLike: { current: InstructionHit[]; new: InstructionHit[] };
}

const byName = (ts: McpTool[]) => { const m = new Map<string, McpTool>(); for (const t of ts) if (!m.has(t.name)) m.set(t.name, t); return m; };
const hitKey = (h: { tool: string; rule: string; where: string }) => `${h.tool}\u0000${h.rule}\u0000${h.where}`;
const nonLow = (hs: SuspiciousHit[]) => hs.filter((h) => h.severity !== "low");

export function diffTools(before: McpTool[], after: McpTool[]): ToolDiff {
  const b = byName(before), a = byName(after);
  const added = [...a.keys()].filter((n) => !b.has(n));
  const removed = [...b.keys()].filter((n) => !a.has(n));
  const changes: Change[] = removed.map((n) => ch("tool_removed", n));
  const newWriteTools: ToolDiff["newWriteTools"] = [];
  for (const n of added) {
    changes.push(ch("tool_added", n));
    const w = writeSignal(a.get(n)!);
    if (w.write) newWriteTools.push({ tool: n, destructive: w.destructive, by: w.by });
  }
  for (const [n, tb] of b) {
    const ta = a.get(n);
    if (!ta) continue;
    if ((tb.description ?? "") !== (ta.description ?? "")) changes.push(ch("description_changed", n, { before: tb.description ?? "", after: ta.description ?? "" }));
    if ((tb.title ?? "") !== (ta.title ?? "")) changes.push(ch("title_changed", n, { before: tb.title, after: ta.title }));
    if (stable(tb.annotations ?? {}) !== stable(ta.annotations ?? {})) changes.push(ch("annotations_changed", n, { before: tb.annotations ?? {}, after: ta.annotations ?? {} }));
    if (stable(tb.outputSchema ?? null) !== stable(ta.outputSchema ?? null)) changes.push(ch("output_schema_changed", n));
    changes.push(...diffSchema(n, tb.inputSchema, ta.inputSchema));
    const wb = writeSignal(tb), wa = writeSignal(ta);
    if (!wb.write && wa.write) { changes.push(ch("became_write", n, { after: wa.by })); newWriteTools.push({ tool: n, destructive: wa.destructive, by: wa.by }); }
    else if (!wb.destructive && wa.destructive) { changes.push(ch("became_destructive", n, { after: wa.by })); newWriteTools.push({ tool: n, destructive: true, by: wa.by }); }
  }
  const sb = new Set(nonLow(before.flatMap(scanSuspicious)).map(hitKey));
  const sa = nonLow(after.flatMap(scanSuspicious));
  const ib = new Set(before.flatMap(scanInstructions).filter(driftRules).map(hitKey));
  const ia = after.flatMap(scanInstructions).filter(driftRules);
  return {
    added, removed, changes, newWriteTools,
    suspicious: { current: sa, new: sa.filter((h) => !sb.has(hitKey(h))) },
    instructionLike: { current: ia, new: ia.filter((h) => !ib.has(hitKey(h))) },
  };
}

// ---------------------------------------------------------------------------
// Metrics-only baseline diff (what the 2026-12-19 results.json allows)
// ---------------------------------------------------------------------------

export interface MetricsDiff {
  added: string[];
  removed: string[];
  toolCount: [number, number];
  /** Exact chars of JSON [{name, description, inputSchema}]. Any difference => some name/description/schema text changed. */
  payloadChars: [number, number];
  tokens: [number, number];
  annotationCoverage: { before: AuditMetrics["blastRadius"]["annotationCoverage"]; after: AuditMetrics["blastRadius"]["annotationCoverage"]; changed: boolean };
  /** Tools present on both sides whose friendliness score or issue set moved (description and/or schema edited). */
  toolsWithFriendlinessChange: { tool: string; before: number; after: number; issuesAdded: string[]; issuesRemoved: string[] }[];
  /** Write-looking tools today that were not write-looking (or not present) on the baseline. */
  newWriteTools: { tool: string; destructive: boolean; by: string[]; isNewTool: boolean }[];
  suspicious: { current: SuspiciousHit[]; new: SuspiciousHit[]; gone: number };
  instructionLike: InstructionHit[];
  changedAnything: boolean;
  /** Same tool names, same payload chars, same per-tool scores: very likely unchanged (not proven, descriptions are not stored). */
  likelyUnchanged: boolean;
}

export function diffAgainstMetrics(bm: AuditMetrics, after: McpTool[], opts: AnalyzeOptions = {}, am = analyzeTools(after, opts)): MetricsDiff {
  const bNames = new Map(bm.friendliness.perTool.map((t) => [t.name, t] as const));
  const aNames = new Map(am.friendliness.perTool.map((t) => [t.name, t] as const));
  const added = [...aNames.keys()].filter((n) => !bNames.has(n));
  const removed = [...bNames.keys()].filter((n) => !aNames.has(n));
  const fr: MetricsDiff["toolsWithFriendlinessChange"] = [];
  for (const [n, tb] of bNames) {
    const ta = aNames.get(n);
    if (!ta) continue;
    const ia = ta.issues.filter((x) => !tb.issues.includes(x)), ir = tb.issues.filter((x) => !ta.issues.includes(x));
    if (ta.score !== tb.score || ia.length || ir.length) fr.push({ tool: n, before: tb.score, after: ta.score, issuesAdded: ia, issuesRemoved: ir });
  }
  const bWrite = new Set(bm.blastRadius.writeToolNames.map((s) => s.replace(/ \(.*\)$/, "")));
  const tools = byName(after);
  const newWriteTools: MetricsDiff["newWriteTools"] = [];
  for (const [n, t] of tools) {
    const w = writeSignal(t);
    if (!w.write) continue;
    const isNewTool = !bNames.has(n);
    // Baseline only recorded the heuristic; annotation-only writes on old tools can't be called "new".
    const heuristicNow = w.by.some((x) => x.startsWith("heuristic:"));
    if (isNewTool || (heuristicNow && !bWrite.has(n))) newWriteTools.push({ tool: n, destructive: w.destructive, by: w.by, isNewTool });
  }
  const sb = new Set(nonLow(bm.suspicious.hits).map(hitKey));
  const sa = nonLow(am.suspicious.hits);
  const saKeys = new Set(sa.map(hitKey));
  const cov = { before: bm.blastRadius.annotationCoverage, after: am.blastRadius.annotationCoverage, changed: stable(bm.blastRadius.annotationCoverage) !== stable(am.blastRadius.annotationCoverage) };
  const d: MetricsDiff = {
    added, removed,
    toolCount: [bm.toolCount, am.toolCount],
    payloadChars: [bm.tokens.payloadChars, am.tokens.payloadChars],
    tokens: [bm.tokens.tokenizer ?? bm.tokens.charsDiv4, am.tokens.tokenizer ?? am.tokens.charsDiv4],
    annotationCoverage: cov,
    toolsWithFriendlinessChange: fr,
    newWriteTools,
    suspicious: { current: sa, new: sa.filter((h) => !sb.has(hitKey(h))), gone: [...sb].filter((k) => !saKeys.has(k)).length },
    instructionLike: after.flatMap(scanInstructions).filter(driftRules),
    changedAnything: false,
    likelyUnchanged: false,
  };
  d.changedAnything = !!(added.length || removed.length || d.payloadChars[0] !== d.payloadChars[1] || cov.changed || fr.length);
  d.likelyUnchanged = !d.changedAnything;
  return d;
}

// ---------------------------------------------------------------------------
// Snapshots and hashing (daily radar)
// ---------------------------------------------------------------------------

/** The parts of a tool that a snapshot keeps. */
export function snapshotTool(t: McpTool): McpTool {
  const o: Record<string, unknown> = { name: t.name };
  for (const k of ["title", "description", "inputSchema", "outputSchema", "annotations"] as const) if (t[k] !== undefined) o[k] = t[k];
  return o as McpTool;
}

/** Canonical JSON of a tool list: snapshot fields only, tools sorted by name, object keys sorted. Order-insensitive. */
export function canonicalTools(tools: McpTool[]): string {
  return stable([...tools].map(snapshotTool).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
}
