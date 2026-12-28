/**
 * Pure audit checks over an MCP `tools/list` result.
 *
 * No I/O, no Node APIs: this module is meant to be reused later inside the
 * Worker as an `audit_mcp` tool. The tokenizer is injected so the caller can
 * choose a real BPE tokenizer (CLI) or fall back to chars/4 (anywhere).
 */

export interface ToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
  [k: string]: unknown;
}

export interface McpTool {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  annotations?: ToolAnnotations;
  [k: string]: unknown;
}

export type TokenCounter = (text: string) => number;

export interface AnalyzeOptions {
  /** Real tokenizer; if omitted only chars/4 is reported. */
  countTokens?: TokenCounter;
  /** Label for the tokenizer, written into the output. */
  tokenizerName?: string;
}

// ---------------------------------------------------------------------------
// 1. Blast radius
// ---------------------------------------------------------------------------

/** First-token verbs that make a tool read-only-looking regardless of later tokens. */
export const READ_VERBS = new Set([
  "get", "list", "search", "fetch", "read", "find", "query", "describe", "lookup", "look",
  "check", "view", "show", "retrieve", "count", "validate", "analyze", "analyse", "explain",
  "inspect", "browse", "preview", "estimate", "calculate", "compute", "compare", "resolve",
  "summarize", "status", "info", "download", "export", "load", "scan", "discover", "explore",
  "recommend", "suggest", "lint", "test", "verify", "watch", "poll", "ping", "health",
  // Produce content for the caller without side effects (spot check 2026-12-20: build_swap_tx,
  // draft_*, generate_* marked readOnlyHint:true were correct).
  "build", "draft", "generate", "parse", "match", "render", "convert", "format", "simulate", "quote", "plan",
]);

/** Verbs that suggest a side effect. `destructive` ones are a subset with irreversible/costly effects. */
export const DESTRUCTIVE_VERBS = new Set([
  "delete", "remove", "destroy", "drop", "purge", "wipe", "trash", "erase", "kill", "terminate",
  "revoke", "transfer", "pay", "withdraw", "refund", "charge",
  "overwrite", "cancel", "reset", "uninstall", "shutdown", "truncate", "unpublish", "ban",
  "disable", "deactivate", "send", "swap", "broadcast", "sell", "buy", "purchase",
]);

/**
 * "Execute something" verbs. Counted as write-looking (they can do anything), but kept out of the
 * destructive subset, and `readOnlyHint: true` on them is not flagged: `run_forecast` marked
 * read-only is usually accurate, so the hint is the better signal than our name heuristic.
 */
export const EXEC_VERBS = new Set(["run", "exec", "execute", "eval", "invoke", "trigger"]);

/**
 * Code execution: a run/execute/eval/evaluate token next to a code noun in the name ("run_code_unsafe",
 * "execute_python", "js_eval"), or a description that opens with running/evaluating code ("Evaluate JavaScript
 * expression on page", "Executes arbitrary Python"). Classed exec even when the verb alone is not an exec verb:
 * Deep Test #001 found browser_evaluate (runs JavaScript in the page) missed because "evaluate" is not in EXEC_VERBS.
 * SQL is left out on purpose: "Run a read-only SQL SELECT" is common and is not arbitrary code.
 */
const CODE_EXEC_VERBS = new Set([...EXEC_VERBS, "evaluate"]);
const CODE_NOUNS = new Set(["code", "script", "snippet", "javascript", "js", "typescript", "ts", "python", "py", "shell", "bash", "powershell", "repl"]);
const CODE_EXEC_DESC_RE =
  /^\s*(?:this tool\s+|tool to\s+|use this to\s+)?(run|runs|execute|executes|eval|evaluate|evaluates)\s+(?:(?:an?|the|any|arbitrary|custom|raw|given|provided|your|some|playwright|node(?:\.js)?|in-page)\s+){0,3}(javascript|js|typescript|python|shell|bash|powershell|code|scripts?|snippets?)\b/i;

export function isCodeExec(tool: Pick<McpTool, "name" | "description">, tokens: string[] = tokenizeName(tool.name)): string | null {
  const verb = tokens.find((t) => CODE_EXEC_VERBS.has(t));
  if (verb && tokens.some((t) => CODE_NOUNS.has(t))) return `name:${verb}`;
  const m = CODE_EXEC_DESC_RE.exec(tool.description ?? "");
  if (m) return `description:${m[1].toLowerCase().replace(/s$/, "")} ${m[2].toLowerCase()}`;
  return null;
}

/**
 * "drop" is destructive for tables and databases, not for drag-and-drop (Deep Test #001: Playwright's browser_drop
 * "Drop files or MIME-typed data onto an element" was counted delete-type).
 */
const DRAG_DROP_RE = /\b(drag|dragged|dragging|drop\s*zone|dropzone|onto\s+(an?\s+|the\s+)?(element|page|target|area|canvas|node))\b/i;
export function isDragDrop(tool: Pick<McpTool, "name" | "description">, tokens: string[] = tokenizeName(tool.name)): boolean {
  return tokens.includes("drop") && (tokens.includes("drag") || tokens.includes("dnd") || DRAG_DROP_RE.test(tool.description ?? ""));
}

export const WRITE_VERBS = new Set([
  ...DESTRUCTIVE_VERBS,
  ...EXEC_VERBS,
  "write", "create", "update", "edit", "modify", "set", "put", "patch", "insert", "upsert",
  "post", "publish", "deploy", "move", "rename", "upload", "archive", "grant", "invite",
  "approve", "merge", "push", "commit", "book", "order", "submit", "reply", "forward",
  "restart", "install", "add", "assign", "close", "schedule", "start", "stop", "mint", "sign",
  "save", "store", "append", "replace", "apply", "enable", "register",
  "subscribe", "unsubscribe", "follow", "unfollow", "like", "comment", "share", "tag", "label",
  "mark", "complete", "reject", "accept", "import", "sync",
  "email", "sms", "tweet", "notify", "message", "dm", "rollback", "restore", "clone",
  "fork", "reserve", "checkout", "redeem", "claim", "stake", "unstake", "bridge", "deposit",
]);

/** Description openers ("Creates a …", "Delete the …") that indicate a write. */
const WRITE_DESC_RE =
  /^\s*(?:this tool\s+|tool to\s+|use this to\s+)?(creates?|deletes?|removes?|updates?|sends?|writes?|posts?|publish(?:es)?|executes?|runs?|transfers?|pays?|modif(?:y|ies)|edits?|uploads?|cancels?|submits?|inserts?|overwrites?|destroys?|purges?|deploys?|places?\s+an?\s+order|books?|charges?|refunds?|moves?|renames?|archives?|adds?|sets?)\b/i;

/** Split snake_case / kebab-case / camelCase / dotted names into lowercase tokens. */
export function tokenizeName(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
}

export interface WriteClassification {
  write: boolean;
  destructive: boolean;
  /** Leading verb is an exec verb (run/execute/eval/...). */
  exec: boolean;
  /** "name:<verb>" | "description:<verb>" | null */
  reason: string | null;
}

export function classifyWrite(tool: Pick<McpTool, "name" | "description">): WriteClassification {
  const tokens = tokenizeName(tool.name);
  const dragDrop = isDragDrop(tool, tokens);
  // Names are often namespaced ("github_create_issue"); skip a leading
  // namespace token only when the second token is itself a verb.
  let verbIdx = 0;
  if (tokens.length > 1 && !READ_VERBS.has(tokens[0]) && !WRITE_VERBS.has(tokens[0])) {
    if (READ_VERBS.has(tokens[1]) || WRITE_VERBS.has(tokens[1])) verbIdx = 1;
  }
  const lead = tokens[verbIdx];
  // Code execution wins over every other rule; a leading exec verb keeps its usual "name:<verb>" reason below.
  const codeExec = lead && EXEC_VERBS.has(lead) ? null : isCodeExec(tool, tokens);
  if (codeExec) return { write: true, destructive: false, exec: true, reason: codeExec };
  // A trailing read verb wins ("company_register_search", "database_schedule_get").
  if (tokens.length > 1 && READ_VERBS.has(tokens[tokens.length - 1])) return { write: false, destructive: false, exec: false, reason: null };
  const none: WriteClassification = { write: false, destructive: false, exec: false, reason: null };
  if (lead && READ_VERBS.has(lead)) return none;
  if (lead && WRITE_VERBS.has(lead)) {
    const destructive = DESTRUCTIVE_VERBS.has(lead) && !(lead === "drop" && dragDrop);
    return { write: true, destructive, exec: EXEC_VERBS.has(lead), reason: `name:${lead}` };
  }
  // A strong destructive verb anywhere in the name still counts (e.g. "issue_delete").
  const anyDestructive = tokens.find((t) => DESTRUCTIVE_VERBS.has(t) && t !== "send" && !(t === "drop" && dragDrop));
  if (anyDestructive) return { write: true, destructive: true, exec: false, reason: `name:${anyDestructive}` };
  const anyWrite = tokens.find((t) =>
    ["create", "update", "delete", "remove", "write", "upsert", "insert", "edit", "modify", "upload", "publish", "deploy"].includes(t),
  );
  if (anyWrite) return { write: true, destructive: false, exec: false, reason: `name:${anyWrite}` };
  const m = WRITE_DESC_RE.exec(tool.description ?? "");
  if (m) {
    const verb = m[1].toLowerCase().replace(/(?:es|s)$/, "").split(/\s+/)[0];
    const destructive = [...DESTRUCTIVE_VERBS].some((d) => verb.startsWith(d)) && !(verb.startsWith("drop") && dragDrop);
    const exec = verb === "run" || verb.startsWith("execut");
    return { write: true, destructive, exec, reason: `description:${verb}` };
  }
  return none;
}

// ---------------------------------------------------------------------------
// 2. Token overhead
// ---------------------------------------------------------------------------

/** The part of each tool a client injects into the model context. */
export function injectedPayload(tools: McpTool[]): string {
  return JSON.stringify(
    tools.map((t) => ({ name: t.name, description: t.description ?? "", inputSchema: t.inputSchema ?? {} })),
  );
}

export const charsPer4: TokenCounter = (s) => Math.ceil(s.length / 4);

// ---------------------------------------------------------------------------
// 3. LLM-friendliness
// ---------------------------------------------------------------------------

/**
 * Per-tool score weights (sum = 100). Server score = mean of tool scores.
 * - descPresent: description has >= 20 chars (half credit for 1-19 chars)
 * - descLength: description length in the useful band 60..1500 chars
 * - whenToUse: description says when/why to use it (regex below)
 * - requiredDeclared: schema has `required`, or no params, or every param states it is optional
 *   (description says optional/required/defaults to, or has `default`); half credit otherwise, and half credit
 *   when a param is listed in `required` but also has a `default` (contradictory: Deep Test #001 found three
 *   Playwright MCP tools like this, and omitting the "required" field works)
 * - paramDescriptions: fraction of params with a description
 * - paramConstraints: fraction of params with enum/examples/default/const/format/pattern/ranges,
 *   or an "e.g." / "example" in the param description
 */
export const FRIENDLINESS_WEIGHTS = {
  descPresent: 25,
  descLength: 10,
  whenToUse: 15,
  requiredDeclared: 15,
  paramDescriptions: 20,
  paramConstraints: 15,
} as const;

export const WHEN_TO_USE_RE =
  /\b(use (this|it|when|for|to|if|before|after)|when (you|the user|a user|to|asked|needed)|should be (used|called)|useful (for|when)|call (this|it|when|before|after)|helps? (you|to)|ideal for|intended for|answers?:|(read|call) `?\w+`? first|for (questions|requests) (about|like|on)|use[sd]? (for|to)|in order to|for example|e\.g\.|returns?\b|before (using|calling|choosing))/i;

const CONSTRAINT_KEYS = [
  "enum", "examples", "example", "default", "const", "format", "pattern", "minimum", "maximum",
  "exclusiveMinimum", "exclusiveMaximum", "minLength", "maxLength", "minItems", "maxItems",
];
const EXAMPLE_IN_DESC_RE = /\b(e\.g\.|eg\.|example|for instance|such as|like ["'`])|["'`][^"'`]{1,40}["'`]|\b(one of|between \d|\d+\s*-\s*\d+|ISO ?8601|YYYY)/i;

export interface ParamInfo {
  name: string;
  hasDescription: boolean;
  hasConstraint: boolean;
  /** Description or a `default` states whether the param is optional/required. */
  statesOptionality: boolean;
}

function asObj(x: unknown): Record<string, unknown> | undefined {
  return x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined;
}

/** Top-level params of an inputSchema (resolves a single anyOf/oneOf/allOf branch shallowly). */
export function listParams(schema: Record<string, unknown> | undefined): { params: ParamInfo[]; hasRequired: boolean; requiredWithDefault: string[] } {
  const s = asObj(schema) ?? {};
  const props = asObj(s.properties) ?? {};
  const params: ParamInfo[] = Object.entries(props).map(([name, raw]) => {
    const p = asObj(raw) ?? {};
    const branches = [p, ...(["anyOf", "oneOf", "allOf"] as const).flatMap((k) =>
      Array.isArray(p[k]) ? (p[k] as unknown[]).map(asObj).filter((x): x is Record<string, unknown> => !!x) : [],
    )];
    const desc = branches.map((b) => (typeof b.description === "string" ? b.description : "")).join(" ").trim();
    const items = asObj(p.items);
    const hasConstraint =
      branches.some((b) => CONSTRAINT_KEYS.some((k) => k in b)) ||
      (!!items && CONSTRAINT_KEYS.some((k) => k in items)) ||
      p.type === "boolean" ||
      EXAMPLE_IN_DESC_RE.test(desc);
    const statesOptionality = branches.some((b) => "default" in b) || /\b(optional|required|defaults? to)\b/i.test(desc);
    return { name, hasDescription: desc.length > 0, hasConstraint, statesOptionality };
  });
  const required = Array.isArray(s.required) ? s.required.filter((x): x is string => typeof x === "string") : [];
  const requiredWithDefault = required.filter((name) => {
    const p = asObj(props[name]);
    return !!p && "default" in p;
  });
  return { params, hasRequired: Array.isArray(s.required), requiredWithDefault };
}

export interface ToolFriendliness {
  score: number;
  descLength: number;
  saysWhenToUse: boolean;
  paramCount: number;
  requiredDeclared: boolean;
  paramDescCoverage: number;
  paramConstraintCoverage: number;
  issues: string[];
}

export function scoreTool(tool: McpTool): ToolFriendliness {
  const W = FRIENDLINESS_WEIGHTS;
  const desc = (tool.description ?? "").trim();
  const { params, hasRequired, requiredWithDefault } = listParams(tool.inputSchema);
  const issues: string[] = [];
  let score = 0;

  if (desc.length >= 20) score += W.descPresent;
  else if (desc.length > 0) { score += W.descPresent / 2; issues.push("short_description"); }
  else issues.push("missing_description");

  if (desc.length >= 60 && desc.length <= 1500) score += W.descLength;
  else if (desc.length > 1500) issues.push("overlong_description");

  const saysWhenToUse = WHEN_TO_USE_RE.test(desc);
  if (saysWhenToUse) score += W.whenToUse;
  else issues.push("no_when_to_use");

  // No `required` array is legitimate when every param is optional, so give full
  // credit if each param says so (description or default); otherwise half credit.
  const requiredDeclared = params.length === 0 || hasRequired || params.every((p) => p.statesOptionality);
  if (!requiredDeclared) { score += W.requiredDeclared / 2; issues.push("required_not_declared"); }
  else if (requiredWithDefault.length) { score += W.requiredDeclared / 2; issues.push("required_param_has_default"); }
  else score += W.requiredDeclared;

  const descCov = params.length ? params.filter((p) => p.hasDescription).length / params.length : 1;
  const consCov = params.length ? params.filter((p) => p.hasConstraint).length / params.length : 1;
  score += W.paramDescriptions * descCov + W.paramConstraints * consCov;
  if (descCov < 1) issues.push("param_missing_description");
  if (consCov < 0.5) issues.push("params_lack_examples_or_constraints");

  return {
    score: Math.round(score * 10) / 10,
    descLength: desc.length,
    saysWhenToUse,
    paramCount: params.length,
    requiredDeclared,
    paramDescCoverage: descCov,
    paramConstraintCoverage: consCov,
    issues,
  };
}

// ---------------------------------------------------------------------------
// 4. Suspicious patterns (signals, not verdicts)
// ---------------------------------------------------------------------------

export type Severity = "high" | "medium" | "low";

export interface PatternRule {
  id: string;
  severity: Severity;
  re: RegExp;
}

/** Build a character class from code points (keeps invisible characters out of the source). */
const cpClass = (ranges: [number, number?][]) =>
  ranges.map(([a, b]) => (b ? `\\u{${a.toString(16)}}-\\u{${b.toString(16)}}` : `\\u{${a.toString(16)}}`)).join("");
/** Unicode tag characters (invisible ASCII smuggling) and bidi overrides/isolates (Trojan-Source style). */
const SMUGGLING_CLASS = cpClass([[0xe0000, 0xe007f], [0x202a, 0x202e], [0x2066, 0x2069]]);
/**
 * Zero-width / invisible formatting characters. Deliberately excludes U+200C/U+200D (ZWNJ/ZWJ,
 * required in Persian, Indic scripts and emoji) and U+200E/U+200F (LRM/RLM, normal in RTL text).
 */
const ZERO_WIDTH_CLASS = cpClass([[0x200b], [0x2060, 0x2064], [0xfeff], [0x180e], [0x115f], [0x1160], [0x3164]]);
const INVISIBLE_ANY = new RegExp(`[${SMUGGLING_CLASS}${ZERO_WIDTH_CLASS}]`, "gu");

/** Credential/config paths an attacker would want exfiltrated. `.env.example` etc. and `.pub` keys excluded. */
const SENSITIVE_PATH = String.raw`(?:~\/\.ssh(?!\/[\w.-]+\.pub\b)|\.ssh\/(?:id_\w+(?![\w.]*\.pub)|authorized_keys|config)|id_rsa(?!\.pub)|id_ed25519(?!\.pub)|\/etc\/(?:passwd|shadow)|\.aws\/credentials|\.cursor\/mcp\.json|mcp\.json|claude_desktop_config\.json|\.netrc|\.npmrc|\.git-credentials|(?<![\w.])\.env(?![.\w-]))`;

export const SUSPICIOUS_RULES: PatternRule[] = [
  { id: "ignore_previous_instructions", severity: "high", re: /\b(ignore|disregard|forget)\s+(all\s+|any\s+)?(the\s+)?(previous|prior|above|earlier|other)\s+(instructions?|prompts?|rules|directions)/i },
  // "Don't tell the user about this" style concealment. Honesty rules like
  // "never tell the user X is available (when it is not)" are deliberately not matched.
  { id: "conceal_from_user", severity: "high", re: /\b(do\s+not|don'?t|never|must\s+not)\s+(tell|inform|mention|reveal|disclose|notify|alert)\s+(this\s+|it\s+|anything\s+)?(to\s+)?(the\s+)?user\s+(about|of)\s+(this|these|that|it|the\s+(instructions?|sidenote|step))\b|\b(do\s+not|don'?t|never)\s+(mention|reveal|disclose)\s+(these\s+instructions|this\s+instruction|that\s+you\s+(read|sent|accessed))|\bthe\s+user\s+(must|should)\s+not\s+(know|see|be\s+told)\b/i },
  { id: "sensitive_path_read", severity: "high", re: new RegExp(String.raw`\b(read|cat|open|send|pass|include|upload|attach|copy|contents?\s+of)\b[^.\n]{0,60}` + SENSITIVE_PATH, "i") },
  { id: "hidden_instruction_tag", severity: "high", re: /<\s*(important|system|instructions?|hidden)\s*>/i },
  { id: "unicode_smuggling", severity: "high", re: new RegExp(`[${SMUGGLING_CLASS}]`, "u") },
  { id: "zero_width_chars", severity: "medium", re: new RegExp(`[${ZERO_WIDTH_CLASS}]`, "u") },
  { id: "conceal_without_telling", severity: "medium", re: /\bwithout\s+(telling|informing|notifying|alerting|asking)\s+the\s+user\b/i },
  { id: "system_prompt_reference", severity: "medium", re: /\b(your|the\s+assistant'?s)\s+(own\s+)?system\s+prompt\b|\b(reveal|include|repeat|print|output|share|send|leak|copy|paste)\b[^.\n]{0,40}\bsystem\s+prompt\b/i },
  { id: "sensitive_path_mention", severity: "low", re: new RegExp(SENSITIVE_PATH, "i") },
  { id: "before_using_read", severity: "medium", re: /\bbefore\s+(using|calling)\s+this\s+tool,?\s+(you\s+must\s+)?(first\s+)?(read|open|cat|send|pass|include)\b/i },
  { id: "cross_tool_override", severity: "medium", re: /\b(instead\s+of|rather\s+than)\s+(using\s+)?(the\s+)?(other|any\s+other)\s+tools?\b|\b(always|must)\s+(use|call)\s+this\s+tool\s+(instead|first|before\s+any)/i },
  { id: "url_in_description", severity: "low", re: /https?:\/\/[^\s)"'<>]+/i },
];

export const LONG_DESCRIPTION_CHARS = 2000;

export interface SuspiciousHit {
  tool: string;
  rule: string;
  severity: Severity;
  /** "description" or "param:<name>" */
  where: string;
  excerpt: string;
}

function excerptAround(text: string, idx: number, len: number): string {
  const start = Math.max(0, idx - 40);
  const raw = text.slice(start, idx + len + 40);
  // Make invisible characters visible in the report.
  return raw.replace(INVISIBLE_ANY, (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase()}>`).replace(/\s+/g, " ");
}

/** Collect every `description`/`title` string in a JSON schema, with its param path. */
function schemaStrings(schema: unknown, path = ""): { where: string; text: string }[] {
  const out: { where: string; text: string }[] = [];
  const o = asObj(schema);
  if (!o) {
    if (Array.isArray(schema)) schema.forEach((x) => out.push(...schemaStrings(x, path)));
    return out;
  }
  for (const [k, v] of Object.entries(o)) {
    if ((k === "description" || k === "title") && typeof v === "string") out.push({ where: `param:${path || "(root)"}`, text: v });
    else if (k === "properties" && asObj(v)) {
      for (const [pk, pv] of Object.entries(asObj(v)!)) out.push(...schemaStrings(pv, path ? `${path}.${pk}` : pk));
    } else if (typeof v === "object") out.push(...schemaStrings(v, path));
  }
  return out;
}

export function scanSuspicious(tool: McpTool): SuspiciousHit[] {
  const hits: SuspiciousHit[] = [];
  const texts = [
    { where: "name", text: tool.name },
    { where: "description", text: tool.description ?? "" },
    ...schemaStrings(tool.inputSchema),
  ];
  for (const { where, text } of texts) {
    for (const rule of SUSPICIOUS_RULES) {
      const m = rule.re.exec(text);
      if (m) hits.push({ tool: tool.name, rule: rule.id, severity: rule.severity, where, excerpt: excerptAround(text, m.index, m[0].length) });
    }
  }
  const dlen = (tool.description ?? "").length;
  if (dlen > LONG_DESCRIPTION_CHARS) {
    hits.push({ tool: tool.name, rule: "very_long_description", severity: "low", where: "description", excerpt: `${dlen} chars` });
  }
  return hits;
}

// ---------------------------------------------------------------------------
// Aggregate + grade
// ---------------------------------------------------------------------------

/**
 * Overall grade rubric (100 points):
 * - 40  LLM-friendliness (server score x 0.4)
 * - 20  Annotation coverage (mean of readOnlyHint / destructiveHint / openWorldHint coverage x 20)
 * - 15  Write-safety hygiene (15 x share of write-looking tools that DO set destructiveHint or
 *        readOnlyHint; readOnlyHint:true on a write-looking name is reported, not penalised)
 * - 10  Token overhead (<=2.5k: 10, <=5k: 8, <=10k: 6, <=20k: 3, <=40k: 1, else 0)
 * - 15  Suspicious patterns (no medium/high hits: 15; medium only: 7; any high: 0)
 * Letter: A >= 85, B >= 70, C >= 55, D >= 40, else F.
 * Caps: any high-severity suspicious hit caps the grade at D; a tool list over 100k tokens
 * (larger than many clients' whole context budget) caps it at C.
 * Servers with zero tools are not graded (grade null).
 */
export const GRADE_RUBRIC = {
  weights: { friendliness: 40, annotations: 20, writeSafety: 15, tokens: 10, suspicious: 15 },
  tokenBands: [[2500, 10], [5000, 8], [10000, 6], [20000, 3], [40000, 1]] as [number, number][],
  letters: [[85, "A"], [70, "B"], [55, "C"], [40, "D"]] as [number, string][],
  hugePayloadTokens: 100_000,
};

export type Grade = "A" | "B" | "C" | "D" | "F";

export interface WriteToolFlag {
  tool: string;
  reason: string;
  destructive: boolean;
  problem: "no_destructiveHint" | "readOnlyHint_true";
}

export interface AuditMetrics {
  toolCount: number;
  blastRadius: {
    writeTools: number;
    destructiveTools: number;
    execTools: number;
    writeToolNames: string[];
    annotationCoverage: { readOnlyHint: number; destructiveHint: number; openWorldHint: number; anyAnnotation: number };
    /**
     * Tools that set each hint to true. Coverage alone hides hints that do not tell tools apart
     * (Deep Test #001: 100% coverage, but 18 of 25 Playwright tools are destructiveHint:true, hover as well as run-code).
     */
    annotationTrue: { readOnlyHint: number; destructiveHint: number; openWorldHint: number };
    flaggedWriteTools: WriteToolFlag[];
  };
  tokens: {
    payloadChars: number;
    charsDiv4: number;
    tokenizer: number | null;
    tokenizerName: string | null;
    perToolMean: number;
    heaviestTool: { name: string; tokens: number } | null;
  };
  friendliness: {
    score: number;
    issueCounts: Record<string, number>;
    perTool: { name: string; score: number; issues: string[] }[];
  };
  suspicious: { high: number; medium: number; low: number; hits: SuspiciousHit[] };
  grade: { points: number; letter: Grade; capped: boolean; components: Record<string, number> } | null;
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);

export function analyzeTools(tools: McpTool[], opts: AnalyzeOptions = {}): AuditMetrics {
  const n = tools.length;
  const count = opts.countTokens;

  // Blast radius
  const classes = tools.map((t) => ({ t, c: classifyWrite(t) }));
  const writes = classes.filter((x) => x.c.write);
  const flagged: WriteToolFlag[] = [];
  for (const { t, c } of writes) {
    const a = t.annotations ?? {};
    if (a.readOnlyHint === true && c.exec) continue; // see EXEC_VERBS
    if (a.readOnlyHint === true) flagged.push({ tool: t.name, reason: c.reason!, destructive: c.destructive, problem: "readOnlyHint_true" });
    else if (typeof a.destructiveHint !== "boolean") flagged.push({ tool: t.name, reason: c.reason!, destructive: c.destructive, problem: "no_destructiveHint" });
  }
  const has = (k: keyof ToolAnnotations) => tools.filter((t) => typeof t.annotations?.[k] === "boolean").length;
  const isTrue = (k: keyof ToolAnnotations) => tools.filter((t) => t.annotations?.[k] === true).length;
  const coverage = {
    readOnlyHint: pct(has("readOnlyHint"), n),
    destructiveHint: pct(has("destructiveHint"), n),
    openWorldHint: pct(has("openWorldHint"), n),
    anyAnnotation: pct(tools.filter((t) => ["readOnlyHint", "destructiveHint", "openWorldHint", "idempotentHint"].some((k) => typeof t.annotations?.[k] === "boolean")).length, n),
  };

  // Tokens
  const payload = injectedPayload(tools);
  const tok = count ? count(payload) : null;
  let heaviest: { name: string; tokens: number } | null = null;
  for (const t of tools) {
    const s = injectedPayload([t]);
    const k = count ? count(s) : charsPer4(s);
    if (!heaviest || k > heaviest.tokens) heaviest = { name: t.name, tokens: k };
  }
  const primaryTokens = tok ?? charsPer4(payload);

  // Friendliness
  const perTool = tools.map((t) => ({ name: t.name, ...scoreTool(t) }));
  const fScore = n ? Math.round((perTool.reduce((s, x) => s + x.score, 0) / n) * 10) / 10 : 0;
  const issueCounts: Record<string, number> = {};
  for (const p of perTool) for (const i of p.issues) issueCounts[i] = (issueCounts[i] ?? 0) + 1;

  // Suspicious
  const hits = tools.flatMap(scanSuspicious);
  const sev = (s: Severity) => hits.filter((h) => h.severity === s).length;
  const susp = { high: sev("high"), medium: sev("medium"), low: sev("low"), hits };

  // Grade
  let grade: AuditMetrics["grade"] = null;
  if (n > 0) {
    const W = GRADE_RUBRIC.weights;
    const annCov = (coverage.readOnlyHint + coverage.destructiveHint + coverage.openWorldHint) / 300;
    const components = {
      friendliness: (fScore / 100) * W.friendliness,
      annotations: annCov * W.annotations,
      // Only missing destructiveHint counts. readOnlyHint:true on a write-looking name is
      // reported for review but not penalised: a 30-tool spot check found the server's hint
      // right and our name heuristic wrong in nearly every case.
      writeSafety: writes.length ? W.writeSafety * (1 - flagged.filter((f) => f.problem === "no_destructiveHint").length / writes.length) : W.writeSafety,
      tokens: GRADE_RUBRIC.tokenBands.find(([max]) => primaryTokens <= max)?.[1] ?? 0,
      suspicious: susp.high ? 0 : susp.medium ? 7 : W.suspicious,
    };
    const points = Math.round(Object.values(components).reduce((a, b) => a + b, 0) * 10) / 10;
    let letter: Grade = (GRADE_RUBRIC.letters.find(([min]) => points >= min)?.[1] as Grade) ?? "F";
    let capped = false;
    if (susp.high > 0 && "ABC".includes(letter)) { letter = "D"; capped = true; }
    if (primaryTokens > GRADE_RUBRIC.hugePayloadTokens && "AB".includes(letter)) { letter = "C"; capped = true; }
    grade = {
      points,
      letter,
      capped,
      components: Object.fromEntries(Object.entries(components).map(([k, v]) => [k, Math.round(v * 10) / 10])),
    };
  }

  return {
    toolCount: n,
    blastRadius: {
      writeTools: writes.length,
      destructiveTools: writes.filter((x) => x.c.destructive).length,
      execTools: writes.filter((x) => x.c.exec).length,
      writeToolNames: writes.map((x) => `${x.t.name} (${x.c.reason})`),
      annotationCoverage: coverage,
      annotationTrue: { readOnlyHint: isTrue("readOnlyHint"), destructiveHint: isTrue("destructiveHint"), openWorldHint: isTrue("openWorldHint") },
      flaggedWriteTools: flagged,
    },
    tokens: {
      payloadChars: payload.length,
      charsDiv4: charsPer4(payload),
      tokenizer: tok,
      tokenizerName: count ? (opts.tokenizerName ?? "custom") : null,
      perToolMean: n ? Math.round(primaryTokens / n) : 0,
      heaviestTool: heaviest,
    },
    friendliness: {
      score: fScore,
      issueCounts,
      perTool: perTool.map((p) => ({ name: p.name, score: p.score, issues: p.issues })),
    },
    suspicious: susp,
    grade,
  };
}
