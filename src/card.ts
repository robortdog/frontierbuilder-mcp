// MCP Server Card (SEP-2127, extension io.modelcontextprotocol/server-card),
// served at GET <streamable-http-url>/server-card = https://mcp.frontierbuilder.ai/mcp/server-card.
// Identity fields come from server.json so the card, the MCP Registry entry and
// the live serverInfo (SERVER_NAME / SERVER_VERSION) cannot drift apart;
// test/card.test.ts checks all three and validates the card against the
// vendored schema in schemas/server-card.schema.json.
// Not a tool call: nothing here touches the call counter.
import serverJson from "../server.json";
import { TOOL_DESCRIPTIONS } from "./server";

export const SERVER_CARD_PATH = "/mcp/server-card";
export const SERVER_CARD_MEDIA_TYPE = "application/mcp-server-card+json";
export const SERVER_CARD_SCHEMA = "https://static.modelcontextprotocol.io/schemas/v1/server-card.schema.json";

/** Streamable HTTP protocol versions the server answers (the SDK also accepts 2024-11-05, which predates streamable HTTP). */
export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"];

const toolNames = Object.keys(TOOL_DESCRIPTIONS).sort();

export const SERVER_CARD = {
  $schema: SERVER_CARD_SCHEMA,
  name: serverJson.name,
  title: serverJson.title,
  description: serverJson.description,
  version: serverJson.version,
  websiteUrl: serverJson.websiteUrl,
  repository: serverJson.repository,
  remotes: serverJson.remotes.map((r) => ({ ...r, supportedProtocolVersions: SUPPORTED_PROTOCOL_VERSIONS })),
  _meta: {
    "ai.frontierbuilder/radar": {
      auth: "none",
      readOnly: true,
      tools: toolNames,
      // Same facts without an MCP client (the stranger-agent test, 2027-01-02: agents with only web fetch never reached the MCP).
      httpApi: "https://mcp.frontierbuilder.ai/check?server={server}",
      openapi: "https://mcp.frontierbuilder.ai/openapi.json",
      note: `Advisory. The live tools/list is authoritative; all ${toolNames.length} tools are annotated readOnlyHint: true, destructiveHint: false, idempotentHint: true.`,
    },
  },
};

const BODY = JSON.stringify(SERVER_CARD, null, 2) + "\n";

// FNV-1a over the body: a stable, synchronous strong validator for this exact representation.
function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}
const ETAG = `"${fnv1a(BODY)}"`;

export const SERVER_CARD_CORS: Record<string, string> = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, HEAD, OPTIONS",
  "access-control-allow-headers": "Content-Type, If-None-Match",
  "access-control-expose-headers": "ETag",
};

function ifNoneMatchHits(header: string | null): boolean {
  if (!header) return false;
  if (header.trim() === "*") return true;
  return header.split(",").some((t) => t.trim().replace(/^W\//, "") === ETAG);
}

export function serveServerCard(request: Request): Response {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: SERVER_CARD_CORS });
  const common = { ...SERVER_CARD_CORS, etag: ETAG, "cache-control": "public, max-age=3600" };
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response(JSON.stringify({ error: "method not allowed" }), {
      status: 405,
      headers: { ...SERVER_CARD_CORS, allow: "GET, HEAD, OPTIONS", "content-type": "application/json" },
    });
  }
  if (ifNoneMatchHits(request.headers.get("if-none-match"))) return new Response(null, { status: 304, headers: common });
  return new Response(request.method === "HEAD" ? null : BODY, {
    headers: { ...common, "content-type": SERVER_CARD_MEDIA_TYPE },
  });
}
