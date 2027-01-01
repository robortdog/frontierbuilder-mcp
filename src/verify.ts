// verify_tool_list: compare the tool list an agent sees with our latest stored scan of that server.
// Pure: no Workers APIs (the caller loads the stored list and computes hashes).
// Facts only: what differs, what we compared, and how old our copy is.

import { z } from "zod";
import { scanSuspicious, type McpTool } from "../audit/src/checks.ts";
import { canonicalTools, diffSchema, scanInstructions, writeSignal, type Change } from "../audit/src/drift.ts";
import { SERVERS_PAGE_URL, footer, pageUrl, listNames, type ServerFacts } from "./servers";
import { SOURCE, dataDateField, loadedFromField, sourceField } from "./structured";

export const MAX_TOOLS = 1000;

/** A tool as the agent sends it: a bare name, or an object with whatever fields it has. */
export type SentTool = string | { name: string; title?: string; description?: string; inputSchema?: unknown; outputSchema?: unknown; annotations?: unknown };

export interface NormalizedSent {
  tools: McpTool[];
  /** Fields compared: description / inputSchema when sent on every tool; annotations when sent on any (absent = none). */
  fields: { description: boolean; inputSchema: boolean; annotations: boolean };
  duplicates: string[];
}

export function normalizeSent(sent: SentTool[]): NormalizedSent {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  const tools: McpTool[] = [];
  for (const t of sent) {
    const o = typeof t === "string" ? { name: t } : t;
    const name = String(o.name ?? "").trim();
    if (!name) continue;
    if (seen.has(name)) { duplicates.push(name); continue; }
    seen.add(name);
    const m: McpTool = { name };
    for (const k of ["title", "description", "inputSchema", "outputSchema", "annotations"] as const) {
      if ((o as Record<string, unknown>)[k] !== undefined) (m as Record<string, unknown>)[k] = (o as Record<string, unknown>)[k];
    }
    tools.push(m);
  }
  const every = (k: keyof McpTool) => tools.length > 0 && tools.every((t) => t[k] !== undefined);
  return { tools, fields: { description: every("description"), inputSchema: every("inputSchema"), annotations: tools.some((t) => t.annotations !== undefined) }, duplicates };
}

/** True when the sent list carries every field our canonical hash covers, so its own sha256 is comparable. */
export function hashComparable(n: NormalizedSent): boolean {
  return n.fields.description && n.fields.inputSchema;
}

export const canonicalOf = (tools: McpTool[]) => canonicalTools(tools);

const asObj = (x: unknown) => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : undefined);
const stable = (x: unknown): string =>
  JSON.stringify(x, (_k, v) => (asObj(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v));

export type Basis = "full" | "names" | "none";
export type Verdict = "same" | "changed" | "unknown";

export type ToolChange = {
  tool: string;
  description_changed: boolean;
  schema_changes: { kind: string; param: string | null; breaking: boolean }[];
  annotations_changed: boolean;
};

export type NewWriteTool = { tool: string; destructive: boolean; is_new_tool: boolean; by: string[] };

export type RuleHitSummary = { tool: string; rules: string[] };

export interface VerifyResult {
  status: Verdict;
  basis: Basis;
  compared: string[];
  sha: { ours: string | null; sent: string | null; sent_kind: "given" | "computed" | null; equal: boolean | null };
  added: string[];
  removed: string[];
  changed: ToolChange[];
  new_write_tools: NewWriteTool[];
  /** Rule ids (medium/high suspicious-text + instruction-like) in descriptions of added or changed tools, as sent. */
  rule_hits_in_changed: RuleHitSummary[];
  notes: string[];
}

export interface VerifyInput {
  sent: NormalizedSent | null;
  /** sha256 the agent gave, lowercase hex. */
  sentSha: string | null;
  /** sha256 of canonicalTools(sent.tools), when hashComparable. */
  computedSha: string | null;
  facts: ServerFacts;
  /** Our stored full list, if it could be loaded. */
  ours: McpTool[] | null;
}

function ruleIds(t: McpTool): string[] {
  const ids = new Set<string>();
  for (const h of scanSuspicious(t)) if (h.severity !== "low") ids.add(h.rule);
  for (const h of scanInstructions(t)) ids.add(h.rule);
  return [...ids].sort();
}

export function verify(inp: VerifyInput): VerifyResult {
  const { facts, sent, ours } = inp;
  const notes: string[] = [];
  const oursSha = facts.snapshot === "full" ? facts.toolsSha ?? null : null;
  // sha-only requests compare against our stored hash, so they count as a full basis without loading the list.
  const basis: Basis = ours || (!sent && oursSha) ? "full" : (facts.toolNames?.length ?? 0) > 0 ? "names" : "none";
  if (facts.snapshot === "full" && sent && !ours) notes.push("Our stored full tool list could not be loaded just now, so only tool names were compared.");

  const sentShaForCompare = inp.sentSha ?? inp.computedSha;
  const sha = {
    ours: oursSha,
    sent: sentShaForCompare,
    sent_kind: inp.sentSha ? ("given" as const) : inp.computedSha ? ("computed" as const) : null,
    equal: oursSha && sentShaForCompare ? oursSha === sentShaForCompare : null,
  };
  const empty = { added: [], removed: [], changed: [], new_write_tools: [], rule_hits_in_changed: [] };

  if (basis === "none") {
    notes.push("We have no tool list for this server: tools/list never answered our scanner without credentials.");
    return { status: "unknown", basis, compared: [], sha, ...empty, notes };
  }
  if (!sent) {
    // sha only
    if (sha.equal === null) {
      notes.push(
        basis === "names"
          ? "We have no full snapshot for this server (only tool names from 2026-12-19), so a sha256 cannot be compared. Send the tool names instead."
          : "Send the tool list (names, optionally descriptions and input schemas) to compare.",
      );
      return { status: "unknown", basis, compared: [], sha, ...empty, notes };
    }
    return { status: sha.equal ? "same" : "changed", basis, compared: ["sha256"], sha, ...empty, notes };
  }

  const ourNames = ours ? ours.map((t) => t.name) : facts.toolNames ?? [];
  const ourSet = new Set(ourNames);
  const sentByName = new Map(sent.tools.map((t) => [t.name, t]));
  const added = sent.tools.map((t) => t.name).filter((n) => !ourSet.has(n)).sort();
  const removed = ourNames.filter((n) => !sentByName.has(n)).sort();
  const compared = ["names"];
  const changed: ToolChange[] = [];
  const newWrite: NewWriteTool[] = [];
  const ourWrite = new Set(facts.writeTools);

  if (ours) {
    if (sent.fields.description) compared.push("descriptions");
    if (sent.fields.inputSchema) compared.push("input_schemas");
    if (sent.fields.annotations) compared.push("annotations");
    const oursBy = new Map(ours.map((t) => [t.name, t]));
    for (const t of sent.tools) {
      const o = oursBy.get(t.name);
      if (!o) continue;
      const c: ToolChange = { tool: t.name, description_changed: false, schema_changes: [], annotations_changed: false };
      if (t.description !== undefined && (o.description ?? "") !== t.description) c.description_changed = true;
      if (t.inputSchema !== undefined && stable(o.inputSchema ?? {}) !== stable(t.inputSchema)) {
        const d: Change[] = diffSchema(t.name, o.inputSchema, t.inputSchema);
        c.schema_changes = d.length
          ? d.map((x) => ({ kind: x.kind, param: x.param ?? null, breaking: x.breaking }))
          : [{ kind: "schema_text_changed", param: null, breaking: false }];
      }
      if (sent.fields.annotations && stable(o.annotations ?? {}) !== stable(t.annotations ?? {})) c.annotations_changed = true;
      if (c.description_changed || c.schema_changes.length || c.annotations_changed) changed.push(c);
      const wo = writeSignal(o), wt = writeSignal(t);
      if (wt.write && !wo.write) newWrite.push({ tool: t.name, destructive: wt.destructive, is_new_tool: false, by: wt.by });
      else if (wt.destructive && !wo.destructive) newWrite.push({ tool: t.name, destructive: true, is_new_tool: false, by: wt.by });
    }
  } else if (sent.fields.description || sent.fields.inputSchema) {
    notes.push(
      facts.snapshot === "names"
        ? "We have no full snapshot for this server (scanned on 2026-12-19, only tool names were kept), so descriptions and schemas were not compared."
        : "Descriptions and schemas were not compared (only names are available right now).",
    );
  }
  for (const n of added) {
    const w = writeSignal(sentByName.get(n)!);
    if (w.write) newWrite.push({ tool: n, destructive: w.destructive, is_new_tool: true, by: w.by });
  }
  // Names-only basis: a sent tool whose name/description now classifies as write but our list did not.
  if (!ours) {
    for (const t of sent.tools) {
      if (!ourSet.has(t.name) || ourWrite.has(t.name)) continue;
      const w = writeSignal(t);
      if (w.write) newWrite.push({ tool: t.name, destructive: w.destructive, is_new_tool: false, by: w.by });
    }
  }

  const changedNames = new Set([...added, ...changed.filter((c) => c.description_changed || c.schema_changes.length).map((c) => c.tool)]);
  const ruleHits: RuleHitSummary[] = [];
  for (const n of [...changedNames].sort()) {
    const ids = ruleIds(sentByName.get(n)!);
    if (ids.length) ruleHits.push({ tool: n, rules: ids });
  }
  if (sent.duplicates.length) notes.push(`Duplicate tool names in what you sent (first one used): ${listNames(sent.duplicates, 10)}.`);

  const differs = added.length > 0 || removed.length > 0 || changed.length > 0;
  const status: Verdict = differs ? "changed" : "same";
  if (sha.equal === false && !differs && ours) {
    notes.push(
      "Every field you sent matches, but the sha256 differs: a field we hash and you did not send (title, outputSchema or annotations) differs or is missing, " +
        "or the hash was not computed over our canonical form.",
    );
  }
  if (sha.equal !== null) compared.push("sha256");
  return {
    status,
    basis,
    compared,
    sha,
    added,
    removed,
    changed,
    new_write_tools: newWrite.sort((a, b) => a.tool.localeCompare(b.tool)),
    rule_hits_in_changed: ruleHits,
    notes,
  };
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

const BASIS_TEXT: Record<Basis, string> = {
  full: "our full stored tool list",
  names: "the tool names we kept (no full snapshot)",
  none: "nothing (we have no tool list for this server)",
};

export function formatVerify(query: string, s: ServerFacts, r: VerifyResult, methodUrl: string, score: number): string {
  const L: string[] = [];
  if (score < 1) L.push(`Closest match for "${query}" (match confidence ${Math.round(score * 100)}%).`);
  const ourDate = s.lastOk ?? s.lastScanned;
  L.push(`MCP server: ${s.name} <${s.url}>`);
  L.push(`Our scan: ${ourDate}${s.lastOk ? " (last successful tools/list)" : ""}; compared against ${BASIS_TEXT[r.basis]}${r.compared.length ? `; fields compared: ${r.compared.join(", ")}` : ""}.`);
  const head =
    r.status === "same"
      ? `Result: SAME as what we saw on ${ourDate} (for the fields compared).`
      : r.status === "changed"
        ? `Result: CHANGED compared with what we saw on ${ourDate}.`
        : "Result: cannot compare.";
  L.push(head);
  if (r.sha.equal !== null) L.push(`sha256: ${r.sha.equal ? "matches" : "differs"} (ours ${r.sha.ours}, yours ${r.sha.sent}${r.sha.sent_kind === "computed" ? ", computed from the list you sent" : ""}).`);
  if (r.added.length) L.push(`Tools you see that we did not: ${r.added.length} (${listNames(r.added)})`);
  if (r.removed.length) L.push(`Tools we saw that you do not: ${r.removed.length} (${listNames(r.removed)})`);
  for (const c of r.changed) {
    const parts = [
      c.description_changed ? "description changed" : "",
      c.schema_changes.length ? `input schema changed (${c.schema_changes.map((x) => `${x.kind}${x.param ? ` ${x.param}` : ""}${x.breaking ? " [breaking]" : ""}`).join(", ")})` : "",
      c.annotations_changed ? "annotations changed" : "",
    ].filter(Boolean);
    L.push(`Changed: ${c.tool}: ${parts.join("; ")}`);
  }
  if (r.new_write_tools.length) {
    L.push(
      `New write-type tools: ${r.new_write_tools.length} (${r.new_write_tools.map((w) => `${w.tool}${w.destructive ? " [destructive/delete-type]" : ""}${w.is_new_tool ? " [new tool]" : ""}`).join(", ")})`,
    );
  } else if (r.basis !== "none") L.push("New write-type tools: 0");
  for (const h of r.rule_hits_in_changed) L.push(`Text rule hits in the description you sent for ${h.tool}: ${h.rules.join(", ")} (check_tool_description shows the spans)`);
  for (const n of r.notes) L.push(`Note: ${n}`);
  if (r.status === "changed") {
    L.push("A difference is a fact about two observations, not proof of wrongdoing: servers update their tools. Ask the user before calling new or changed write-type tools.");
  }
  L.push(
    `Page: ${pageUrl(s) ?? `none on frontierbuilder.ai yet (browse ${SERVERS_PAGE_URL})`}`,
    "",
    footer(ourDate, methodUrl),
  );
  return L.join("\n");
}

/** `scanned` is coverageText(index): "N MCP servers Frontier Builder has scanned (...)". */
export function formatVerifyNotTracked(query: string, scanned: string, scanDate: string, methodUrl: string): string {
  return [
    `"${query}" is not tracked: it does not match any of the ${scanned}, so we have no snapshot to compare with.`,
    "That is not a signal either way.",
    `Browse the scanned servers: ${SERVERS_PAGE_URL}`,
    "",
    footer(scanDate, methodUrl),
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Structured output
// ---------------------------------------------------------------------------

export const verifyToolListOutput = z.looseObject({
  query: z.string(),
  found: z.boolean().describe("false = server not tracked (nothing to compare with)."),
  match_confidence: z.number().nullable(),
  server: z.looseObject({ name: z.string(), url: z.string(), slug: z.string(), page_url: z.string().nullable() }).nullable(),
  status: z.enum(["same", "changed", "unknown", "not_tracked"]).describe('"same"/"changed" for the fields compared; "unknown" when we have nothing comparable.'),
  basis: z.enum(["full", "names", "none"]).describe('"full": our whole stored tool list; "names": tool names only (no full snapshot); "none": no tool list.'),
  has_full_snapshot: z.boolean(),
  compared: z.array(z.string()).describe("names | descriptions | input_schemas | annotations | sha256"),
  our_scan_date: z.string().nullable().describe("Date of the stored tool list we compared with."),
  sha256: z.looseObject({
    ours: z.string().nullable(),
    sent: z.string().nullable(),
    sent_kind: z.enum(["given", "computed"]).nullable(),
    equal: z.boolean().nullable(),
  }),
  added: z.array(z.string()).describe("Tools in your list that our snapshot does not have."),
  removed: z.array(z.string()).describe("Tools in our snapshot that your list does not have."),
  changed: z.array(
    z.looseObject({
      tool: z.string(),
      description_changed: z.boolean(),
      schema_changes: z.array(z.looseObject({ kind: z.string(), param: z.string().nullable(), breaking: z.boolean() })),
      annotations_changed: z.boolean(),
    }),
  ),
  new_write_tools: z.array(z.looseObject({ tool: z.string(), destructive: z.boolean(), is_new_tool: z.boolean(), by: z.array(z.string()) })),
  rule_hits_in_changed: z.array(z.looseObject({ tool: z.string(), rules: z.array(z.string()) })),
  notes: z.array(z.string()),
  method_url: z.string(),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

export type VerifyOut = z.infer<typeof verifyToolListOutput>;

export function verifyOut(
  query: string,
  s: ServerFacts | null,
  score: number | null,
  r: VerifyResult | null,
  methodUrl: string,
  dataDate: string,
  loadedFrom: "live" | "snapshot",
): VerifyOut {
  return {
    query,
    found: !!s,
    match_confidence: score === null ? null : Math.round(score * 100) / 100,
    server: s ? { name: s.name, url: s.url, slug: s.slug, page_url: pageUrl(s) } : null,
    status: r ? r.status : "not_tracked",
    basis: r ? r.basis : "none",
    has_full_snapshot: s?.snapshot === "full",
    compared: r?.compared ?? [],
    our_scan_date: s ? s.lastOk ?? s.lastScanned : null,
    sha256: r?.sha ?? { ours: null, sent: null, sent_kind: null, equal: null },
    added: r?.added ?? [],
    removed: r?.removed ?? [],
    changed: r?.changed ?? [],
    new_write_tools: r?.new_write_tools ?? [],
    rule_hits_in_changed: r?.rule_hits_in_changed ?? [],
    notes: r?.notes ?? [],
    method_url: methodUrl,
    data_date: dataDate,
    loaded_from: loadedFrom,
    source: SOURCE,
  };
}
