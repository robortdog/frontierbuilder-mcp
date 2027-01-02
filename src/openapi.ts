// OpenAPI 3.1 description of the plain HTTP entry points (GET /check and the bulk downloads),
// served at GET /openapi.json so agents and tools that read OpenAPI can find and call /check without MCP.
// The /check response schema is generated from the same zod schema the MCP tool publishes as its
// outputSchema (checkMcpServerOutputWithDeadlines), so the two cannot drift apart.
// Static metadata, not a tool call: nothing here touches the call counter.
import { z } from "zod";
import { DIAGNOSE_PATH, diagnoseOutput } from "./diagnose";
import { CHECK_CACHE, CHECK_PATH, DATA_PATH } from "./http";
import { ATTRIBUTION, SITE_URL } from "./radar";
import { SERVER_VERSION, checkMcpServerOutputWithDeadlines } from "./server";
import { MAX_QUERY_CHARS } from "./servers";
import { checkPaymentEndpointOutput } from "./bazaarcheck";

export const OPENAPI_PATH = "/openapi.json";
export const PUBLIC_ORIGIN = "https://mcp.frontierbuilder.ai";

const checkFacts = z.toJSONSchema(checkMcpServerOutputWithDeadlines, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>;
delete checkFacts.$schema;
const diagnoseFacts = z.toJSONSchema(diagnoseOutput, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>;
delete diagnoseFacts.$schema;
const paymentFacts = z.toJSONSchema(checkPaymentEndpointOutput, { target: "draft-2020-12", unrepresentable: "any" }) as Record<string, unknown>;
delete paymentFacts.$schema;

const removedFromInput = {
  type: "array",
  items: { type: "string", enum: ["credentials", "query string", "fragment"] },
  description: "What was dropped from the input before the lookup. The dropped values are never echoed or stored.",
};

const diagnoseResponse = {
  allOf: [
    { $ref: "#/components/schemas/DiagnoseMcpConnectionFacts" },
    {
      type: "object",
      properties: {
        removed_from_input: removedFromInput,
        mcp_tool: { type: "string", const: "diagnose_mcp_connection", description: "The MCP tool that returns the same facts." },
        mcp_endpoint: { type: "string", format: "uri", description: "The MCP endpoint of this server." },
      },
      required: ["removed_from_input", "mcp_tool", "mcp_endpoint"],
    },
  ],
};

const checkResponse = {
  allOf: [
    { $ref: "#/components/schemas/CheckMcpServerFacts" },
    {
      type: "object",
      properties: {
        removed_from_input: removedFromInput,
        mcp_tool: { type: "string", const: "check_mcp_server", description: "The MCP tool that returns the same facts." },
        mcp_endpoint: { type: "string", format: "uri", description: "The MCP endpoint of this server." },
      },
      required: ["removed_from_input", "mcp_tool", "mcp_endpoint"],
    },
  ],
};

const paymentResponse = {
  allOf: [
    { $ref: "#/components/schemas/CheckPaymentEndpointFacts" },
    {
      type: "object",
      properties: {
        removed_from_input: removedFromInput,
        mcp_tool: { type: "string", const: "check_payment_endpoint", description: "The MCP tool that returns the same facts." },
        mcp_endpoint: { type: "string", format: "uri", description: "The MCP endpoint of this server." },
      },
      required: ["removed_from_input", "mcp_tool", "mcp_endpoint"],
    },
  ],
};

const errorResponse = {
  type: "object",
  properties: {
    error: { type: "string", enum: ["empty", "bad-url", "scheme", "too-long"] },
    message: { type: "string" },
    example: { type: "string", format: "uri" },
  },
  required: ["error", "message"],
};

export const OPENAPI_SPEC = {
  openapi: "3.1.0",
  info: {
    title: "Frontier Builder HTTP API",
    version: SERVER_VERSION,
    summary: "Check a remote MCP server before connecting: our own read-only scan facts as JSON.",
    description:
      "Plain HTTP version of the check_mcp_server MCP tool. Call GET /check before connecting to or installing a remote MCP server. " +
      "It returns what Frontier Builder's own read-only daily scan (initialize + tools/list only) observed: auth seen, tool count, write- and delete-type tool names, " +
      "suspicious-text rule hits, and tools added/removed over about the last 7 days. Observed facts, not scores or safety verdicts. " +
      "GET /diagnose is the plain HTTP version of diagnose_mcp_connection: call it after a connection to a remote MCP server failed, for our latest facts on why (optional live probe). " +
      "Free, no auth, CORS open. GET /check?resource=<x402 endpoint URL> is the plain HTTP version of check_payment_endpoint: call it before paying an x402 endpoint (Coinbase x402 Bazaar catalog + our daily read-only check; nothing is paid or signed). The MCP endpoint with all 10 tools is https://mcp.frontierbuilder.ai/mcp. " +
      `Cite: ${ATTRIBUTION}`,
    license: { name: "CC BY 4.0 (scan data)", url: "https://creativecommons.org/licenses/by/4.0/" },
    contact: { name: "Frontier Builder", url: SITE_URL },
  },
  externalDocs: { description: "Method and per-server pages", url: `${SITE_URL}/mcp/servers/` },
  servers: [{ url: PUBLIC_ORIGIN }],
  security: [],
  paths: {
    [CHECK_PATH]: {
      get: {
        operationId: "checkMcpServer",
        summary: "Scan facts for one remote MCP server",
        description:
          "Call this before connecting to or installing a remote MCP server. Pass a server name, MCP Registry name or endpoint URL; matching is fuzzy. " +
          "Credentials, ?query and #fragment in the value are dropped server-side before the lookup. found: false means the server is not tracked (still HTTP 200). " +
          "With ?resource=<x402 endpoint URL> instead of ?server=, returns the check_payment_endpoint facts (PaymentEndpointResponse): call it before an agent pays an x402 endpoint.",
        parameters: [
          {
            name: "server",
            in: "query",
            required: true,
            description: `Server name, MCP Registry name (e.g. io.github.org/repo) or remote endpoint URL. Up to ${MAX_QUERY_CHARS} characters after cleaning. \`url\` is accepted as an alias.`,
            schema: { type: "string", minLength: 1 },
            examples: {
              url: { value: "https://mcp.frontierbuilder.ai/mcp" },
              registryName: { value: "io.github.robortdog/frontierbuilder-radar" },
            },
          },
          {
            name: "resource",
            in: "query",
            required: false,
            description: "Instead of server: the http(s) URL of an x402 payment endpoint (Coinbase x402 Bazaar catalog). Credentials, ?query and #fragment are dropped; matched on scheme + host + path.",
            schema: { type: "string", format: "uri" },
          },
        ],
        responses: {
          "200": {
            description: `The facts (found: true) or a clear not-tracked reply (found: false). Cache-Control: ${CHECK_CACHE}.`,
            content: { "application/json": { schema: { oneOf: [{ $ref: "#/components/schemas/CheckResponse" }, { $ref: "#/components/schemas/PaymentEndpointResponse" }] } } },
          },
          "400": {
            description: "The server value is missing, does not parse as a URL, uses a non-http(s) scheme, or is too long.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    [DIAGNOSE_PATH]: {
      get: {
        operationId: "diagnoseMcpConnection",
        summary: "Why a connection to a remote MCP server failed: our latest facts",
        description:
          "Call this right after a connection to a remote MCP server failed (connect, initialize, auth or tools/list error, timeout, HTTP 4xx/5xx). " +
          "Returns our latest scan facts on why: down (DNS, TLS, timeout, HTTP 5xx, 404), needs auth (and the OAuth metadata we saw), payment required (HTTP 402 offer) or an HTTP 402 without payment terms (hosting or quota message, or generic), " +
          "protocol version or transport mismatch, rate limited (HTTP 429), the last time it answered, and fix hints only when they follow from a fact. Facts only, no scores. " +
          "live=1 adds a read-only probe from our server now (one initialize and/or one SSE GET, 4 s timeouts, https on port 443 only, 5 a minute per caller and per host; not cached). " +
          "Credentials, ?query and #fragment in the value are dropped server-side before use. found: false means the server is not tracked (still HTTP 200).",
        parameters: [
          {
            name: "server",
            in: "query",
            required: true,
            description: `Server name, MCP Registry name or remote endpoint URL you failed to connect to. Up to ${MAX_QUERY_CHARS} characters after cleaning. \`url\` is accepted as an alias.`,
            schema: { type: "string", minLength: 1 },
            examples: { url: { value: "https://mcp.example.com/mcp" } },
          },
          {
            name: "live",
            in: "query",
            required: false,
            description: "1 or true: also probe the https URL live (rate-limited; replies are not cached). Default: scan facts only.",
            schema: { type: "string", enum: ["0", "1", "true", "false"] },
          },
        ],
        responses: {
          "200": {
            description: `The facts. Cache-Control: ${CHECK_CACHE} without live, no-store with live=1.`,
            content: { "application/json": { schema: { $ref: "#/components/schemas/DiagnoseResponse" } } },
          },
          "400": {
            description: "The server value is missing, does not parse as a URL, uses a non-http(s) scheme, or is too long.",
            content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } },
          },
        },
      },
    },
    [`${DATA_PATH}servers.json`]: {
      get: {
        operationId: "exportServersJson",
        summary: "Bulk download: scan facts for every tracked server (JSON)",
        description: "Regenerated by the daily scan. Our scan data is CC BY 4.0; names and URLs from the official MCP Registry keep its own terms.",
        responses: {
          "200": { description: "The export file.", content: { "application/json": { schema: { type: "object" } } } },
          "503": { description: "The export file could not be fetched upstream; try again later." },
        },
      },
    },
    [`${DATA_PATH}servers.csv`]: {
      get: {
        operationId: "exportServersCsv",
        summary: "Bulk download: scan facts for every tracked server (CSV)",
        description: "Same rows as servers.json, RFC 4180 CSV.",
        responses: {
          "200": { description: "The export file.", content: { "text/csv": { schema: { type: "string" } } } },
          "503": { description: "The export file could not be fetched upstream; try again later." },
        },
      },
    },
  },
  components: {
    schemas: {
      CheckMcpServerFacts: checkFacts,
      CheckResponse: checkResponse,
      DiagnoseMcpConnectionFacts: diagnoseFacts,
      DiagnoseResponse: diagnoseResponse,
      CheckPaymentEndpointFacts: paymentFacts,
      PaymentEndpointResponse: paymentResponse,
      Error: errorResponse,
    },
  },
};

const BODY = JSON.stringify(OPENAPI_SPEC, null, 2) + "\n";

export function serveOpenApi(request: Request): Response {
  return new Response(request.method === "HEAD" ? null : BODY, {
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "public, max-age=3600" },
  });
}
