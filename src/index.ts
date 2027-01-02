import { createMcpHandler } from "@modelcontextprotocol/server";
import { SERVER_CARD_PATH, serveServerCard } from "./card";
import { TEST_HEADER, clientName, clientVersion, countCall, trafficOf, uaFamily, type DataPointWriter } from "./counter";
import { DEFAULT_DEADLINES_URL, DEFAULT_RADAR_URL, DEFAULT_SERVERS_URL, loadRadar } from "./data";
import { DEFAULT_DEEP_TEST_VERSIONS_URL } from "./deeptests";
import { DIAGNOSE_PATH, clientIp, type RateLimiter } from "./diagnose";
import { CHECK_PATH, DATA_PATH, dataIndex, exportUrl, handleCheck, handleDataFile, handleDiagnose } from "./http";
import { OPENAPI_PATH, serveOpenApi } from "./openapi";
import { EVENT_PATH, handleEvent } from "./events";
import { ATTRIBUTION, SITE_URL, SUBMIT_URL } from "./radar";
import { SERVER_NAME, SERVER_VERSION, TOOL_DESCRIPTIONS, createServer } from "./server";

export interface Env {
  RADAR_URL?: string;
  /** Workers Analytics Engine dataset for per-tool call counts (counts only). */
  CALLS?: AnalyticsEngineDataset;
  SERVERS_URL?: string;
  DEADLINES_URL?: string;
  /** Base URL of the stored tool lists (drift-data objects/), for verify_tool_list. */
  OBJECTS_URL?: string;
  /** The site's data/deep-test-versions.json (daily registry check of each deep-tested package). */
  DEEP_TEST_VERSIONS_URL?: string;
  /** Rate Limiting binding for the live probe of diagnose_mcp_connection / GET /diagnose (keys: hashed IP, target host). */
  PROBE_LIMITER?: RateLimiter;
}

const CORS_HEADERS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
  "access-control-allow-headers":
    `content-type, accept, authorization, mcp-protocol-version, mcp-session-id, last-event-id, ${TEST_HEADER}`,
  "access-control-expose-headers": "mcp-session-id, mcp-protocol-version",
};

function withCors(res: Response): Response {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS_HEADERS)) out.headers.set(k, v);
  return out;
}

// Handlers are keyed by data URLs so the env vars can differ between dev and prod.
const handlers = new Map<string, ReturnType<typeof createMcpHandler>>();
function getHandler(radarUrl: string, serversUrl: string, deadlinesUrl: string, objectsUrl: string | undefined, versionsUrl: string, counter?: AnalyticsEngineDataset, limiter?: RateLimiter) {
  const key = `${radarUrl} ${serversUrl} ${deadlinesUrl} ${objectsUrl ?? ""} ${versionsUrl}`;
  let h = handlers.get(key);
  if (!h) {
    h = createMcpHandler((ctx) =>
      createServer(radarUrl, counter, serversUrl, deadlinesUrl, Date.now, objectsUrl, undefined, versionsUrl, trafficOf(ctx?.requestInfo), uaFamily(ctx?.requestInfo), {
        limiter,
        clientIp: clientIp(ctx?.requestInfo),
      }),
    );
    handlers.set(key, h);
  }
  return h;
}

const MAX_PEEK_BYTES = 64 * 1024;

/**
 * 2025-protocol clients send clientInfo only in `initialize`, and this server is
 * stateless, so their later tool calls cannot carry a client name. Count each
 * initialize once with the coarse client name, major.minor version, User-Agent family and real/test traffic.
 * Reads a clone of the body; never throws and never changes the request.
 */
export async function countInitialize(request: Request, dataset: DataPointWriter | undefined): Promise<void> {
  if (!dataset || request.method !== "POST") return;
  try {
    const len = Number(request.headers.get("content-length") ?? 0);
    if (len > MAX_PEEK_BYTES) return;
    const text = await request.clone().text();
    if (text.length > MAX_PEEK_BYTES || !text.includes('"initialize"')) return;
    const parsed: unknown = JSON.parse(text);
    for (const msg of Array.isArray(parsed) ? parsed : [parsed]) {
      const m = msg as { method?: unknown; params?: { clientInfo?: { name?: unknown; version?: unknown } } } | null;
      if (m?.method !== "initialize") continue;
      countCall(dataset, "initialize", "ok", {
        traffic: trafficOf(request),
        client: clientName(m.params?.clientInfo?.name),
        version: clientVersion(m.params?.clientInfo?.version),
        ua: uaFamily(request),
      });
    }
  } catch {
    // Not JSON or unreadable: the MCP handler answers it; counting is best effort.
  }
}

async function describe(request: Request, radarUrl: string, serversUrl: string, deadlinesUrl: string, versionsUrl: string): Promise<Response> {
  const origin = new URL(request.url).origin;
  const { records, source } = await loadRadar(radarUrl);
  const body = {
    name: SERVER_NAME,
    version: SERVER_VERSION,
    description:
      "Read-only MCP server for Frontier Builder's pain-point radar: agents can check here before choosing an AI tool — reported pitfalls, pricing, source and workaround ideas — and before connecting to a remote MCP server — our own scan facts (auth seen, write/delete-type tools, recent tool changes); after connecting, verify the tool list against our latest scan; check a tool description for known injection-style text patterns; see similar tracked servers or tools; and get upcoming announced deadlines (retirements, shutdowns, auth and pricing changes). Every tool returns structuredContent with a published outputSchema.",
    mcp_endpoint: `${origin}/mcp`,
    http_api: {
      check: `${origin}${CHECK_PATH}?server=<name or URL>`,
      check_description: "GET, no auth, CORS open: the check_mcp_server facts as JSON. Credentials, ?query and #fragment in the value are dropped server-side before the lookup.",
      check_payment_endpoint: `${origin}${CHECK_PATH}?resource=<x402 endpoint URL>`,
      check_payment_endpoint_description: "GET, no auth, CORS open: the check_payment_endpoint facts as JSON for a paid x402 endpoint from the Coinbase x402 Bazaar catalog (terms it published, day-to-day payTo / amount changes, payTo shared across hosts). Call before paying. Nothing is paid or signed.",
      diagnose: `${origin}${DIAGNOSE_PATH}?server=<name or URL>&live=1`,
      diagnose_description: "GET, no auth, CORS open: the diagnose_mcp_connection facts as JSON (why a connection failed: down, needs auth, payment, protocol or transport mismatch, rate limited). live=1 adds a rate-limited read-only probe. Same input cleaning as /check.",
      bulk_json: `${origin}${DATA_PATH}servers.json`,
      bulk_csv: `${origin}${DATA_PATH}servers.csv`,
      bulk_about: `${origin}${DATA_PATH}`,
      bulk_licence: "Our scan data: CC BY 4.0, cite Frontier Builder. Names and URLs from the official MCP Registry (https://registry.modelcontextprotocol.io) keep its own terms.",
      github_action: "https://github.com/robortdog/frontierbuilder-mcp/tree/main/action",
      openapi: `${origin}${OPENAPI_PATH}`,
    },
    server_card: `${origin}${SERVER_CARD_PATH}`,
    transport: "streamable-http (stateless)",
    auth: "none (public, read-only)",
    tools: Object.entries(TOOL_DESCRIPTIONS).map(([name, description]) => ({ name, description })),
    data: {
      url: radarUrl,
      loaded_from: source,
      records: records.length,
      refresh: "fetched per request through Cloudflare cache (~5 min); bundled snapshot used if the fetch fails",
      mcp_servers: {
        url: serversUrl,
        bulk_export: { json: exportUrl(serversUrl, "servers.json"), csv: exportUrl(serversUrl, "servers.csv") },
        refresh: "generated daily by the MCP drift radar; cached ~5 min; bundled snapshot used if the fetch fails",
      },
      deadlines: {
        url: deadlinesUrl,
        refresh: "fetched through Cloudflare cache (~5 min); bundled snapshot used if the fetch fails",
      },
      deep_test_versions: {
        url: versionsUrl,
        refresh: "checked daily against npm / PyPI by the site; fetched through Cloudflare cache (~5 min) when a deep test matches; bundled snapshot used if the fetch fails",
      },
    },
    connect: {
      claude_code: `claude mcp add --transport http frontierbuilder ${origin}/mcp`,
      cursor: { mcpServers: { frontierbuilder: { url: `${origin}/mcp` } } },
    },
    submit_a_tool: SUBMIT_URL,
    website: SITE_URL,
    attribution: ATTRIBUTION,
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=300" },
  });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const radarUrl = env.RADAR_URL || DEFAULT_RADAR_URL;
    const serversUrl = env.SERVERS_URL || DEFAULT_SERVERS_URL;
    const deadlinesUrl = env.DEADLINES_URL || DEFAULT_DEADLINES_URL;
    const versionsUrl = env.DEEP_TEST_VERSIONS_URL || DEFAULT_DEEP_TEST_VERSIONS_URL;

    // Server Card (SEP-2127): static metadata, not a tool call, so it bypasses the MCP handler and the counter.
    if (url.pathname === SERVER_CARD_PATH || url.pathname === `${SERVER_CARD_PATH}/`) {
      return serveServerCard(request);
    }
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }
    if (url.pathname === "/mcp" || url.pathname === "/mcp/") {
      await countInitialize(request, env.CALLS);
      return withCors(await getHandler(radarUrl, serversUrl, deadlinesUrl, env.OBJECTS_URL || undefined, versionsUrl, env.CALLS, env.PROBE_LIMITER).fetch(request));
    }
    // Site usage beacon (frontierbuilder.ai /check/ lookups and download clicks): counts fixed labels only, always 204.
    if (request.method === "POST" && url.pathname === EVENT_PATH) {
      return withCors(await handleEvent(request, env.CALLS));
    }
    const isGet = request.method === "GET" || request.method === "HEAD";
    if (isGet && (url.pathname === CHECK_PATH || url.pathname === `${CHECK_PATH}/`)) {
      return withCors(await handleCheck(request, { serversUrl, deadlinesUrl, deepTestVersionsUrl: versionsUrl }, env.CALLS));
    }
    if (isGet && (url.pathname === DIAGNOSE_PATH || url.pathname === `${DIAGNOSE_PATH}/`)) {
      return withCors(await handleDiagnose(request, { serversUrl, limiter: env.PROBE_LIMITER }, env.CALLS));
    }
    if (isGet && url.pathname === OPENAPI_PATH) return withCors(serveOpenApi(request));
    if (isGet && (url.pathname === DATA_PATH || url.pathname === "/data")) return withCors(dataIndex(url.origin, serversUrl));
    if (isGet && (url.pathname === `${DATA_PATH}servers.json` || url.pathname === `${DATA_PATH}servers.csv`)) {
      return withCors(await handleDataFile(request, serversUrl, url.pathname.endsWith(".csv") ? "servers.csv" : "servers.json", env.CALLS));
    }
    if (url.pathname === "/" && isGet) {
      return withCors(await describe(request, radarUrl, serversUrl, deadlinesUrl, versionsUrl));
    }
    return withCors(
      new Response(JSON.stringify({ error: "not found", mcp_endpoint: `${url.origin}/mcp`, http_check: `${url.origin}${CHECK_PATH}?server=<name or URL>`, http_diagnose: `${url.origin}${DIAGNOSE_PATH}?server=<name or URL>`, openapi: `${url.origin}${OPENAPI_PATH}`, data: `${url.origin}${DATA_PATH}` }), {
        status: 404,
        headers: { "content-type": "application/json" },
      }),
    );
  },
} satisfies ExportedHandler<Env>;
