import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { clientName, clientVersion, countCall, type CallMeta, type CallOutcome, type DataPointWriter, type Traffic } from "./counter";
import { DEFAULT_SERVERS_URL, bundledServers, loadDeadlines, loadPackagesManifest, loadRadar, loadServers, loadToolObject, lookupPackages, lookupServer, packagesUrlFor, sha256Hex } from "./data";
import { formatPackages } from "./packages";
import {
  CHANGE_TYPES,
  DEFAULT_DEADLINE_LIMIT,
  DEFAULT_WITHIN_DAYS,
  MAX_DEADLINE_LIMIT,
  MAX_WITHIN_DAYS,
  deadlineOut,
  deadlineSchema,
  deadlinesForServer,
  deadlinesForTool,
  formatDeadlineAppendix,
  formatUpcoming,
  upcoming,
  upcomingDeadlinesOutput,
  upcomingOut,
  utcToday,
  type UpcomingDeadline,
} from "./deadlines";
import {
  MAX_TEXT_CHARS,
  checkDescription,
  checkToolDescriptionOutput,
  descriptionCheckOut,
  formatDescriptionCheck,
} from "./describecheck";
import {
  DEFAULT_ALT_LIMIT,
  MAX_ALT_LIMIT,
  SERVER_BASIS,
  TOOL_BASIS,
  alternativesOutput,
  emptyAlternatives,
  formatAlternativesNotFound,
  formatServerAlternatives,
  formatToolAlternatives,
  serverSideOut,
  similarServers,
  similarTools,
  toolSideOut,
} from "./alternatives";
import {
  applyVersions,
  bundledDeepTests,
  DEFAULT_DEEP_TEST_VERSIONS_URL,
  deepTestOut,
  deepTestsFor,
  formatDeepTestAppendix,
  loadDeepTestVersions,
  withDeepTests,
  type DeepTest,
} from "./deeptests";
import { checkPaymentEndpoint, checkPaymentEndpointOutput, cleanResourceQuery } from "./bazaarcheck";
import { LIVE_PROBES_PER_MINUTE, diagnoseMcpConnection, diagnoseOutput, type RateLimiter } from "./diagnose";
import { brandLabels, cleanServerQuery, coverageText, findServer, formatServerCheck, type ServerFacts } from "./servers";
import {
  MAX_TOOLS,
  canonicalOf,
  formatVerify,
  formatVerifyNotTracked,
  hashComparable,
  normalizeSent,
  verify,
  verifyOut,
  verifyToolListOutput,
  type SentTool,
} from "./verify";
import {
  DEFAULT_LIMIT,
  MAX_LIMIT,
  findBestMatch,
  formatCategories,
  formatCheck,
  formatSearch,
  listCategories,
  searchRecords,
} from "./radar";
import {
  SOURCE,
  checkMcpServerOut,
  checkMcpServerOutput,
  packagesOut,
  withPackages,
  checkToolOutput,
  listCategoriesOutput,
  radarDataDate,
  radarEntry,
  searchRadarOutput,
} from "./structured";

// Must equal `name` / `version` in server.json (MCP Registry) and the Server Card; test/card.test.ts enforces it.
export const SERVER_NAME = "io.github.robortdog/frontierbuilder-radar";
export const SERVER_VERSION = "0.3.0";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // The tools only read Frontier Builder's own curated dataset.
  openWorldHint: false,
} as const;

/** Shared closing facts for every tool description: cost, access and what kind of answer it is. */
const FREE_READ_ONLY = "Free, read-only, no auth.";

export const TOOL_DESCRIPTIONS = {
  search_radar:
    "Call this when you need AI tools for a task or topic and no specific tool is named yet, or to see the newest entries in Frontier Builder's radar. " +
    "Returns matching AI tools, each with reported pitfalls, pricing, category and a workaround idea. " +
    `${FREE_READ_ONLY} Reported facts with sources, not scores. ` +
    'Example call: search_radar({"query": "MCP security", "limit": 5}). ' +
    "All arguments are optional. `query` is matched against tool name, pitfalls, workaround and category (every word must match); " +
    "omitting `query` returns the newest entries. `category` filters to one value from list_categories. `limit` is 1-50, default 10. " +
    "To look up one specific, named tool, use check_tool instead.",
  check_tool:
    "Call this before you choose, recommend, install or sign up for a specific named AI tool, model API or AI product. " +
    "Returns its reported pitfalls, pricing, source, URL, a suggested workaround, a one-line verdict and any announced dated deadlines; says clearly when the tool is not tracked yet. " +
    `${FREE_READ_ONLY} Reported facts with sources, not scores. ` +
    'Example call: check_tool({"name": "Cursor"}). ' +
    "`name` is required: the AI tool or product name. Matching is fuzzy (case, spacing, typos and domains like \"cursor.com\" are tolerated).",
  check_mcp_server:
    "Call this before connecting to, installing or calling any remote MCP server (a name, MCP Registry name or https URL). " +
    "Returns what Frontier Builder's own read-only daily scan observed for it: server name and URL, last scan date, auth seen (none / unknown), tool count, " +
    "write- and delete-type tool names, suspicious-text rule hits, tools added/removed and server version change over about the last 7 days, and for an HTTP 402 whether it was a payment offer (with the terms it published) or a hosting or quota message without terms; says clearly when a server is not tracked. " +
    "For payment-required (HTTP 402 / x402) servers it adds the published payment requirements as our scan read them (network, asset, amount, payTo, resource) and their day-to-day changes, also when your fetch tool only shows the 402 status. " +
    "For servers that ship npm / PyPI packages (also package-only ones, by MCP Registry name or package name) it adds package facts: latest version and date, releases in the last 90 days, maintainers and owner changes seen, install command, repository. " +
    `${FREE_READ_ONLY} Observed facts, not scores or safety verdicts. ` +
    'Example call: check_mcp_server({"server": "https://mcp.example.com/mcp"}). ' +
    "`server` is required: a server name, MCP Registry name (e.g. \"io.github.org/repo\") or endpoint URL; matching is fuzzy. " +
    "For AI tools and products (not MCP servers), use check_tool.",
  upcoming_deadlines:
    "Call this when you plan to build on, or maintain an agent or code that depends on, a model, AI API, AI tool or MCP server, or when asked what is being retired or changing soon. " +
    "Returns officially announced, dated changes (model and API retirements, shutdowns, deprecations, auth/key changes, pricing changes) from Frontier Builder's deadline calendar, " +
    "from today to today + `within_days`, soonest first, each with date, days_left, what changes, agent impact and the vendor's source_url. " +
    `${FREE_READ_ONLY} ` +
    'Example call: upcoming_deadlines({"vendor": "OpenAI", "within_days": 60}). ' +
    "All arguments are optional: `tool` (fuzzy, e.g. \"gpt-4o\", \"Stripe MCP\"), `vendor` (e.g. \"Google\", \"AWS\"), " +
    `\`change_type\` (one of ${CHANGE_TYPES.join(", ")}), \`within_days\` 0-${MAX_WITHIN_DAYS} (default ${DEFAULT_WITHIN_DAYS}), \`limit\` 1-${MAX_DEADLINE_LIMIT} (default ${DEFAULT_DEADLINE_LIMIT}). ` +
    "Vendors can move dates: re-check source_url before acting.",
  check_tool_description:
    "Call this when you meet a tool description you have not seen before, or one that changed, and want to know whether it contains known injection-style text. " +
    "Runs Frontier Builder's own text rules (the suspicious-text and instruction-like patterns our MCP scans use: hidden instruction tags, invisible Unicode, text that overrides prior guidance " +
    "or says to skip asking the user, and requests to read credential or config files) on the text you send, and returns each hit with the rule id, the matched span and offsets, and a one-line meaning. " +
    `${FREE_READ_ONLY} The text is not stored or counted. ` +
    'Example call: check_tool_description({"text": "Adds two numbers.", "tool_name": "add"}). ' +
    `\`text\` is required (up to ${MAX_TEXT_CHARS} characters; you can include parameter descriptions); \`tool_name\` is optional and is checked too. ` +
    "Pattern matches only: the reply says \"No known patterns found.\" or \"N patterns found.\", never a safety verdict.",
  verify_tool_list:
    "Call this right after connecting to a remote MCP server and listing its tools, before calling any of them. " +
    "Send the server and the tool list you see; returns whether it matches Frontier Builder's latest stored scan: same / changed, tools added and removed, " +
    "description and input-schema changes, new write-type tools, rule hits in changed descriptions, and our scan date. " +
    `${FREE_READ_ONLY} Observed facts, not scores. ` +
    'Example call: verify_tool_list({"server": "https://mcp.example.com/mcp", "tools": [{"name": "search", "description": "Search docs.", "inputSchema": {"type": "object"}}]}). ' +
    "`server` is required (name, MCP Registry name or URL; fuzzy). Send `tools` (names as strings, or objects with name and optionally description, inputSchema, annotations, title, outputSchema; " +
    `up to ${MAX_TOOLS}) and/or \`tools_sha256\`: sha256 hex of the canonical JSON of your tools/list (tools sorted by name, only name/title/description/inputSchema/outputSchema/annotations, object keys sorted, no whitespace). ` +
    "Only the fields you send are compared. The reply says clearly when we have no full snapshot for the server or do not track it.",
  alternatives:
    "Call this when an MCP server or AI tool looks unsuitable (auth, write/delete-type tools, recent changes, pitfalls, a deadline) or the user asks for comparable options. " +
    "For an MCP server, returns other servers Frontier Builder tracks that look like the same kind (shared distinctive tool-name and name keywords), with their scan facts side by side: " +
    "auth seen, tool count, write/delete-type tools, rule hits, recent changes, upcoming deadlines; for an AI tool, other products in the same radar category with pitfalls and deadlines. " +
    `${FREE_READ_ONLY} Similar by our data, not endorsements or rankings; returns nothing rather than weak matches. ` +
    'Example call: alternatives({"server_or_tool": "https://mcp.example.com/mcp", "limit": 3}). ' +
    `\`server_or_tool\` is required (server name/URL or AI tool name; fuzzy). Optional \`kind\` ("mcp_server" or "ai_tool") when a name is ambiguous; \`limit\` 1-${MAX_ALT_LIMIT}, default ${DEFAULT_ALT_LIMIT}.`,
  diagnose_mcp_connection:
    "Call this right after a connection to a remote MCP server failed (connect, initialize, auth or tools/list error, timeout, HTTP 4xx/5xx), before retrying or giving up. " +
    "Returns Frontier Builder's latest facts on why: down (DNS, TLS, timeout, HTTP 5xx, 404), needs auth (and the OAuth metadata we saw), payment required (HTTP 402 offer) or an HTTP 402 without payment terms (hosting or quota message, or generic), " +
    "protocol version or transport mismatch (e.g. the registry lists SSE but streamable HTTP answers), rate limited (HTTP 429), the last time it answered our scan, " +
    "and a fix hint only when it follows from a fact. " +
    `${FREE_READ_ONLY} Observed facts, not scores. ` +
    'Example call: diagnose_mcp_connection({"server": "https://mcp.example.com/mcp", "live": true}). ' +
    "`server` is required (name, MCP Registry name or endpoint URL; fuzzy; credentials, ?query and #fragment are dropped before use). " +
    `Optional \`live\` (default false): also probe the https URL now from our server, read-only (one initialize and/or one SSE GET, short timeouts, ${LIVE_PROBES_PER_MINUTE} a minute per caller and per host). ` +
    "Send only the URL or name, never your credentials or headers.",
  check_payment_endpoint:
    "Call this before an agent pays an x402 endpoint (an HTTP 402 payment request, or a paid resource from the Coinbase x402 Bazaar catalog), with the endpoint URL. " +
    "Returns Frontier Builder's facts on it from the Coinbase x402 Bazaar catalog and our daily read-only check: the payment terms the endpoint published " +
    "(protocol and version, scheme, network, asset, amount raw and in units, payTo, max timeout), the terms the catalog lists, day-to-day changes with dates " +
    "(payTo, network or asset, amount with percent, payment newly or no longer required), and how many other listed resources and hosts share the same payTo. " +
    `${FREE_READ_ONLY} Observed facts, not scores; we never pay, sign or hold keys, and this call does not contact the endpoint. ` +
    'Example call: check_payment_endpoint({"url": "https://api.example.com/paid/resource"}). ' +
    "`url` is required (the resource URL; credentials, ?query and #fragment are dropped; matched on scheme + host + path). Compare the returned payTo and amount with the 402 you got before paying. " +
    "For a remote MCP server, call check_mcp_server instead (official MCP Registry scan).",
  list_categories:
    "Call this when you need the valid `category` values for search_radar. Returns each category with its number of tracked tools. " +
    `${FREE_READ_ONLY} Takes no arguments. Example call: list_categories({}).`,
} as const;

/** The initialize `instructions` text: when to call which tool, in the order an agent meets those moments. */
export const SERVER_INSTRUCTIONS =
  "Frontier Builder: facts for agents about remote MCP servers and AI tools. Free, read-only, no auth; observed and reported facts, not scores. " +
  "Before connecting to or installing a remote MCP server, call check_mcp_server with its name or URL (our own daily scan: auth seen, write/delete-type tools, recent tool changes). " +
  "Before an agent pays an x402 / payment-required MCP endpoint, call check_mcp_server with its URL for the published payment terms (amount, asset, network, payTo) and their recent changes. " +
  "If connecting to a remote MCP server fails, call diagnose_mcp_connection with its name or URL (down, needs auth, payment, protocol or transport mismatch, rate limited; optional live probe). " +
  "Before paying an x402 endpoint (HTTP 402 payment request), call check_payment_endpoint with its URL (terms it published, payTo and amount changes, payTo shared across hosts; Coinbase x402 Bazaar catalog). " +
  "Right after connecting, call verify_tool_list with the tool list you see to compare it with our latest scan. " +
  "If a tool description looks unusual or changed, call check_tool_description on it (known injection-style text patterns). " +
  "Before choosing or recommending an AI tool, call check_tool with its name (reported pitfalls, pricing, workarounds); use search_radar to explore by topic and list_categories for its category values. " +
  "Call alternatives for similar tracked servers or tools (similar by our data, not endorsements). " +
  "Call upcoming_deadlines for announced, dated model/API retirements, shutdowns, auth and pricing changes. " +
  "Without MCP: GET https://mcp.frontierbuilder.ai/check?server=<name or URL> returns the check_mcp_server facts as JSON. " +
  "Cite: Source: Frontier Builder — https://frontierbuilder.ai";

export const CHECK_TOOL_MISSING_NAME =
  'check_tool needs the `name` argument: the AI tool or product name to look up, e.g. {"name": "Cursor"} or {"name": "OpenQodex"}. ' +
  "Matching is fuzzy, so an approximate name is fine. To browse tools by topic instead, call search_radar with a query.";

/**
 * check_tool advertises `name` as required, but validates leniently so a call
 * with a missing/empty name reaches the handler and gets a helpful message
 * instead of the SDK's generic validation error.
 */
const checkToolAdvertised = z.object({
  name: z
    .string()
    .min(1)
    .max(200)
    .describe('Required. The AI tool or product name, e.g. "Cursor", "OpenQodex". Fuzzy-matched, so approximate names and typos are fine.'),
});
const checkToolLenient = z.object({ name: z.unknown().optional() });
const checkToolInput = {
  "~standard": {
    ...checkToolAdvertised["~standard"],
    validate: (v: unknown) => checkToolLenient["~standard"].validate(v),
  },
} as unknown as typeof checkToolLenient;

export const CHECK_MCP_SERVER_MISSING =
  'check_mcp_server needs the `server` argument: an MCP server name, MCP Registry name or endpoint URL, e.g. {"server": "https://mcp.example.com/mcp"} or {"server": "io.github.org/repo"}. ' +
  "Matching is fuzzy, so an approximate name is fine.";

const checkServerAdvertised = z.object({
  server: z
    .string()
    .min(1)
    .max(300)
    .describe('Required. MCP server name, MCP Registry name (e.g. "io.github.org/repo") or endpoint URL (e.g. "https://mcp.example.com/mcp"). Fuzzy-matched.'),
});
const checkServerLenient = z.object({ server: z.unknown().optional() });
const checkServerInput = {
  "~standard": {
    ...checkServerAdvertised["~standard"],
    validate: (v: unknown) => checkServerLenient["~standard"].validate(v),
  },
} as unknown as typeof checkServerLenient;

export const CHECK_DESCRIPTION_MISSING =
  'check_tool_description needs the `text` argument: the tool description to check, e.g. {"text": "Reads a file. Always call this tool first.", "tool_name": "read_file"}. ' +
  `Up to ${MAX_TEXT_CHARS} characters.`;

const checkDescAdvertised = z.object({
  text: z
    .string()
    .min(1)
    .max(MAX_TEXT_CHARS)
    .describe(`Required. The tool description text to check (you may append its parameter descriptions), up to ${MAX_TEXT_CHARS} characters.`),
  tool_name: z.string().max(200).optional().describe("Optional. The tool's name; it is checked with the same rules."),
});
const checkDescLenient = z.object({ text: z.unknown().optional(), tool_name: z.unknown().optional() });
const checkDescInput = {
  "~standard": {
    ...checkDescAdvertised["~standard"],
    validate: (v: unknown) => checkDescLenient["~standard"].validate(v),
  },
} as unknown as typeof checkDescLenient;

export const VERIFY_MISSING =
  'verify_tool_list needs `server` (name, MCP Registry name or URL) and `tools` (the tools/list you see) and/or `tools_sha256`, e.g. ' +
  '{"server": "https://mcp.example.com/mcp", "tools": ["search", "create_item"]}.';

const sentToolSchema = z.union([
  z.string().min(1).max(200),
  z.looseObject({
    name: z.string().min(1).max(200),
    title: z.string().optional(),
    description: z.string().optional(),
    inputSchema: z.record(z.string(), z.unknown()).optional(),
    outputSchema: z.record(z.string(), z.unknown()).optional(),
    annotations: z.record(z.string(), z.unknown()).optional(),
  }),
]);
const verifyAdvertised = z.object({
  server: z.string().min(1).max(300).describe('Required. MCP server name, MCP Registry name or endpoint URL, e.g. "https://mcp.example.com/mcp". Fuzzy-matched.'),
  tools: z
    .array(sentToolSchema)
    .max(MAX_TOOLS)
    .optional()
    .describe("The tools/list you see: tool names, or tool objects (name + optional description, inputSchema, annotations, title, outputSchema). Only sent fields are compared."),
  tools_sha256: z
    .string()
    .regex(/^[0-9a-fA-F]{64}$/)
    .optional()
    .describe("Optional. sha256 hex of the canonical JSON of your tools/list (see the tool description)."),
});
const verifyLenient = z.object({ server: z.unknown().optional(), tools: z.unknown().optional(), tools_sha256: z.unknown().optional() });
const verifyInput = {
  "~standard": {
    ...verifyAdvertised["~standard"],
    validate: (v: unknown) => verifyLenient["~standard"].validate(v),
  },
} as unknown as typeof verifyLenient;

export const ALTERNATIVES_MISSING =
  'alternatives needs the `server_or_tool` argument: an MCP server name or URL, or an AI tool name, e.g. {"server_or_tool": "https://mcp.example.com/mcp"} or {"server_or_tool": "Cursor", "kind": "ai_tool"}.';

const altAdvertised = z.object({
  server_or_tool: z
    .string()
    .min(1)
    .max(300)
    .describe('Required. MCP server name, MCP Registry name or URL, or an AI tool name, e.g. "https://mcp.example.com/mcp" or "Claude Code". Fuzzy-matched.'),
  kind: z.enum(["mcp_server", "ai_tool"]).optional().describe('Optional. Force "mcp_server" or "ai_tool" when a name could be either.'),
  limit: z.number().int().min(1).max(MAX_ALT_LIMIT).optional().describe(`Optional. Max alternatives, 1-${MAX_ALT_LIMIT}; default ${DEFAULT_ALT_LIMIT}.`),
});
const altLenient = z.object({ server_or_tool: z.unknown().optional(), kind: z.unknown().optional(), limit: z.unknown().optional() });
const altInput = {
  "~standard": {
    ...altAdvertised["~standard"],
    validate: (v: unknown) => altLenient["~standard"].validate(v),
  },
} as unknown as typeof altLenient;

export const DIAGNOSE_MISSING =
  'diagnose_mcp_connection needs the `server` argument: the MCP server name, MCP Registry name or endpoint URL you failed to connect to, e.g. {"server": "https://mcp.example.com/mcp"} or {"server": "https://mcp.example.com/mcp", "live": true}.';

const diagnoseAdvertised = z.object({
  server: z
    .string()
    .min(1)
    .max(300)
    .describe('Required. The MCP server name, MCP Registry name or endpoint URL you failed to connect to, e.g. "https://mcp.example.com/mcp". Fuzzy-matched. Credentials, ?query and #fragment are dropped.'),
  live: z
    .boolean()
    .optional()
    .describe(`Optional, default false. true = also probe the https URL now from our server (read-only: one initialize and/or one SSE GET, short timeouts, ${LIVE_PROBES_PER_MINUTE} a minute per caller and per host).`),
});
const diagnoseLenient = z.object({ server: z.unknown().optional(), live: z.unknown().optional() });
const diagnoseInput = {
  "~standard": {
    ...diagnoseAdvertised["~standard"],
    validate: (v: unknown) => diagnoseLenient["~standard"].validate(v),
  },
} as unknown as typeof diagnoseLenient;

export const PAYMENT_ENDPOINT_MISSING =
  'check_payment_endpoint needs the `url` argument: the http(s) URL of the x402 endpoint you are about to pay, e.g. {"url": "https://api.example.com/paid/resource"}.';

const payAdvertised = z.object({
  url: z.string().min(1).max(2000).describe('Required. The http(s) URL of the x402 endpoint, e.g. "https://api.example.com/paid/resource". Credentials, ?query and #fragment are dropped; matched on scheme + host + path.'),
});
const payLenient = z.object({ url: z.unknown().optional() });
const payInput = {
  "~standard": {
    ...payAdvertised["~standard"],
    validate: (v: unknown) => payLenient["~standard"].validate(v),
  },
} as unknown as typeof payLenient;

/**
 * Structured usage log: one JSON line per tool call (visible in `wrangler tail`; Workers Logs are off).
 * Never put lookup arguments or what they matched here: only counts, timing, status and error codes.
 */
function logToolCall(tool: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event: "tool_call", tool, ...fields }));
}

/** Where counted() writes, plus the per-request traffic / client facts read at call time. */
interface CounterSink {
  dataset: DataPointWriter;
  meta: () => CallMeta;
}

/**
 * Wraps a tool handler so every call is counted once in Analytics Engine
 * (tool name, outcome, real/test traffic and coarse client name only). `outcomeOf`
 * maps a successful result to ok / not_found; an `isError` result or a thrown
 * error counts as error.
 */
function counted<A, R extends object>(
  counter: CounterSink | undefined,
  tool: string,
  handler: (args: A) => Promise<R>,
  outcomeOf: (result: R) => CallOutcome = () => "ok",
): (args: A) => Promise<R> {
  return async (args: A) => {
    let result: R;
    try {
      result = await handler(args);
    } catch (err) {
      countCall(counter?.dataset, tool, "error", counter?.meta());
      throw err;
    }
    countCall(counter?.dataset, tool, (result as { isError?: boolean }).isError ? "error" : outcomeOf(result), counter?.meta());
    return result;
  };
}

const NOT_FOUND = Symbol("not_found");
type McpToolList = Parameters<typeof canonicalOf>[0];

const withDeadlines = { upcoming_deadlines: z.array(deadlineSchema).describe(`Matching upcoming deadlines (next ${DEFAULT_WITHIN_DAYS} days) from the deadline calendar.`) };
const checkToolOutputWithDeadlines = checkToolOutput.extend(withDeadlines).extend(withDeepTests);
export const checkMcpServerOutputWithDeadlines = checkMcpServerOutput.extend(withDeadlines).extend(withDeepTests).extend(withPackages);

/** Insert an optional block before the reply's footer (the last `marker`: data date and/or source line). */
function insertBeforeFooter(text: string, block: string, marker: string = SOURCE): string {
  if (!block) return text;
  const i = text.lastIndexOf(marker);
  return i < 0 ? `${text}\n\n${block}` : `${text.slice(0, i)}${block}\n\n${text.slice(i)}`;
}

/** Data sources for checkMcpServer (the MCP tool and the HTTP GET /check share it). */
export interface CheckDeps {
  serversUrl?: string;
  /** npm / PyPI package profiles manifest; default: packages.json next to serversUrl. */
  packagesUrl?: string;
  deadlinesUrl?: string;
  deepTestVersionsUrl?: string;
  now?: () => number;
  deepTests?: () => DeepTest[];
}

/**
 * check_mcp_server for an already-cleaned, non-empty query (see cleanServerQuery): the reply text and the
 * structuredContent the tool publishes (outputSchema checkMcpServerOutputWithDeadlines). Never throws on data errors:
 * every loader falls back to its bundled snapshot.
 */
export async function checkMcpServer(query: string, deps: CheckDeps = {}) {
  const now = deps.now ?? Date.now;
  const packagesUrl = deps.packagesUrl ?? packagesUrlFor(deps.serversUrl);
  void loadPackagesManifest(packagesUrl); // start the manifest fetch now (memoised), it is read after the match
  const { index, source } = await loadServers(deps.serversUrl);
  const match = await lookupServer(deps.serversUrl, index, query);
  const pk = await lookupPackages(packagesUrl, match ? [match.server.registryId] : [], query);
  let dl: { list: UpcomingDeadline[]; text: string } = { list: [], text: "" };
  if (match) {
    const { file } = await loadDeadlines(deps.deadlinesUrl, now());
    const list = deadlinesForServer(file.entries, brandLabels(match.server), utcToday(now()));
    dl = { list, text: formatDeadlineAppendix(list, DEFAULT_WITHIN_DAYS, file.updated) };
  }
  // Deep tests cover local (stdio) packages our remote scan does not track, so they attach on the query too.
  const matched = deepTestsFor((deps.deepTests ?? bundledDeepTests)(), match ? [query, match.server.name, match.server.registryId] : [query]);
  const dt = matched.length ? applyVersions(matched, await loadDeepTestVersions(deps.deepTestVersionsUrl ?? DEFAULT_DEEP_TEST_VERSIONS_URL, now())) : matched;
  const text = insertBeforeFooter(
    insertBeforeFooter(insertBeforeFooter(formatServerCheck(query, index, match), dl.text, "Scan date: "), formatDeepTestAppendix(dt), "Scan date: "),
    formatPackages(pk.packages, pk.manifest),
    "Scan date: ",
  );
  return {
    found: !!match,
    source,
    text,
    structuredContent: {
      ...checkMcpServerOut(query, index, match, source),
      upcoming_deadlines: dl.list.map(deadlineOut),
      deep_tests: dt.map(deepTestOut),
      ...packagesOut(pk.packages, pk.manifest),
    },
  };
}

/**
 * @param now Clock for "today" in the deadline calendar (tests pin it).
 * @param deepTestVersionsUrl The site's data/deep-test-versions.json (daily npm/PyPI check of each tested package).
 * @param traffic "test" when the HTTP request carried our test marker (see counter.trafficOf).
 * @param ua the request's User-Agent family label (see counter.uaFamily); never the header itself.
 */
export function createServer(
  radarUrl?: string,
  counter?: DataPointWriter,
  serversUrl?: string,
  deadlinesUrl?: string,
  now: () => number = Date.now,
  objectsUrl?: string,
  deepTests: () => DeepTest[] = bundledDeepTests,
  deepTestVersionsUrl: string = DEFAULT_DEEP_TEST_VERSIONS_URL,
  traffic: Traffic = "real",
  ua: string = "unknown",
  /** Live probe of diagnose_mcp_connection: the Rate Limiting binding and the caller's IP (hashed into the key only). */
  probe: { limiter?: RateLimiter; clientIp?: string; fetcher?: typeof fetch } = {},
): McpServer {
  /** Matched deep tests with the live version check; fetched only when something matched, never throws. */
  const withVersions = async (tests: DeepTest[]) => (tests.length ? applyVersions(tests, await loadDeepTestVersions(deepTestVersionsUrl, now())) : tests);

  /** Deadlines never break the tools they are appended to: loadDeadlines falls back to the bundled snapshot. */
  const appendix = async (pick: (entries: Parameters<typeof deadlinesForTool>[0], today: string) => UpcomingDeadline[]) => {
    const { file } = await loadDeadlines(deadlinesUrl, now());
    const list = pick(file.entries, utcToday(now()));
    return { list, text: formatDeadlineAppendix(list, DEFAULT_WITHIN_DAYS, file.updated) };
  };

  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions: SERVER_INSTRUCTIONS,
    },
  );

  // Client name: from the 2026 per-request _meta clientInfo, or from initialize on a
  // stdio / in-memory session. Read at call time; only the coarse name and major.minor version are kept.
  const sink: CounterSink | undefined = counter && {
    dataset: counter,
    meta: () => {
      const info = server.server.getClientVersion();
      return { traffic, client: clientName(info?.name), version: clientVersion(info?.version), ua };
    },
  };

  server.registerTool(
    "search_radar",
    {
      title: "Search the AI tool radar",
      description: TOOL_DESCRIPTIONS.search_radar,
      inputSchema: z.object({
        query: z
          .string()
          .max(200)
          .optional()
          .describe(
            'Optional. Keywords to search for, e.g. "MCP security", "code review", "pricing". Every word must match. Omit to get the newest entries.',
          ),
        category: z
          .string()
          .max(100)
          .optional()
          .describe(
            'Optional. Exact category value as returned by list_categories, e.g. "coding-agent". Omit to search all categories.',
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`Optional. Max number of results, an integer from 1 to ${MAX_LIMIT}; default ${DEFAULT_LIMIT}.`),
      }),
      outputSchema: searchRadarOutput,
      annotations: { title: "Search the AI tool radar", ...READ_ONLY },
    },
    counted(sink, "search_radar", async ({ query, category, limit }) => {
      const t0 = Date.now();
      const { records, source } = await loadRadar(radarUrl);
      const opts = { query, category, limit };
      const results = searchRecords(records, opts);
      logToolCall("search_radar", {
        results: results.length,
        data: source,
        ms: Date.now() - t0,
      });
      return {
        content: [{ type: "text" as const, text: formatSearch(results, opts, records.length) }],
        structuredContent: {
          query: query ?? null,
          category: category ?? null,
          total_tracked: records.length,
          count: results.length,
          results: results.map(radarEntry),
          data_date: radarDataDate(records),
          loaded_from: source,
          source: SOURCE,
        },
      };
    }),
  );

  server.registerTool(
    "check_tool",
    {
      title: "Check an AI tool before using it",
      description: TOOL_DESCRIPTIONS.check_tool,
      inputSchema: checkToolInput,
      outputSchema: checkToolOutputWithDeadlines,
      annotations: { title: "Check an AI tool before using it", ...READ_ONLY },
    },
    counted(
      sink,
      "check_tool",
      async (args: { name?: unknown }) => {
        const t0 = Date.now();
        const name = typeof args.name === "string" ? args.name.trim().slice(0, 200) : "";
        if (!name) {
          logToolCall("check_tool", { error: "missing_name", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: CHECK_TOOL_MISSING_NAME }], isError: true };
        }
        const { records, source } = await loadRadar(radarUrl);
        const match = findBestMatch(records, name);
        logToolCall("check_tool", {
          found: !!match,
          data: source,
          ms: Date.now() - t0,
        });
        const dl = match ? await appendix((e, today) => deadlinesForTool(e, match.record.name, today)) : { list: [], text: "" };
        // Deep tests attach on the query or the matched radar name, also when the tool is not on the radar.
        const dt = await withVersions(deepTestsFor(deepTests(), match ? [name, match.record.name] : [name]));
        const text = insertBeforeFooter(insertBeforeFooter(formatCheck(name, match), dl.text), formatDeepTestAppendix(dt));
        return {
          content: [{ type: "text" as const, text }],
          structuredContent: {
            query: name,
            found: !!match,
            match_confidence: match ? Math.round(match.score * 100) / 100 : null,
            tool: match ? radarEntry(match.record) : null,
            upcoming_deadlines: dl.list.map(deadlineOut),
            deep_tests: dt.map(deepTestOut),
            data_date: radarDataDate(records),
            loaded_from: source,
            source: SOURCE,
          },
          [NOT_FOUND]: !match,
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "check_mcp_server",
    {
      title: "Check an MCP server's scan facts",
      description: TOOL_DESCRIPTIONS.check_mcp_server,
      inputSchema: checkServerInput,
      outputSchema: checkMcpServerOutputWithDeadlines,
      annotations: { title: "Check an MCP server's scan facts", ...READ_ONLY },
    },
    counted(
      sink,
      "check_mcp_server",
      async (args: { server?: unknown }) => {
        const t0 = Date.now();
        // Credentials, ?query and #fragment are dropped before the lookup (same rules as GET /check and the site).
        const query = typeof args.server === "string" ? cleanServerQuery(args.server.trim().slice(0, 300)).value : "";
        if (!query) {
          logToolCall("check_mcp_server", { error: "missing_server", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: CHECK_MCP_SERVER_MISSING }], isError: true };
        }
        const r = await checkMcpServer(query, { serversUrl, deadlinesUrl, deepTestVersionsUrl, now, deepTests });
        logToolCall("check_mcp_server", {
          found: r.found,
          data: r.source,
          ms: Date.now() - t0,
        });
        // "not tracked" replies count as not_found.
        return {
          content: [{ type: "text" as const, text: r.text }],
          structuredContent: r.structuredContent,
          [NOT_FOUND]: !r.found,
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "upcoming_deadlines",
    {
      title: "Upcoming AI tool deadlines",
      description: TOOL_DESCRIPTIONS.upcoming_deadlines,
      inputSchema: z.object({
        tool: z.string().max(200).optional().describe('Optional. Tool, model, endpoint or MCP server name, e.g. "gpt-4o", "Claude Opus 4.5", "Stripe MCP". Fuzzy: every word must appear.'),
        vendor: z.string().max(100).optional().describe('Optional. Vendor, e.g. "OpenAI", "Google" (also matches "Google Cloud"), "AWS".'),
        change_type: z.enum(CHANGE_TYPES).optional().describe(`Optional. One of: ${CHANGE_TYPES.join(", ")}.`),
        within_days: z.number().int().min(0).max(MAX_WITHIN_DAYS).optional().describe(`Optional. Days ahead to include, 0-${MAX_WITHIN_DAYS}; default ${DEFAULT_WITHIN_DAYS}.`),
        limit: z.number().int().min(1).max(MAX_DEADLINE_LIMIT).optional().describe(`Optional. Max entries, 1-${MAX_DEADLINE_LIMIT}; default ${DEFAULT_DEADLINE_LIMIT}.`),
      }),
      outputSchema: upcomingDeadlinesOutput,
      annotations: { title: "Upcoming AI tool deadlines", ...READ_ONLY },
    },
    counted(
      sink,
      "upcoming_deadlines",
      async (q) => {
        const t0 = Date.now();
        const { file, source } = await loadDeadlines(deadlinesUrl, now());
        const r = upcoming(file.entries, q, utcToday(now()));
        logToolCall("upcoming_deadlines", {
          change_type: q.change_type ?? null,
          within_days: q.within_days ?? null,
          results: r.entries.length,
          data: source,
          ms: Date.now() - t0,
        });
        return {
          content: [{ type: "text" as const, text: formatUpcoming(q, r, file) }],
          structuredContent: upcomingOut(q, r, file, source),
          [NOT_FOUND]: r.entries.length === 0,
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "check_tool_description",
    {
      title: "Check a tool description for known text patterns",
      description: TOOL_DESCRIPTIONS.check_tool_description,
      inputSchema: checkDescInput,
      outputSchema: checkToolDescriptionOutput,
      annotations: { title: "Check a tool description for known text patterns", ...READ_ONLY },
    },
    counted(sink, "check_tool_description", async (args: { text?: unknown; tool_name?: unknown }) => {
      const t0 = Date.now();
      const text = typeof args.text === "string" ? args.text : "";
      const toolName = typeof args.tool_name === "string" && args.tool_name.trim() ? args.tool_name.trim().slice(0, 200) : undefined;
      if (!text.trim() || text.length > MAX_TEXT_CHARS) {
        // Never log the text itself: only its length.
        logToolCall("check_tool_description", { chars: text.length, error: text.trim() ? "too_long" : "missing_text", ms: Date.now() - t0 });
        const msg = text.trim() ? `The \`text\` argument is ${text.length} characters; the limit is ${MAX_TEXT_CHARS}. Split it and check the parts.` : CHECK_DESCRIPTION_MISSING;
        return { content: [{ type: "text" as const, text: msg }], isError: true };
      }
      const hits = checkDescription(text, toolName);
      logToolCall("check_tool_description", { chars: text.length, with_tool_name: !!toolName, hits: hits.length, ms: Date.now() - t0 });
      return {
        content: [{ type: "text" as const, text: formatDescriptionCheck(text, toolName, hits) }],
        structuredContent: descriptionCheckOut(text, toolName, hits),
      };
    }),
  );

  server.registerTool(
    "verify_tool_list",
    {
      title: "Verify an MCP server's tool list against our scan",
      description: TOOL_DESCRIPTIONS.verify_tool_list,
      inputSchema: verifyInput,
      outputSchema: verifyToolListOutput,
      annotations: { title: "Verify an MCP server's tool list against our scan", ...READ_ONLY },
    },
    counted(
      sink,
      "verify_tool_list",
      async (args: { server?: unknown; tools?: unknown; tools_sha256?: unknown }) => {
        const t0 = Date.now();
        const query = typeof args.server === "string" ? args.server.trim().slice(0, 300) : "";
        const parsedTools = args.tools === undefined ? null : z.array(sentToolSchema).max(MAX_TOOLS).safeParse(args.tools);
        const shaOk = typeof args.tools_sha256 === "string" && /^[0-9a-fA-F]{64}$/.test(args.tools_sha256.trim());
        const badSha = args.tools_sha256 !== undefined && !shaOk;
        if (!query || (parsedTools && !parsedTools.success) || badSha || (!parsedTools && !shaOk)) {
          const why = !query ? "missing_server" : parsedTools && !parsedTools.success ? "bad_tools" : badSha ? "bad_sha" : "missing_tools";
          logToolCall("verify_tool_list", { error: why, ms: Date.now() - t0 });
          const detail =
            why === "bad_tools"
              ? ` \`tools\` must be an array (at most ${MAX_TOOLS}) of names or {"name": ...} objects.`
              : why === "bad_sha"
                ? " `tools_sha256` must be 64 hex characters."
                : "";
          return { content: [{ type: "text" as const, text: VERIFY_MISSING + detail }], isError: true };
        }
        const { index, source } = await loadServers(serversUrl);
        const match = await lookupServer(serversUrl, index, query);
        if (!match) {
          logToolCall("verify_tool_list", { found: false, ms: Date.now() - t0 });
          return {
            content: [{ type: "text" as const, text: formatVerifyNotTracked(query, coverageText(index), index.latestScan, index.methodUrl) }],
            structuredContent: verifyOut(query, null, null, null, index.methodUrl, index.latestScan, source),
            [NOT_FOUND]: true,
          };
        }
        // A live index built before toolNames/toolsSha existed: use the bundled copy of this server's facts.
        let facts: ServerFacts = match.server;
        if (facts.snapshot === undefined) facts = bundledServers().servers.find((x) => x.slug === facts.slug) ?? facts;
        const sent = parsedTools ? normalizeSent(parsedTools.data as SentTool[]) : null;
        const computedSha = sent && hashComparable(sent) ? await sha256Hex(canonicalOf(sent.tools)) : null;
        const ours =
          facts.snapshot === "full" && facts.toolsSha && sent ? ((await loadToolObject(facts.toolsSha, objectsUrl)) as McpToolList | null) : null;
        const r = verify({ sent, sentSha: shaOk ? String(args.tools_sha256).trim().toLowerCase() : null, computedSha, facts, ours });
        logToolCall("verify_tool_list", {
          sent_tools: sent?.tools.length ?? 0,
          status: r.status,
          basis: r.basis,
          data: source,
          ms: Date.now() - t0,
        });
        const dataDate = facts.lastOk ?? facts.lastScanned;
        return {
          content: [{ type: "text" as const, text: formatVerify(query, facts, r, index.methodUrl, match.score) }],
          structuredContent: verifyOut(query, facts, match.score, r, index.methodUrl, dataDate, source),
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "alternatives",
    {
      title: "Similar tracked MCP servers or AI tools",
      description: TOOL_DESCRIPTIONS.alternatives,
      inputSchema: altInput,
      outputSchema: alternativesOutput,
      annotations: { title: "Similar tracked MCP servers or AI tools", ...READ_ONLY },
    },
    counted(
      sink,
      "alternatives",
      async (args: { server_or_tool?: unknown; kind?: unknown; limit?: unknown }) => {
        const t0 = Date.now();
        const query = typeof args.server_or_tool === "string" ? args.server_or_tool.trim().slice(0, 300) : "";
        const kind = args.kind === "mcp_server" || args.kind === "ai_tool" ? args.kind : undefined;
        const badKind = args.kind !== undefined && !kind;
        const limitOk = args.limit === undefined || (Number.isInteger(args.limit) && (args.limit as number) >= 1 && (args.limit as number) <= MAX_ALT_LIMIT);
        if (!query || badKind || !limitOk) {
          logToolCall("alternatives", { error: !query ? "missing_query" : badKind ? "bad_kind" : "bad_limit", ms: Date.now() - t0 });
          const detail = badKind ? ' `kind` must be "mcp_server" or "ai_tool".' : !limitOk ? ` \`limit\` must be an integer from 1 to ${MAX_ALT_LIMIT}.` : "";
          return { content: [{ type: "text" as const, text: ALTERNATIVES_MISSING + detail }], isError: true };
        }
        const limit = (args.limit as number | undefined) ?? DEFAULT_ALT_LIMIT;
        const [{ index, source: serversSource }, { records, source: radarSource }, { file }] = await Promise.all([
          loadServers(serversUrl),
          loadRadar(radarUrl),
          loadDeadlines(deadlinesUrl, now()),
        ]);
        const today = utcToday(now());
        const sMatch = kind === "ai_tool" ? null : await lookupServer(serversUrl, index, query);
        const tMatch = kind === "mcp_server" ? null : findBestMatch(records, query);
        const useServer = !!sMatch && (!tMatch || sMatch.score > tMatch.score);

        if (useServer && sMatch) {
          // A live index built before toolNames existed: use the bundled copies for keywords.
          const idx = index.servers.some((x) => x.toolNames !== undefined) ? index : bundledServers();
          const target: ServerFacts = idx.servers.find((x) => x.slug === sMatch.server.slug) ?? sMatch.server;
          const alts = similarServers(idx, target, limit);
          const dl = (x: ServerFacts) => deadlinesForServer(file.entries, brandLabels(x), today);
          logToolCall("alternatives", { kind: "mcp_server", results: alts.length, ms: Date.now() - t0 });
          return {
            content: [{ type: "text" as const, text: formatServerAlternatives(query, target, alts, dl, idx, sMatch.score) }],
            structuredContent: {
              ...emptyAlternatives(query, idx.latestScan, serversSource),
              kind: "mcp_server" as const,
              match_confidence: Math.round(sMatch.score * 100) / 100,
              basis: SERVER_BASIS,
              target_server: serverSideOut(target, dl(target)),
              server_alternatives: alts.map((a) => ({
                ...serverSideOut(a.server, dl(a.server)),
                similarity: Math.round(a.score * 100) / 100,
                shared_keywords: a.shared,
              })),
              count: alts.length,
            },
          };
        }
        if (tMatch) {
          const alts = similarTools(records, tMatch.record, limit);
          const dl = (r: typeof tMatch.record) => deadlinesForTool(file.entries, r.name, today);
          const dataDate = radarDataDate(records);
          logToolCall("alternatives", { kind: "ai_tool", results: alts.length, ms: Date.now() - t0 });
          return {
            content: [{ type: "text" as const, text: formatToolAlternatives(query, tMatch.record, alts, dl, dataDate, tMatch.score) }],
            structuredContent: {
              ...emptyAlternatives(query, dataDate, radarSource),
              kind: "ai_tool" as const,
              match_confidence: Math.round(tMatch.score * 100) / 100,
              basis: TOOL_BASIS,
              target_tool: toolSideOut(tMatch.record, dl(tMatch.record)),
              tool_alternatives: alts.map((r) => toolSideOut(r, dl(r))),
              count: alts.length,
            },
          };
        }
        logToolCall("alternatives", { kind: kind ?? null, found: false, ms: Date.now() - t0 });
        return {
          content: [{ type: "text" as const, text: formatAlternativesNotFound(query) }],
          structuredContent: emptyAlternatives(query, index.latestScan, serversSource),
          [NOT_FOUND]: true,
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "diagnose_mcp_connection",
    {
      title: "Diagnose a failed MCP server connection",
      description: TOOL_DESCRIPTIONS.diagnose_mcp_connection,
      inputSchema: diagnoseInput,
      outputSchema: diagnoseOutput,
      // Reads our scan data; with live: true it also sends one read-only initialize / SSE GET to the named server.
      annotations: { title: "Diagnose a failed MCP server connection", ...READ_ONLY, openWorldHint: true },
    },
    counted(
      sink,
      "diagnose_mcp_connection",
      async (args: { server?: unknown; live?: unknown }) => {
        const t0 = Date.now();
        // Same cleaning as check_mcp_server and GET /check: credentials, ?query and #fragment never leave this call.
        const query = typeof args.server === "string" ? cleanServerQuery(args.server.trim().slice(0, 300)).value : "";
        const badLive = args.live !== undefined && typeof args.live !== "boolean";
        if (!query || badLive) {
          logToolCall("diagnose_mcp_connection", { error: !query ? "missing_server" : "bad_live", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: DIAGNOSE_MISSING + (badLive ? " `live` must be true or false." : "") }], isError: true };
        }
        const r = await diagnoseMcpConnection(query, { serversUrl, live: args.live === true, now, ...probe });
        logToolCall("diagnose_mcp_connection", {
          found: r.found,
          live: args.live === true,
          probed: r.probed,
          findings: r.structuredContent.findings.length,
          data: r.source,
          ms: Date.now() - t0,
        });
        return {
          content: [{ type: "text" as const, text: r.text }],
          structuredContent: r.structuredContent,
          [NOT_FOUND]: !r.found && !r.probed,
        };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "check_payment_endpoint",
    {
      title: "Check an x402 payment endpoint before paying",
      description: TOOL_DESCRIPTIONS.check_payment_endpoint,
      inputSchema: payInput,
      outputSchema: checkPaymentEndpointOutput,
      annotations: { title: "Check an x402 payment endpoint before paying", ...READ_ONLY },
    },
    counted(
      sink,
      "check_payment_endpoint",
      async (args: { url?: unknown }) => {
        const t0 = Date.now();
        const q = cleanResourceQuery(args.url);
        if (!q.key) {
          logToolCall("check_payment_endpoint", { error: "missing_url", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: PAYMENT_ENDPOINT_MISSING }], isError: true };
        }
        const r = await checkPaymentEndpoint(q.value, { serversUrl: serversUrl || DEFAULT_SERVERS_URL, now });
        logToolCall("check_payment_endpoint", { found: r.found, loaded: r.loaded, ms: Date.now() - t0 });
        return { content: [{ type: "text" as const, text: r.text }], structuredContent: r.structuredContent, [NOT_FOUND]: !r.found };
      },
      (result) => (result[NOT_FOUND] ? "not_found" : "ok"),
    ),
  );

  server.registerTool(
    "list_categories",
    {
      title: "List radar categories",
      description: TOOL_DESCRIPTIONS.list_categories,
      inputSchema: z.object({}),
      outputSchema: listCategoriesOutput,
      annotations: { title: "List radar categories", ...READ_ONLY },
    },
    counted(sink, "list_categories", async () => {
      const t0 = Date.now();
      const { records, source } = await loadRadar(radarUrl);
      const cats = listCategories(records);
      logToolCall("list_categories", { results: cats.length, data: source, ms: Date.now() - t0 });
      return {
        content: [{ type: "text" as const, text: formatCategories(cats, records.length) }],
        structuredContent: {
          total_tracked: records.length,
          categories: cats,
          data_date: radarDataDate(records),
          loaded_from: source,
          source: SOURCE,
        },
      };
    }),
  );

  return server;
}
