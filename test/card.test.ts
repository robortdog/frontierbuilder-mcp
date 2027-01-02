import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { describe, expect, it } from "vitest";
import cardSchema from "../schemas/server-card.schema.json";
import serverJson from "../server.json";
import {
  SERVER_CARD,
  SERVER_CARD_MEDIA_TYPE,
  SERVER_CARD_PATH,
  serveServerCard,
} from "../src/card";
import { SERVER_NAME, SERVER_VERSION, TOOL_DESCRIPTIONS } from "../src/server";

const URL_ = `https://mcp.frontierbuilder.ai${SERVER_CARD_PATH}`;

describe("Server Card (SEP-2127)", () => {
  it("validates against the vendored ext-server-card schema", () => {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    const validate = ajv.compile({ ...cardSchema, $ref: "#/$defs/ServerCard" });
    const ok = validate(SERVER_CARD);
    expect(validate.errors ?? []).toEqual([]);
    expect(ok).toBe(true);
  });

  it("is served at <streamable-http-url>/server-card", () => {
    expect(SERVER_CARD_PATH).toBe(new URL(serverJson.remotes[0].url).pathname + "/server-card");
  });

  it("agrees with server.json and the live serverInfo", () => {
    expect(SERVER_CARD.name).toBe(serverJson.name);
    expect(SERVER_CARD.version).toBe(serverJson.version);
    expect(SERVER_NAME).toBe(serverJson.name);
    expect(SERVER_VERSION).toBe(serverJson.version);
    expect(SERVER_CARD.remotes.map((r) => r.url)).toEqual(serverJson.remotes.map((r) => r.url));
  });

  it("lists every registered tool", () => {
    expect(SERVER_CARD._meta["ai.frontierbuilder/radar"].tools).toEqual(Object.keys(TOOL_DESCRIPTIONS).sort());
    expect(SERVER_CARD._meta["ai.frontierbuilder/radar"].tools).toEqual([
      "alternatives",
      "check_mcp_server",
      "check_payment_endpoint",
      "check_tool",
      "check_tool_description",
      "diagnose_mcp_connection",
      "list_categories",
      "search_radar",
      "upcoming_deadlines",
      "verify_tool_list",
    ]);
  });

  it("serves the card with the media type, open CORS, caching and an ETag", async () => {
    const r = serveServerCard(new Request(URL_, { headers: { accept: SERVER_CARD_MEDIA_TYPE } }));
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe(SERVER_CARD_MEDIA_TYPE);
    expect(r.headers.get("access-control-allow-origin")).toBe("*");
    expect(r.headers.get("access-control-allow-headers")).toContain("If-None-Match");
    expect(r.headers.get("access-control-expose-headers")).toBe("ETag");
    expect(r.headers.get("cache-control")).toBe("public, max-age=3600");
    expect(r.headers.get("etag")).toMatch(/^"[0-9a-f]{8}"$/);
    expect(await r.json()).toEqual(SERVER_CARD);
  });

  it("answers If-None-Match with 304, HEAD without a body, OPTIONS preflight and rejects POST", async () => {
    const etag = serveServerCard(new Request(URL_)).headers.get("etag")!;
    const notModified = serveServerCard(new Request(URL_, { headers: { "if-none-match": etag } }));
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get("access-control-allow-origin")).toBe("*");
    expect(serveServerCard(new Request(URL_, { headers: { "if-none-match": '"stale"' } })).status).toBe(200);

    const head = serveServerCard(new Request(URL_, { method: "HEAD" }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe("");

    const pre = serveServerCard(new Request(URL_, { method: "OPTIONS" }));
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-methods")).toContain("GET");

    expect(serveServerCard(new Request(URL_, { method: "POST", body: "{}" })).status).toBe(405);
  });
});
