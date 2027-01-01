import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "../src/index";
import { buildExport, csvField, csvRecords, exportCsv, exportObjects, EXPORT_FIELDS } from "../src/export";
import { exportUrl, handleCheck } from "../src/http";
import { OPENAPI_SPEC } from "../src/openapi";
import { checkMcpServerOutputWithDeadlines } from "../src/server";
import { cleanServerQuery, formatServer, pageUrl, partOf, type ServerFacts, type ServersIndex } from "../src/servers";

const f = (slug: string, name: string, url: string, o: Partial<ServerFacts> = {}): ServerFacts => ({
  slug, name, registryId: `com.example/${slug}`, url, transport: "streamable-http", tracking: "daily", lastScanned: "2027-01-01",
  lastStatus: "ok", lastOk: "2027-01-01", auth: "none", authEvidence: "tools/list answered without credentials on 2027-01-01", toolCount: 2,
  writeTools: ["delete_note"], destructiveTools: ["delete_note"], suspiciousRules: [], recent: null, ...o,
});

const COUNT = 4;
const cohort = f("com-example-cohort", "Cohort Notes", "https://cohort.example.com/mcp", { scanList: "cohort", inSample: true, lastToolChange: "2026-12-30" });
const reg = f("io-acme-weather", "Acme Weather", "https://mcp.acme.example/weather", { scanList: "registry", lastToolChange: null });
const index: ServersIndex = {
  generated: "g", latestRun: "2027-01-01", latestScan: "2027-01-01", baselineScan: "2026-12-19", methodUrl: "https://frontierbuilder.ai/mcp/servers/#method",
  servers: [cohort],
  parts: { count: COUNT, path: "servers/part-{n}.json", total: 1 }, lookup: "servers/lookup.json",
};

let n = 0;
/** A fresh servers.json URL per test (loadServers memoises per URL). */
function stub() {
  const base = `http://http-${++n}.test/latest/servers.json`;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const u = String(input);
    if (u === base) return new Response(JSON.stringify(index));
    if (u.endsWith("/latest/servers/lookup.json")) return new Response(JSON.stringify({ rows: [[reg.name, reg.registryId, "mcp.acme.example"]] }));
    const m = /part-(\d{3})\.json$/.exec(u);
    if (m) return new Response(JSON.stringify({ part: Number(m[1]), servers: partOf(reg.url, COUNT) === Number(m[1]) ? [reg] : [] }));
    if (u.endsWith("/latest/export/servers.csv")) return new Response("slug,name\r\na,b\r\n");
    if (u.endsWith("/latest/export/servers.json")) return new Response('{"servers":[]}');
    return new Response("missing", { status: 404 });
  });
  return base;
}
afterEach(() => vi.unstubAllGlobals());

const deps = (serversUrl: string) => ({ serversUrl, deadlinesUrl: "http://none.test/d.json", deepTests: () => [], deepTestVersionsUrl: "http://none.test/v.json" });
const get = (path: string) => new Request(`https://mcp.frontierbuilder.ai${path}`, { headers: { "x-fb-test": "1" } });

describe("cleanServerQuery", () => {
  it("drops credentials, query string and fragment from URLs", () => {
    expect(cleanServerQuery("https://user:pw@mcp.example.com/mcp?token=abc#frag")).toEqual({
      value: "https://mcp.example.com/mcp", removed: ["credentials", "query string", "fragment"], error: null,
    });
    expect(cleanServerQuery("  https://mcp.example.com:8443/x/  ").value).toBe("https://mcp.example.com:8443/x/");
  });
  it("cleans names and bare hosts", () => {
    expect(cleanServerQuery("key123@mcp.example.com/mcp?api_key=1")).toEqual({ value: "mcp.example.com/mcp", removed: ["credentials", "query string"], error: null });
    expect(cleanServerQuery("io.github.foo/bar   mcp").value).toBe("io.github.foo/bar mcp");
  });
  it("rejects empty, non-http and over-long input", () => {
    expect(cleanServerQuery("").error).toBe("empty");
    expect(cleanServerQuery("?x=1").error).toBe("empty");
    expect(cleanServerQuery("ftp://x.example.com/").error).toBe("scheme");
    expect(cleanServerQuery("x".repeat(301)).error).toBe("too-long");
  });
});

describe("pageUrl", () => {
  it("links servers kept in servers.json and returns null for registry-only servers", () => {
    expect(pageUrl(cohort)).toBe("https://frontierbuilder.ai/mcp/servers/com-example-cohort/");
    expect(pageUrl({ ...reg, inSample: true })).toBe("https://frontierbuilder.ai/mcp/servers/io-acme-weather/");
    expect(pageUrl(reg)).toBeNull();
    expect(formatServer(reg, "m")).toContain("Page: none on frontierbuilder.ai yet");
    expect(formatServer(cohort, "m")).toContain("Last tool list change seen: 2026-12-30");
  });
});

describe("GET /check", () => {
  it("returns the check_mcp_server facts as JSON, with the input cleaned server-side", async () => {
    const base = stub();
    const res = await handleCheck(get(`/check?server=${encodeURIComponent("https://u:secretpw@cohort.example.com/mcp?token=s3cr3t#x")}`), deps(base));
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
    const text = await res.text();
    expect(text).not.toMatch(/secretpw|s3cr3t/);
    const body = JSON.parse(text);
    expect(checkMcpServerOutputWithDeadlines.safeParse(body).success).toBe(true);
    expect(body).toMatchObject({ query: "https://cohort.example.com/mcp", found: true, removed_from_input: ["credentials", "query string", "fragment"] });
    expect(body.server).toMatchObject({ slug: "com-example-cohort", page_url: "https://frontierbuilder.ai/mcp/servers/com-example-cohort/", last_tool_change: "2026-12-30", write_tools: ["delete_note"] });
  });
  it("finds registry-wide servers in the part files, with page_url null", async () => {
    const base = stub();
    const body = await (await handleCheck(get("/check?server=https://mcp.acme.example/weather"), deps(base))).json() as { found: boolean; server: { page_url: string | null; last_tool_change: string | null } };
    expect(body.found).toBe(true);
    expect(body.server.page_url).toBeNull();
    expect(body.server.last_tool_change).toBeNull();
  });
  it("says not tracked for unknown servers", async () => {
    const base = stub();
    const body = await (await handleCheck(get("/check?server=https://nothing.invalid.example/mcp"), deps(base))).json() as { found: boolean; server: unknown };
    expect(body).toMatchObject({ found: false, server: null });
  });
  it("answers 400 without a server value", async () => {
    const base = stub();
    const res = await handleCheck(get("/check"), deps(base));
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: string }).error).toBe("empty");
  });
  it("counts route, outcome, traffic and the User-Agent family only", async () => {
    const base = stub();
    const blobs: string[][] = [];
    const ds = { writeDataPoint: (p: { blobs?: string[] }) => void blobs.push(p.blobs ?? []) };
    const req = (q: string, ua: string) => new Request(`https://mcp.frontierbuilder.ai/check?server=${encodeURIComponent(q)}`, { headers: { "user-agent": ua } });
    await handleCheck(req("https://cohort.example.com/mcp", "curl/8.5.0"), deps(base), ds);
    await handleCheck(req("zzqx-secret.example", "Mozilla/5.0 (compatible; Claude-User/1.0)"), deps(base), ds);
    expect(blobs).toEqual([
      ["http_check", "ok", "real", "http", "n/a", "curl"],
      ["http_check", "not_found", "real", "http", "n/a", "claude-user"],
    ]);
  });
  it("is routed by the Worker with CORS open", async () => {
    const base = stub();
    const res = await worker.fetch(get("/check?server=Cohort%20Notes"), { SERVERS_URL: base, DEADLINES_URL: "http://none.test/d.json" });
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    expect(((await res.json()) as { found: boolean }).found).toBe(true);
  });
});

describe("GET /openapi.json", () => {
  /** Validate a value against one component schema of the served spec (refs resolved inside the spec). */
  function validator(name: string) {
    const ajv = new Ajv2020({ strict: false, allErrors: true });
    addFormats(ajv);
    ajv.addSchema({ $id: "spec", components: OPENAPI_SPEC.components });
    return ajv.compile({ $ref: `spec#/components/schemas/${name}` });
  }

  it("is served by the Worker as OpenAPI 3.1 with /check documented", async () => {
    const res = await worker.fetch(get("/openapi.json"), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/json");
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
    const spec = (await res.json()) as typeof OPENAPI_SPEC;
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.servers[0].url).toBe("https://mcp.frontierbuilder.ai");
    expect(spec.paths["/check"].get.operationId).toBe("checkMcpServer");
    expect(spec.paths["/check"].get.parameters[0]).toMatchObject({ name: "server", in: "query", required: true });
  });

  it("describes real /check replies: found, not tracked and 400", async () => {
    const base = stub();
    const ok = validator("CheckResponse");
    for (const q of ["https://cohort.example.com/mcp?token=x", "https://mcp.acme.example/weather", "https://nothing.invalid.example/mcp"]) {
      const body = await (await handleCheck(get(`/check?server=${encodeURIComponent(q)}`), deps(base))).json();
      expect(ok(body), JSON.stringify(ok.errors)).toBe(true);
    }
    const err = validator("Error");
    const bad = await (await handleCheck(get("/check"), deps(base))).json();
    expect(err(bad), JSON.stringify(err.errors)).toBe(true);
  });
});

describe("GET /data/", () => {
  it("serves the CSV and JSON exports with content type, licence link and cache", async () => {
    const base = stub();
    const csv = await worker.fetch(get("/data/servers.csv"), { SERVERS_URL: base });
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-type")).toBe("text/csv; charset=utf-8");
    expect(csv.headers.get("link")).toContain("creativecommons.org/licenses/by/4.0");
    expect(csv.headers.get("access-control-allow-origin")).toBe("*");
    expect(await csv.text()).toBe("slug,name\r\na,b\r\n");
    const js = await worker.fetch(get("/data/servers.json"), { SERVERS_URL: base });
    expect(js.headers.get("content-type")).toBe("application/json; charset=utf-8");
    const about = (await (await worker.fetch(get("/data/"), { SERVERS_URL: base })).json()) as { licence: { registry_data: { source: string } } };
    expect(about.licence.registry_data.source).toBe("https://registry.modelcontextprotocol.io");
  });
  it("answers 503 when the export cannot be fetched", async () => {
    vi.stubGlobal("fetch", async () => new Response("no", { status: 404 }));
    expect((await worker.fetch(get("/data/servers.csv"), { SERVERS_URL: "http://gone.test/latest/servers.json" })).status).toBe(503);
  });
  it("places the export next to servers.json", () => {
    expect(exportUrl("https://raw.githubusercontent.com/o/r/drift-data/latest/servers.json", "servers.csv")).toBe("https://raw.githubusercontent.com/o/r/drift-data/latest/export/servers.csv");
  });
});

describe("export", () => {
  const exp = buildExport([reg, cohort], "2027-01-01", "2027-01-01T09:00:00Z");
  it("has one flat row per server, sorted by slug, with licence and source", () => {
    expect(exp.count).toBe(2);
    const rows = exportObjects(exp);
    expect(rows.map((r) => r.slug)).toEqual(["com-example-cohort", "io-acme-weather"]);
    expect(exp.columns).toEqual(Object.keys(EXPORT_FIELDS));
    expect(exp.rows[0].length).toBe(exp.columns.length);
    expect(rows[1]).toMatchObject({ scan_list: "registry", page_url: null, write_tools_count: 1, destructive_tools_count: 1, last_tool_change: null });
    expect(exp.licence.scan_data.name).toBe("CC BY 4.0");
  });
  it("writes RFC 4180 CSV with a formula guard", () => {
    expect(csvField('say "hi", ok')).toBe('"say ""hi"", ok"');
    expect(csvField("=HYPERLINK(1)")).toBe("'=HYPERLINK(1)");
    expect(csvField(["a", "b"])).toBe("a; b");
    expect(csvField(null)).toBe("");
    const twoLines = exp.columns.map((c, i) => (c === "name" ? "two\r\nlines" : exp.rows[0][i]));
    const csv = exportCsv({ columns: exp.columns, rows: [...exp.rows, twoLines] });
    expect(csv.split("\r\n")[0]).toBe(Object.keys(EXPORT_FIELDS).join(","));
    expect(csvRecords(csv)).toBe(4);
  });
});
