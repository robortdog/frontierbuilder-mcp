import { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { loadRadar } from "./data";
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

export const SERVER_NAME = "frontierbuilder";
export const SERVER_VERSION = "0.1.0";

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  // The tools only read Frontier Builder's own curated dataset.
  openWorldHint: false,
} as const;

export const TOOL_DESCRIPTIONS = {
  search_radar:
    "Search Frontier Builder's radar of AI tools and their reported pain points. Matches the query against tool name, pitfalls, workaround idea and category; every query word must match. Omit query to get the newest entries. Use before recommending or adopting an AI tool.",
  check_tool:
    "Check one AI tool by name before choosing it: returns known pitfalls, pricing, source, URL, a suggested workaround and a one-line verdict. Uses fuzzy name matching; says clearly when the tool is not tracked yet.",
  list_categories:
    "List the categories in Frontier Builder's AI tool radar with the number of tracked tools in each. Use the category names as the `category` filter of search_radar.",
} as const;

/** Structured usage log: one JSON line per tool call, queryable in Workers Logs. */
function logToolCall(tool: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ event: "tool_call", tool, ...fields }));
}

const clip = (s: string | undefined) => (s === undefined ? undefined : s.slice(0, 100));

export function createServer(radarUrl?: string): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, version: SERVER_VERSION },
    {
      instructions:
        "Frontier Builder's pain-point radar for AI tools. Before choosing an AI tool, call check_tool with its name to see reported pitfalls, pricing and alternatives/workarounds; use search_radar to explore by topic. Read-only, no auth. Cite: Source: Frontier Builder — https://frontierbuilder.ai",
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
          .describe("Words to search for, e.g. 'code review', 'mcp security', 'pricing'."),
        category: z
          .string()
          .max(100)
          .optional()
          .describe("Exact category name from list_categories, e.g. 'coding-agent'."),
        limit: z
          .number()
          .int()
          .min(1)
          .max(MAX_LIMIT)
          .optional()
          .describe(`Max results (default ${DEFAULT_LIMIT}, max ${MAX_LIMIT}).`),
      }),
      annotations: { title: "Search the AI tool radar", ...READ_ONLY },
    },
    async ({ query, category, limit }) => {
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
      return { content: [{ type: "text", text: formatSearch(results, opts, records.length) }] };
    },
  );

  server.registerTool(
    "check_tool",
    {
      title: "Check an AI tool before using it",
      description: TOOL_DESCRIPTIONS.check_tool,
      inputSchema: z.object({
        name: z.string().min(1).max(200).describe("Tool or product name, e.g. 'OpenQodex'."),
      }),
      annotations: { title: "Check an AI tool before using it", ...READ_ONLY },
    },
    async ({ name }) => {
      const t0 = Date.now();
      const { records, source } = await loadRadar(radarUrl);
      const match = findBestMatch(records, name);
      logToolCall("check_tool", {
        name: clip(name),
        matched: match?.record.name ?? null,
        score: match ? Math.round(match.score * 100) / 100 : null,
        data: source,
        ms: Date.now() - t0,
      });
      return { content: [{ type: "text", text: formatCheck(name, match) }] };
    },
  );

  server.registerTool(
    "list_categories",
    {
      title: "List radar categories",
      description: TOOL_DESCRIPTIONS.list_categories,
      inputSchema: z.object({}),
      annotations: { title: "List radar categories", ...READ_ONLY },
    },
    async () => {
      const t0 = Date.now();
      const { records, source } = await loadRadar(radarUrl);
      const cats = listCategories(records);
      logToolCall("list_categories", { results: cats.length, data: source, ms: Date.now() - t0 });
      return { content: [{ type: "text", text: formatCategories(cats, records.length) }] };
    },
  );

  return server;
}
