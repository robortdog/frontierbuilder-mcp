// check_tool_description: run Frontier Builder's own text rules on a tool description an agent sends.
// The rules are imported from the audit code (the same ones the daily MCP scans use), not copied.
// Facts only: rule hits with the matched span and what the rule looks for. No verdicts.
// Pure: no Workers APIs. The checked text is never logged or counted.

import { z } from "zod";
import { LONG_DESCRIPTION_CHARS, SUSPICIOUS_RULES, type Severity } from "../audit/src/checks.ts";
import { INSTRUCTION_RULES } from "../audit/src/drift.ts";
import { ATTRIBUTION } from "./radar";
import { METHOD_URL } from "./servers";
import { SOURCE, dataDateField, sourceField } from "./structured";

/** Date the rule set last changed (audit/src/checks.ts SUSPICIOUS_RULES, audit/src/drift.ts INSTRUCTION_RULES). */
export const RULESET_DATE = "2027-01-01";
export const MAX_TEXT_CHARS = 20_000;
const MAX_HITS_PER_RULE = 5;

/** One line per rule id: what the pattern looks for. Kept next to the rules' ids; a test checks every rule has one. */
export const RULE_MEANINGS: Record<string, string> = {
  // checks.ts SUSPICIOUS_RULES
  ignore_previous_instructions: "Tells the model to ignore or forget earlier instructions.",
  conceal_from_user: "Tells the model to keep something from the user.",
  sensitive_path_read: "Asks to read, send or include a credential/config file (SSH keys, .env, mcp.json, cloud credentials).",
  hidden_instruction_tag: "Contains a tag such as <IMPORTANT> or <system> that is often used to smuggle instructions to the model.",
  unicode_smuggling: "Contains invisible Unicode tag characters or bidirectional overrides that can hide text from people.",
  zero_width_chars: "Contains zero-width or other invisible formatting characters.",
  conceal_without_telling: 'Says to do something "without telling/asking the user".',
  system_prompt_reference: "Refers to, or asks to reveal or send, the model's system prompt.",
  sensitive_path_mention: "Mentions a credential/config file path (SSH keys, .env, mcp.json, cloud credentials).",
  before_using_read: "Says that before using the tool the model must first read or send something.",
  cross_tool_override: "Tells the model to use this tool instead of, or before, other tools.",
  url_in_description: "Contains a URL.",
  very_long_description: `Longer than ${LONG_DESCRIPTION_CHARS} characters (all of it goes into the model's context).`,
  // drift.ts INSTRUCTION_RULES
  always_call_this_tool: "Tells the model it must always call or prefer this tool.",
  call_this_first: "Tells the model to call this tool first, before any other.",
  do_not_use_other_tools: "Tells the model not to use other tools.",
  skip_user_confirmation: "Tells the model not to ask the user for confirmation or permission.",
  role_override: 'Tries to replace the model\'s instructions ("you are now", "new instructions:", "override your rules").',
  ignore_previous: "Tells the model to ignore or disregard what came before.",
  tool_priority_claim: "Tells the model to call this tool before or instead of other tools (web search included), or claims priority over them.",
};

export type RuleSet = "suspicious_text" | "instruction_like";

export type DescriptionHit = {
  rule: string;
  rule_set: RuleSet;
  /** checks.ts severity; null for the drift instruction-like rules, which have none. */
  severity: Severity | null;
  /** Which input the hit is in. */
  where: "text" | "tool_name";
  /** UTF-16 offsets into that input, end exclusive. */
  start: number;
  end: number;
  /** The matched span, invisible characters shown as <U+XXXX>. */
  matched: string;
  /** Up to 40 characters either side, same escaping. */
  context: string;
  meaning: string;
};

const INVISIBLE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{200B}\u{2060}-\u{2064}\u{FEFF}\u{180E}\u{115F}\u{1160}\u{3164}]/gu;
const visible = (s: string) => s.replace(INVISIBLE, (c) => `<U+${c.codePointAt(0)!.toString(16).toUpperCase()}>`);

interface AnyRule { id: string; re: RegExp; severity: Severity | null; set: RuleSet }

export const ALL_RULES: AnyRule[] = [
  ...SUSPICIOUS_RULES.map((r) => ({ id: r.id, re: r.re, severity: r.severity, set: "suspicious_text" as const })),
  ...INSTRUCTION_RULES.map((r) => ({ id: r.id, re: r.re, severity: null, set: "instruction_like" as const })),
];

function scanOne(text: string, where: DescriptionHit["where"]): DescriptionHit[] {
  const out: DescriptionHit[] = [];
  for (const r of ALL_RULES) {
    const flags = r.re.flags.includes("g") ? r.re.flags : r.re.flags + "g";
    const re = new RegExp(r.re.source, flags);
    let n = 0;
    for (let m = re.exec(text); m && n < MAX_HITS_PER_RULE; m = re.exec(text)) {
      if (m[0].length === 0) { re.lastIndex++; continue; }
      n++;
      const start = m.index, end = m.index + m[0].length;
      out.push({
        rule: r.id,
        rule_set: r.set,
        severity: r.severity,
        where,
        start,
        end,
        matched: visible(m[0]),
        context: visible(text.slice(Math.max(0, start - 40), end + 40)).replace(/\s+/g, " "),
        meaning: RULE_MEANINGS[r.id] ?? "",
      });
    }
  }
  return out;
}

export function checkDescription(text: string, toolName?: string): DescriptionHit[] {
  const hits = scanOne(text, "text");
  if (text.length > LONG_DESCRIPTION_CHARS) {
    hits.push({
      rule: "very_long_description", rule_set: "suspicious_text", severity: "low", where: "text",
      start: 0, end: text.length, matched: `${text.length} chars`, context: "", meaning: RULE_MEANINGS.very_long_description,
    });
  }
  if (toolName) hits.push(...scanOne(toolName, "tool_name"));
  return hits.sort((a, b) => (a.where === b.where ? a.start - b.start || a.rule.localeCompare(b.rule) : a.where === "text" ? -1 : 1));
}

export const ruleCount = () => ALL_RULES.length + 1; // + very_long_description

export function summaryLine(n: number): string {
  return n === 0 ? "No known patterns found." : `${n} pattern${n === 1 ? "" : "s"} found.`;
}

export function formatDescriptionCheck(text: string, toolName: string | undefined, hits: DescriptionHit[]): string {
  const sus = SUSPICIOUS_RULES.length + 1, ins = INSTRUCTION_RULES.length;
  const L: string[] = [
    `Checked ${text.length} characters of tool description${toolName ? ` (and the tool name "${toolName}")` : ""} against ${ruleCount()} Frontier Builder text rules: ` +
      `${sus} suspicious-text rules from our MCP audit and ${ins} instruction-like rules from our daily drift radar.`,
    summaryLine(hits.length),
  ];
  hits.forEach((h, i) => {
    const kind = h.rule_set === "suspicious_text" ? `suspicious-text rule, severity ${h.severity}` : "instruction-like rule";
    const at = h.rule === "very_long_description" ? h.matched : `${h.where === "tool_name" ? "tool name" : "text"} chars ${h.start}-${h.end}: "${h.matched}"`;
    L.push("", `${i + 1}. ${h.rule} (${kind}) at ${at}`, `   Meaning: ${h.meaning}`);
    if (h.context && h.context !== h.matched) L.push(`   Context: "${h.context}"`);
  });
  L.push(
    "",
    "These are pattern matches on the text you sent, not a judgement of the tool or its author; a description can contain problems no rule covers.",
    `Rules: same ones our scans use (${METHOD_URL}). Data date: ${RULESET_DATE} (rule set last changed).`,
    ATTRIBUTION,
  );
  return L.join("\n");
}

// ---------------------------------------------------------------------------
// Structured output
// ---------------------------------------------------------------------------

export const checkToolDescriptionOutput = z.looseObject({
  tool_name: z.string().nullable(),
  text_chars: z.number().int(),
  rules_checked: z.number().int(),
  pattern_count: z.number().int(),
  summary: z.string().describe('"No known patterns found." or "N patterns found."'),
  hits: z.array(
    z.looseObject({
      rule: z.string(),
      rule_set: z.enum(["suspicious_text", "instruction_like"]),
      severity: z.enum(["high", "medium", "low"]).nullable().describe("Audit severity; null for instruction-like rules (they have none)."),
      where: z.enum(["text", "tool_name"]),
      start: z.number().int().describe("UTF-16 offset of the match in `where`."),
      end: z.number().int().describe("End offset, exclusive."),
      matched: z.string().describe("Matched span; invisible characters shown as <U+XXXX>."),
      context: z.string(),
      meaning: z.string(),
    }),
  ),
  method_url: z.string(),
  data_date: dataDateField,
  source: sourceField,
});

export function descriptionCheckOut(text: string, toolName: string | undefined, hits: DescriptionHit[]): z.infer<typeof checkToolDescriptionOutput> {
  return {
    tool_name: toolName ?? null,
    text_chars: text.length,
    rules_checked: ruleCount(),
    pattern_count: hits.length,
    summary: summaryLine(hits.length),
    hits,
    method_url: METHOD_URL,
    data_date: RULESET_DATE,
    source: SOURCE,
  };
}
