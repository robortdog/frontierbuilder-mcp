import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { countCall, type CallOutcome, type DataPointWriter } from "./counter";
import { loadRadar, loadServers } from "./data";
import { findServer, formatServerCheck } from "./servers";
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
  checkToolOutput,
  listCategoriesOutput,
  radarDataDate,
  radarEntry,
  searchRadarOutput,
} from "./structured";

// Must equal `name` / `version` in server.json (MCP Registry) and the Server Card; test/card.test.ts enforces it.
export const SERVER_NAME = "io.github.robortdog/frontierbuilder-radar";
export const SERVER_VERSION = "0.1.1";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // The tools only read Frontier Builder's own curated dataset.
  openWorldHint: false,
} as const;

export const TOOL_DESCRIPTIONS = {
  search_radar:
    "Use this to explore Frontier Builder's radar of AI tools and their reported pain points by topic, or to browse the newest entries. " +
    'Example call: search_radar({"query": "MCP security", "limit": 5}). ' +
    "All arguments are optional. `query` is matched against tool name, pitfalls, workaround and category (every word must match); " +
    "omitting `query` returns the newest entries. `category` filters to one value from list_categories. `limit` is 1-50, default 10. " +
    "To look up one specific, named tool, use check_tool instead.",
  check_tool:
    "Use this before choosing, recommending or adopting a specific AI tool: returns its known pitfalls, pricing, source, URL, a suggested workaround and a one-line verdict. " +
    'Example call: check_tool({"name": "Cursor"}). ' +
    "`name` is required: the AI tool or product name. Matching is fuzzy (case, spacing, typos and domains like \"cursor.com\" are tolerated); " +
    "the reply says clearly when the tool is not tracked yet.",
  check_mcp_server:
    "Use this before connecting to or calling a specific remote MCP server: returns what Frontier Builder's own read-only scanner observed for it — " +
    "server name and URL, last scan date, auth seen (none / unknown), tool count, write- and delete-type tool names, suspicious-text rule hits, " +
    "and tools added/removed and server version change over about the last 7 days. Facts only, no scores. " +
    'Example call: check_mcp_server({"server": "https://mcp.example.com/mcp"}). ' +
    "`server` is required: a server name, MCP Registry name (e.g. \"io.github.org/repo\") or endpoint URL; matching is fuzzy. " +
    "The reply says clearly when a server is not tracked. For AI tools and products (not MCP servers), use check_tool.",
  list_categories:
    "Use this to discover the valid `category` values for search_radar; returns each category with its number of tracked tools. " +
    "Takes no arguments. Example call: list_categories({}).",
} as const;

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

/** Structured usage log: one JSON line per tool call, queryable in Workers Logs. */
function logToolCall(tool: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event: "tool_call", tool, ...fields }));
}

const clip = (s: string | undefined) => (s === undefined ? undefined : s.slice(0, 100));

/**
 * Wraps a tool handler so every call is counted once in Analytics Engine
 * (tool name + outcome only). `outcomeOf` maps a successful result to
 * ok / not_found; an `isError` result or a thrown error counts as error.
 */
function counted<A, R extends object>(
  counter: DataPointWriter | undefined,
  tool: string,
  handler: (args: A) => Promise<R>,
  outcomeOf: (result: R) => CallOutcome = () => "ok",
): (args: A) => Promise<R> {
  return async (args: A) => {
    let result: R;
    try {
      result = await handler(args);
    } catch (err) {
      countCall(counter, tool, "error");
      throw err;
    }
    countCall(counter, tool, (result as { isError?: boolean }).isError ? "error" : outcomeOf(result));
    return result;
  };
}

const NOT_FOUND = Symbol("not_found");

export function createServer(radarUrl?: string, counter?: DataPointWriter, serversUrl?: string): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Frontier Builder's pain-point radar for AI tools. Before choosing an AI tool, call check_tool with its name to see reported pitfalls, pricing and alternatives/workarounds; use search_radar to explore by topic. Before connecting to a remote MCP server, call check_mcp_server with its name or URL for our own scan facts (auth seen, write/delete-type tools, recent tool changes). Read-only, no auth. Cite: Source: Frontier Builder — https://frontierbuilder.ai",
    },
  );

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
    counted(counter, "search_radar", async ({ query, category, limit }) => {
      const t0 = Date.now();
      const { records, source } = await loadRadar(radarUrl);
      const opts = { query, category, limit };
      const results = searchRecords(records, opts);
      logToolCall("search_radar", {
        query: clip(query),
        category: clip(category),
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
      outputSchema: checkToolOutput,
      annotations: { title: "Check an AI tool before using it", ...READ_ONLY },
    },
    counted(
      counter,
      "check_tool",
      async (args: { name?: unknown }) => {
        const t0 = Date.now();
        const name = typeof args.name === "string" ? args.name.trim().slice(0, 200) : "";
        if (!name) {
          logToolCall("check_tool", { name: null, error: "missing_name", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: CHECK_TOOL_MISSING_NAME }], isError: true };
        }
        const { records, source } = await loadRadar(radarUrl);
        const match = findBestMatch(records, name);
        logToolCall("check_tool", {
          name: clip(name),
          matched: match?.record.name ?? null,
          score: match ? Math.round(match.score * 100) / 100 : null,
          data: source,
          ms: Date.now() - t0,
        });
        return {
          content: [{ type: "text" as const, text: formatCheck(name, match) }],
          structuredContent: {
            query: name,
            found: !!match,
            match_confidence: match ? Math.round(match.score * 100) / 100 : null,
            tool: match ? radarEntry(match.record) : null,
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
      outputSchema: checkMcpServerOutput,
      annotations: { title: "Check an MCP server's scan facts", ...READ_ONLY },
    },
    counted(
      counter,
      "check_mcp_server",
      async (args: { server?: unknown }) => {
        const t0 = Date.now();
        const query = typeof args.server === "string" ? args.server.trim().slice(0, 300) : "";
        if (!query) {
          logToolCall("check_mcp_server", { server: null, error: "missing_server", ms: Date.now() - t0 });
          return { content: [{ type: "text" as const, text: CHECK_MCP_SERVER_MISSING }], isError: true };
        }
        const { index, source } = await loadServers(serversUrl);
        const match = findServer(index.servers, query);
        logToolCall("check_mcp_server", {
          server: clip(query),
          matched: match?.server.slug ?? null,
          score: match ? Math.round(match.score * 100) / 100 : null,
          data: source,
          ms: Date.now() - t0,
        });
        // "not tracked" replies count as not_found.
        return {
          content: [{ type: "text" as const, text: formatServerCheck(query, index, match) }],
          structuredContent: checkMcpServerOut(query, index, match, source),
          [NOT_FOUND]: !match,
        };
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
    counted(counter, "list_categories", async () => {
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
