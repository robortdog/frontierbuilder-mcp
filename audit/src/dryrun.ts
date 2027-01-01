/**
 * Dry-run style parameters (2027-01-01): does a tool's inputSchema offer a way to look before it acts?
 * Matched by the name of a top-level inputSchema property only (case, `_`, `-` and `.` ignored). No call is made and
 * nothing says the parameter works: it is a fact about the published schema.
 *
 *   dry_run        dry_run, dryRun, dry-run, dry_run_only, simulate, simulate_only, what_if
 *   preview        preview, preview_only, preview_mode (boolean or untyped); preview_id / preview_token /
 *                  preview_hash / preview_receipt (ties the call to an earlier preview)
 *   confirm        confirm, confirmed, confirmation, confirm_<x> (confirm_token, confirm_delete, confirmation_code,
 *                  ...), and booleans ending in "confirmed" (user_confirmed, owner_confirmed, ...).
 *                  Not: confirmed_only (a filter), confirmations (a list)
 *   validate_only  validate_only, validation_only, check_only, validate (boolean)
 */
import type { McpTool } from "./checks.ts";
import { DRY_RUN_MAX_TOOLS, type DryRunFacts, type DryRunKind } from "../../src/servers.ts";

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

const typeOf = (p: unknown): string | undefined => {
  const t = p && typeof p === "object" ? (p as { type?: unknown }).type : undefined;
  return typeof t === "string" ? t : Array.isArray(t) ? t.find((x) => x !== "null") : undefined;
};

/** Kind of a parameter name (with its schema), or null when it is not a dry-run style parameter. */
export function dryRunKind(name: string, schema?: unknown): DryRunKind | null {
  const n = norm(name);
  const type = typeOf(schema);
  if (/^(dryrun|dryrunonly|simulate|simulateonly|whatif)$/.test(n)) return "dry_run";
  if (/^(preview|previewonly|previewmode)$/.test(n)) return type === undefined || type === "boolean" ? "preview" : null;
  if (/^preview(id|token|hash|receipt)$/.test(n)) return "preview";
  if (/^(validateonly|validationonly|checkonly)$/.test(n)) return "validate_only";
  if (n === "validate") return type === undefined || type === "boolean" ? "validate_only" : null;
  if (n === "confirmedonly" || n === "confirmations") return null;
  if (/^confirm/.test(n)) return "confirm";
  if (/confirmed$/.test(n) && (type === undefined || type === "boolean")) return "confirm";
  return null;
}

/** Matching top-level parameters of one tool, in schema order. */
export function dryRunParams(t: McpTool): { name: string; kind: DryRunKind }[] {
  const props = t.inputSchema && typeof t.inputSchema === "object" ? (t.inputSchema as { properties?: unknown }).properties : undefined;
  if (!props || typeof props !== "object" || Array.isArray(props)) return [];
  const out: { name: string; kind: DryRunKind }[] = [];
  for (const [name, schema] of Object.entries(props as Record<string, unknown>)) {
    const kind = dryRunKind(name, schema);
    if (kind) out.push({ name, kind });
  }
  return out;
}

/** Per-server facts for servers.json, given the same write/destructive tool names as toolFacts. */
export function dryRunFacts(tools: McpTool[], writeTools: string[], destructiveTools: string[]): DryRunFacts {
  const w = new Set(writeTools), d = new Set(destructiveTools);
  const hits = [...tools].sort((a, b) => a.name.localeCompare(b.name)).map((t) => ({ tool: t.name, params: dryRunParams(t) })).filter((x) => x.params.length);
  return {
    toolCount: hits.length,
    writeToolCount: hits.filter((h) => w.has(h.tool)).length,
    destructiveToolCount: hits.filter((h) => d.has(h.tool)).length,
    tools: hits.slice(0, DRY_RUN_MAX_TOOLS),
  };
}
