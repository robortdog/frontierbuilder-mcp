// Structured output (structuredContent + published outputSchema) for every tool.
// The text reply stays the human/LLM-readable version; these objects carry the same facts as
// fields so agents can write rules on them (e.g. "refuse if write_tools.length > 0").
// Pure: no Workers APIs.

import { z } from "zod";
import { ATTRIBUTION, type RadarRecord } from "./radar";
import { coverage, pageUrl, type LatencyWindow, type ServerFacts, type ServerMatch, type ServersIndex } from "./servers";
import { PACKAGE_SOURCES, type PackageFacts, type PackagesManifest } from "./packages";
import { paymentChangeOut, paymentFactsOut, paymentPeriodOut } from "./paymentfacts";
import { PAYMENT_REQUIRED_KINDS, PAYMENT_REQUIRED_KIND_DESCRIPTION, paymentRequiredKind } from "./paymentkind";

/** Every structured reply carries this exact string in `source`. */
export const SOURCE = ATTRIBUTION;

export const sourceField = z.literal(SOURCE).describe("Attribution line; cite it when you use these facts.");
export const dataDateField = z
  .string()
  .describe("YYYY-MM-DD date of the data behind this reply (radar: newest entry; MCP servers: scan date; deadlines: calendar update date).");
export const loadedFromField = z
  .enum(["live", "snapshot"])
  .describe('"live" = fetched from frontierbuilder.ai / the daily index; "snapshot" = bundled fallback copy (fetch failed).');

// ---------------------------------------------------------------------------
// Radar (AI tools)
// ---------------------------------------------------------------------------

export const radarEntrySchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  url: z.string(),
  category: z.string(),
  pricing: z.string(),
  tier: z.enum(["confirmed", "watch"]).describe('"confirmed": has user-reported pain points; "watch": new tool, no user reports yet.'),
  tracked_since: z.string().describe("YYYY-MM-DD the entry was added."),
  source: z.string(),
  source_url: z.string().describe('Link to the evidence behind the pitfalls ("" if none).'),
  evidence: z.string().describe('issue | changelog | docs | user-report | research | our-test ("" if absent).'),
  pain_points: z.array(z.string()),
  pitfall_count: z.number().int(),
  workaround: z.string(),
  claim: z.string().describe('Watch entries only: what the tool claims to do ("" otherwise).'),
});
export type RadarEntryOut = z.infer<typeof radarEntrySchema>;

export function radarEntry(r: RadarRecord): RadarEntryOut {
  return {
    id: r.id,
    name: r.name,
    url: r.url,
    category: r.category,
    pricing: r.pricing,
    tier: r.tier,
    tracked_since: r.date,
    source: r.source,
    source_url: r.source_url,
    evidence: r.evidence,
    pain_points: r.pain_points,
    pitfall_count: r.pain_points.length,
    workaround: r.workaround,
    claim: r.claim,
  };
}

/** Newest entry date, used as the radar's data date. */
export function radarDataDate(records: RadarRecord[]): string {
  let d = "";
  for (const r of records) if (r.date > d) d = r.date;
  return d;
}

export const searchRadarOutput = z.looseObject({
  query: z.string().nullable(),
  category: z.string().nullable(),
  total_tracked: z.number().int(),
  count: z.number().int(),
  results: z.array(radarEntrySchema),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

export const listCategoriesOutput = z.looseObject({
  total_tracked: z.number().int(),
  categories: z.array(z.looseObject({ category: z.string(), count: z.number().int() })),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

export const checkToolOutput = z.looseObject({
  query: z.string(),
  found: z.boolean().describe("false = not tracked on the radar (no data, not a signal either way)."),
  match_confidence: z.number().nullable().describe("0-1 fuzzy-match confidence; 1 = exact name; null when not found."),
  tool: radarEntrySchema.nullable(),
  data_date: dataDateField,
  loaded_from: loadedFromField,
  source: sourceField,
});

// ---------------------------------------------------------------------------
// MCP servers
// ---------------------------------------------------------------------------

export const recentChangesSchema = z
  .looseObject({
    from: z.string(),
    to: z.string(),
    added: z.array(z.string()),
    removed: z.array(z.string()),
    version_from: z.string().nullable(),
    version_to: z.string().nullable(),
    version_changed: z.boolean(),
  })
  .nullable()
  .describe("Tool names added/removed between two scans about 7 days apart; null when not available.");

const paymentOptionSchema = z.looseObject({
  scheme: z.string().nullable(),
  network: z.string().nullable().describe('As published: x402 v1 name ("base") or CAIP-2 id ("eip155:8453").'),
  asset: z.string().nullable().describe("Token contract / mint address as published."),
  asset_name: z.string().nullable().describe("extra.name as published."),
  asset_symbol: z.string().nullable().describe("Symbol from our short list of known stablecoin contracts; null if not on it."),
  amount_raw: z.string().nullable().describe("Amount in the asset's smallest unit as published (v1 maxAmountRequired, v2 amount)."),
  amount_field: z.enum(["amount", "maxAmountRequired"]).nullable(),
  decimals: z.number().int().nullable().describe("Token decimals when known (published extra.decimals or a known contract); null otherwise."),
  decimals_source: z.enum(["published", "known_asset"]).nullable(),
  amount: z.string().nullable().describe("amount_raw in asset units (decimal string), only when decimals are known."),
  pay_to: z.string().nullable().describe("payTo address as published."),
  resource: z.string().nullable(),
  description: z.string().nullable(),
  mime_type: z.string().nullable(),
  max_timeout_seconds: z.number().nullable(),
});

export const paymentSchema = z
  .looseObject({
    protocol: z.enum(["x402", "other"]).describe('"x402": x402Version published or PAYMENT-REQUIRED header; "other": accepts list without x402Version.'),
    version: z.number().int().nullable().describe("x402Version as published."),
    source: z.enum(["header", "body", "jsonrpc_error", "www_authenticate", "catalog"]).describe("PAYMENT-REQUIRED header (x402 v2), 402 response body (x402 v1), JSON-RPC error data (x402 MCP transport), only a WWW-Authenticate payment challenge, or the Coinbase x402 Bazaar catalog listing."),
    error: z.string().nullable(),
    challenge: z.looseObject({ scheme: z.string(), params: z.record(z.string(), z.string()) }).nullable().describe("Payment challenge from WWW-Authenticate on the 402 (e.g. the HTTP Payment scheme, x402, L402), parameters as published."),
    resource: z.string().nullable(),
    option_count: z.number().int(),
    options: z.array(paymentOptionSchema).describe("At most 10 options."),
  })
  .nullable()
  .describe("payment_required only: the payment requirements the server published in the latest scan, parsed as published. Read only: nothing was paid or signed and no keys are held. null when not parsed or not payment_required.");

export const paymentChangeSchema = z.looseObject({
  date: z.string().describe("First scan date with the new terms."),
  previous_date: z.string().describe("Last scan date with the previous terms."),
  kind: z.enum(["payment_newly_required", "payment_no_longer_required", "pay_to_changed", "network_or_asset_changed", "amount_changed"]),
  from: z.array(z.string()).nullable().describe('pay_to_changed: payTo values; network_or_asset_changed: "network asset" pairs.'),
  to: z.array(z.string()).nullable(),
  scheme: z.string().nullable(),
  network: z.string().nullable(),
  asset: z.string().nullable(),
  amount_raw_from: z.string().nullable(),
  amount_raw_to: z.string().nullable(),
  amount_from: z.string().nullable(),
  amount_to: z.string().nullable(),
  percent: z.number().nullable().describe("amount_changed: (to - from) / from * 100, two decimals."),
});

const latencyWindowSchema = z
  .looseObject({
    from: z.string(),
    to: z.string(),
    days: z.number().int().describe("Days in the window with a latency figure."),
    initialize_ms_median: z.number().nullable(),
    tools_list_ms_median: z.number().nullable(),
  })
  .nullable();

export const serverFactsSchema = z.looseObject({
  slug: z.string(),
  name: z.string(),
  registry_id: z.string(),
  url: z.string(),
  transport: z.string(),
  tracking: z.enum(["daily", "once"]).describe('"daily": re-scanned every day; "once": only scanned on 2026-12-19.'),
  last_scanned: z.string(),
  last_status: z.enum(["ok", "auth_required", "payment_required", "unreachable", "error"]).describe("payment_required = HTTP 402 with a payment offer for the caller (e.g. x402); added 2027-01-01."),
  last_status_detail: z.string().nullable(),
  last_ok: z.string().nullable().describe("Date of the last scan where tools/list answered; null if it never did."),
  auth_seen: z.enum(["none", "api_key", "oauth", "unknown"]),
  auth_evidence: z.string(),
  server_version: z.string().nullable(),
  tool_count: z.number().int().nullable().describe("null when tools/list never answered our scanner."),
  write_tools: z.array(z.string()).describe("Write-type tool names (annotations or name/description verb), including delete-type ones."),
  destructive_tools: z.array(z.string()).describe("Subset of write_tools classified destructive/delete-type."),
  suspicious_rules: z.array(z.string()).describe("Distinct suspicious-text / instruction-like rule ids hit (medium and high rules)."),
  recent_changes: recentChangesSchema,
  unstable: z.boolean().describe("Tool list differed between two back-to-back calls in the latest daily run."),
  page_url: z.string().nullable().describe("Server page on frontierbuilder.ai; null when it has no page there (most registry-wide servers)."),
  last_tool_change: z.string().nullable().describe("Date of the most recent successful scan whose tool list (names, descriptions or input schemas) differed from the previous one; null = no change seen since tracking started, or not recorded yet."),
  // Added 2026-12-29 (all nullable: older indexes lack them).
  reachable: z.boolean().nullable().describe("The latest scan got an HTTP answer (any status) or a full MCP answer; null if not recorded."),
  http_status: z.number().int().nullable().describe("HTTP status of the last response in the latest scan."),
  initialize_ms: z.number().nullable().describe("initialize latency in ms, median of latency_tries tries, from a GitHub Actions runner in one region (not the user's latency)."),
  tools_list_ms: z.number().nullable().describe("tools/list latency in ms (all pages), median of latency_tries tries, same runner."),
  latency_tries: z.number().int().nullable().describe("Tries the latency is the median of: 3 for the daily cohort, 1 for the registry-wide list."),
  uptime_7d: z
    .looseObject({
      from: z.string(),
      to: z.string(),
      days_scanned: z.number().int(),
      days_up: z.number().int(),
      pct: z.number().nullable().describe("days_up / 7 in percent, only when all 7 days were scanned; otherwise null (say 'n of m days')."),
    })
    .nullable()
    .describe("Share of daily scans in the 7 days ending on the latest scan where the server answered (ok, credentials challenge or payment offer). Never backfilled."),
  auth_check: z
    .looseObject({
      prm_ok: z.boolean().describe("OAuth protected-resource metadata (RFC 9728) parsed and names an authorization server."),
      prm_source: z.enum(["header", "well-known", "none"]).describe("Where its URL came from: the WWW-Authenticate resource_metadata hint, or the well-known path."),
      prm_url: z.string().nullable(),
      authorization_server: z.string().nullable().describe("First authorization server (issuer) the metadata names."),
      as_reachable: z.boolean().nullable().describe("Authorization server metadata (RFC 8414 / OIDC discovery) fetched and parsed; null = not checked."),
      as_metadata_url: z.string().nullable(),
      pkce_s256: z.boolean().nullable().describe("code_challenge_methods_supported includes S256; null = not determined."),
      dcr: z.boolean().nullable().describe("registration_endpoint present (dynamic client registration advertised); null = not determined."),
    })
    .nullable()
    .describe("OAuth discovery facts from read-only GETs of published metadata (no login, no client registration, no tokens). Only for servers that refused with auth_required in the latest scan; null otherwise. Facts, not a score."),
  payment_required_kind: z.enum(PAYMENT_REQUIRED_KINDS).nullable().describe(PAYMENT_REQUIRED_KIND_DESCRIPTION),
  payment_required_evidence: z.string().nullable().describe("hosting_or_quota_message only: the text in the 402 answer that decided it (e.g. DEPLOYMENT_DISABLED); null otherwise."),
  payment_scheme: z.enum(["x402", "other"]).nullable().describe("payment_required only: x402 (x402 protocol offer) or other; null otherwise. Facts only: nothing is paid."),
  answered_transport: z.string().nullable().describe("Transport that answered in the latest scan when the registry's one answered 404/405 and the other one answered; null otherwise."),
  payment: paymentSchema,
  payment_history: z
    .array(
      z.looseObject({
        from: z.string(),
        to: z.string(),
        required: z.boolean().describe("true = payment-required answer; false = answered without one."),
        pay_to: z.array(z.string()),
        options: z.array(z.looseObject({ scheme: z.string().nullable(), network: z.string().nullable(), asset: z.string().nullable(), amount_raw: z.string().nullable(), amount: z.string().nullable(), pay_to: z.string().nullable() })),
      }),
    )
    .describe("Payment terms per run of scan days, oldest first; empty unless the server answered payment-required at least once (added 2027-01-01)."),
  payment_changes: z.array(paymentChangeSchema).describe("Day-to-day payment changes with dates (payTo, network or asset, amount with percent, newly / no longer required). Facts, not a judgement."),
  description_safety: z
    .looseObject({
      ruleset_date: z.string().describe("Date the check_tool_description rule set last changed."),
      tools_checked: z.string().nullable().describe("Date of the tool list checked (latest successful tools/list)."),
      instructions_checked: z.string().nullable().describe("Date of the latest scan whose initialize instructions were checked; null = not checked yet."),
      hit_count: z.number().int().describe("Total hits; `hits` lists at most 25."),
      rules: z.array(z.string()).describe("Distinct rule ids over all hits."),
      hits: z.array(
        z.looseObject({
          rule: z.string(),
          rule_set: z.enum(["suspicious_text", "instruction_like"]),
          severity: z.enum(["high", "medium"]).nullable().describe("Audit severity; null for instruction-like rules."),
          tool: z.string().nullable().describe("Tool name; null = the server's initialize instructions."),
          where: z.string().describe('"name", "description", "param:<path>" or "instructions".'),
          excerpt: z.string().describe("Matched text with context, at most 120 characters."),
          first_seen: z.string().describe("First stored scan in which this rule matched this tool/field."),
        }),
      ),
    })
    .nullable()
    .describe("Tool-description safety scan: check_tool_description rules (medium/high and instruction-like) on every tool name, description and parameter description of the latest stored tool list and on the initialize instructions. null = no stored tool list. Pattern matches, not a judgement."),
  // Added 2027-01-01 (all nullable: older indexes lack them).
  latency_7d: latencyWindowSchema.describe("Median of the daily initialize / tools/list figures over the 7 days ending on the latest scan (one figure per scanned day, the day's last scan), from a GitHub Actions runner in one region; not the user's latency. null = no figure in the window."),
  latency_30d: latencyWindowSchema.describe("Same over 30 days. Recorded from 2027-01-01 for the registry-wide list (cohort: from its stored daily runs), never backfilled, so `days` can be below 30."),
  edge_providers: z.array(z.string()).nullable().describe('CDN / edge providers proven by a documented response header (cloudflare: CF-Ray, vercel: X-Vercel-Id, fastly: X-Served-By cache-*, cloudfront: X-Amz-Cf-Id/-Pop, netlify: X-Nf-Request-Id, fly: Fly-Request-Id, render: Rndr-Id, azure-front-door: X-Azure-Ref) in the latest scan with an HTTP answer. [] = unknown (no such header seen; not a claim that none is used). null = not recorded. No IP lookups or geolocation.'),
  edge_seen: z.string().nullable().describe("Date of the scan edge_providers comes from."),
  dry_run: z
    .looseObject({
      tool_count: z.number().int().describe("Tools whose inputSchema has a top-level dry-run / preview / confirm / validate-only style parameter (matched by parameter name)."),
      write_tool_count: z.number().int().describe("Of write_tools, how many have one."),
      destructive_tool_count: z.number().int().describe("Of destructive_tools, how many have one."),
      tools: z.array(z.looseObject({
        tool: z.string(),
        params: z.array(z.looseObject({ name: z.string(), kind: z.enum(["dry_run", "preview", "confirm", "validate_only"]) })),
      })).describe("Per tool (at most 100), the matching parameter names and kinds."),
    })
    .nullable()
    .describe("Facts from the published inputSchema of the latest stored tool list: a parameter by that name exists. Not tested: nothing says it works. null = no stored tool list."),
});
export type ServerFactsOut = z.infer<typeof serverFactsSchema>;

// Published data is ours, but read defensively so a malformed field never fails output validation.
const bool = (v: unknown) => (typeof v === "boolean" ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function serverFactsOut(s: ServerFacts): ServerFactsOut {
  const win = (w: LatencyWindow | null | undefined) =>
    w && typeof w === "object"
      ? { from: String(w.from ?? ""), to: String(w.to ?? ""), days: Number.isInteger(w.days) ? w.days : 0, initialize_ms_median: num(w.initializeMs), tools_list_ms_median: num(w.toolsListMs) }
      : null;
  const edge = s.edge && Array.isArray(s.edge.providers) ? s.edge : undefined;
  const dr = s.dryRun && typeof s.dryRun === "object" ? s.dryRun : undefined;
  return {
    slug: s.slug,
    name: s.name,
    registry_id: s.registryId,
    url: s.url,
    transport: s.transport,
    tracking: s.tracking,
    last_scanned: s.lastScanned,
    last_status: s.lastStatus,
    last_status_detail: s.lastStatusDetail ?? null,
    last_ok: s.lastOk,
    auth_seen: s.auth,
    auth_evidence: s.authEvidence,
    server_version: s.serverVersion ?? null,
    tool_count: s.toolCount,
    write_tools: s.writeTools,
    destructive_tools: s.destructiveTools,
    suspicious_rules: s.suspiciousRules,
    recent_changes: s.recent
      ? {
          from: s.recent.from,
          to: s.recent.to,
          added: s.recent.added,
          removed: s.recent.removed,
          version_from: s.recent.versionFrom ?? null,
          version_to: s.recent.versionTo ?? null,
          version_changed: s.recent.versionChanged,
        }
      : null,
    unstable: !!s.unstable,
    page_url: pageUrl(s),
    last_tool_change: typeof s.lastToolChange === "string" ? s.lastToolChange : null,
    reachable: s.reachable ?? null,
    http_status: s.httpStatus ?? null,
    initialize_ms: s.initializeMs ?? null,
    tools_list_ms: s.toolsListMs ?? null,
    latency_tries: s.initializeMs !== undefined || s.toolsListMs !== undefined ? s.latencyTries ?? 1 : null,
    uptime_7d: s.uptime7d
      ? { from: s.uptime7d.from, to: s.uptime7d.to, days_scanned: s.uptime7d.daysScanned, days_up: s.uptime7d.daysUp, pct: s.uptime7d.pct }
      : null,
    auth_check: s.authCheck
      ? {
          prm_ok: s.authCheck.prmOk === true,
          prm_source: s.authCheck.prmSource === "header" || s.authCheck.prmSource === "well-known" ? s.authCheck.prmSource : "none",
          prm_url: str(s.authCheck.prmUrl),
          authorization_server: str(s.authCheck.authorizationServer),
          as_reachable: bool(s.authCheck.asReachable),
          as_metadata_url: str(s.authCheck.asMetadataUrl),
          pkce_s256: bool(s.authCheck.pkceS256),
          dcr: bool(s.authCheck.dcr),
        }
      : null,
    payment_required_kind: paymentRequiredKind(s)?.kind ?? null,
    payment_required_evidence: paymentRequiredKind(s)?.evidence ?? null,
    payment_scheme: s.lastStatus === "payment_required" ? (s.paymentScheme === "x402" ? "x402" : "other") : null,
    answered_transport: typeof s.answeredTransport === "string" ? s.answeredTransport : null,
    payment: s.lastStatus === "payment_required" ? paymentFactsOut(s.payment) : null,
    payment_history: Array.isArray(s.paymentHistory) ? s.paymentHistory.map(paymentPeriodOut) : [],
    payment_changes: Array.isArray(s.paymentChanges) ? s.paymentChanges.map(paymentChangeOut) : [],
    description_safety: s.descriptionSafety
      ? {
          ruleset_date: String(s.descriptionSafety.rulesetDate ?? ""),
          tools_checked: str(s.descriptionSafety.toolsChecked),
          instructions_checked: str(s.descriptionSafety.instructionsChecked),
          hit_count: Number.isInteger(s.descriptionSafety.hitCount) ? s.descriptionSafety.hitCount : (s.descriptionSafety.hits ?? []).length,
          rules: Array.isArray(s.descriptionSafety.rules) ? s.descriptionSafety.rules.filter((x) => typeof x === "string") : [],
          hits: (Array.isArray(s.descriptionSafety.hits) ? s.descriptionSafety.hits : []).map((h) => ({
            rule: String(h.rule),
            rule_set: h.ruleSet === "instruction_like" ? "instruction_like" as const : "suspicious_text" as const,
            severity: h.severity === "high" || h.severity === "medium" ? h.severity : null,
            tool: str(h.tool),
            where: String(h.where ?? ""),
            excerpt: String(h.excerpt ?? "").slice(0, 120),
            first_seen: String(h.firstSeen ?? ""),
          })),
        }
      : null,
    latency_7d: win(s.latencyHistory?.d7),
    latency_30d: win(s.latencyHistory?.d30),
    edge_providers: edge ? edge.providers.filter((x) => typeof x === "string") : null,
    edge_seen: edge ? str(edge.date) : null,
    dry_run: dr
      ? {
          tool_count: Number.isInteger(dr.toolCount) ? dr.toolCount : 0,
          write_tool_count: Number.isInteger(dr.writeToolCount) ? dr.writeToolCount : 0,
          destructive_tool_count: Number.isInteger(dr.destructiveToolCount) ? dr.destructiveToolCount : 0,
          tools: (Array.isArray(dr.tools) ? dr.tools : []).map((t) => ({
            tool: String(t.tool),
            params: (Array.isArray(t.params) ? t.params : []).map((p) => ({ name: String(p.name), kind: KINDS.has(p.kind) ? p.kind : "confirm" as const })),
          })),
        }
      : null,
  };
}

const KINDS = new Set<string>(["dry_run", "preview", "confirm", "validate_only"]);

export const checkMcpServerOutput = z.looseObject({
  query: z.string(),
  found: z.boolean().describe("false = not among the servers we scanned (no data, not a signal either way)."),
  match_confidence: z.number().nullable(),
  server: serverFactsSchema.nullable(),
  other_matches: z.array(z.looseObject({ name: z.string(), url: z.string() })),
  servers_tracked: z.number().int(),
  data_date: dataDateField,
  method_url: z.string(),
  loaded_from: loadedFromField,
  source: sourceField,
});

export function checkMcpServerOut(query: string, idx: ServersIndex, match: ServerMatch | null, loadedFrom: "live" | "snapshot") {
  return {
    query,
    found: !!match,
    match_confidence: match ? Math.round(match.score * 100) / 100 : null,
    server: match ? serverFactsOut(match.server) : null,
    other_matches: match ? match.others.map((o) => ({ name: o.name, url: o.url })) : [],
    servers_tracked: coverage(idx).total,
    data_date: match ? match.server.lastScanned : idx.latestScan,
    method_url: idx.methodUrl,
    loaded_from: loadedFrom,
    source: SOURCE,
  } satisfies z.infer<typeof checkMcpServerOutput>;
}

// ---------------------------------------------------------------------------
// npm / PyPI package profiles (check_mcp_server `packages`)
// ---------------------------------------------------------------------------

const ownerChangeSchema = z.looseObject({
  seen: z.string().describe("Date we first saw the change (YYYY-MM-DD)."),
  previous: z.string().describe("Date of our previous read: the change happened between previous and seen."),
  field: z.enum(["maintainers", "publishedBy", "organization"]),
  added: z.array(z.string()).optional(),
  removed: z.array(z.string()).optional(),
  from: z.string().nullable().optional(),
  to: z.string().nullable().optional(),
});

export const packageSchema = z.looseObject({
  registry_type: z.enum(["npm", "pypi"]),
  name: z.string(),
  package_url: z.string(),
  registry_ids: z.array(z.string()).describe("Official MCP Registry server names that list this package."),
  registry_version: z.string().nullable().describe("Version named in the MCP Registry entry."),
  status: z.enum(["ok", "not_found", "error"]).describe("ok = read from npm / PyPI; not_found = HTTP 404 there; error = could not be read on the last try."),
  latest_version: z.string().nullable(),
  latest_published: z.string().nullable().describe("Publish date of the latest version (ISO 8601), from npm / PyPI."),
  first_published: z.string().nullable(),
  version_count: z.number().int().nullable(),
  releases_90d: z.number().int().nullable().describe("Versions first published in the 90 days up to as_of."),
  as_of: z.string(),
  maintainers: z.array(z.string()).describe("npm maintainers (usernames) or PyPI ownership roles."),
  published_by: z.string().nullable().describe("npm: account that published the latest version; null for PyPI."),
  trusted_publisher: z.boolean().nullable().describe("npm: latest version published via trusted publishing (OIDC); null for PyPI."),
  organization: z.string().nullable().describe("PyPI: owning organization; null for npm or none."),
  deprecated: z.string().nullable().describe("npm deprecation message of the latest version, if any."),
  owner_changes: z.array(ownerChangeSchema).describe("Maintainer / publisher changes seen between our reads (newest last)."),
  install: z.string().describe("Install command derived from the package entry (not run by us)."),
  run: z.string().describe("Run command derived from the MCP Registry runtime hint (not run by us)."),
  repository: z.looseObject({ url: z.string(), source: z.enum(["mcp-registry", "npm", "pypi"]) }).nullable(),
  last_read: z.string().nullable().describe("Date of our last successful read from npm / PyPI."),
  tracked_since: z.string(),
});
export type PackageOut = z.infer<typeof packageSchema>;

export const withPackages = {
  packages: z
    .array(packageSchema)
    .describe("npm / PyPI package profiles of the matched server (or of the queried registry ID / package name); empty when none. Facts from the official MCP Registry and npm / PyPI, no scores."),
  packages_data_date: z.string().nullable().describe("Run date of the package profiles; null when they could not be loaded."),
  packages_sources: z.array(z.looseObject({ name: z.string(), url: z.string() })).describe("Where the package facts come from; cite them."),
};

export function packageOut(p: PackageFacts): PackageOut {
  return {
    registry_type: p.registryType,
    name: p.name,
    package_url: p.packageUrl,
    registry_ids: p.registryIds,
    registry_version: p.registryVersion ?? null,
    status: p.status,
    latest_version: p.latestVersion,
    latest_published: p.latestPublished,
    first_published: p.firstPublished,
    version_count: p.versionCount,
    releases_90d: p.releases90d,
    as_of: p.asOf,
    maintainers: p.maintainers,
    published_by: p.publishedBy ?? null,
    trusted_publisher: p.registryType === "npm" ? !!p.trustedPublisher : null,
    organization: p.organization ?? null,
    deprecated: p.deprecated ?? null,
    owner_changes: p.ownerChanges.map((c) => ({ ...c })),
    install: p.install,
    run: p.run,
    repository: p.repository,
    last_read: p.lastRead,
    tracked_since: p.trackedSince,
  };
}

export function packagesOut(list: PackageFacts[], m: PackagesManifest | null) {
  return {
    packages: list.map(packageOut),
    packages_data_date: m?.latestRun ?? null,
    packages_sources: PACKAGE_SOURCES,
  };
}
