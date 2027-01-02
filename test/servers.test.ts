import { describe, expect, it } from "vitest";
import { ATTRIBUTION } from "../src/radar";
import {
  METHOD_URL,
  brandLabels,
  cleanIndex,
  findServer,
  formatServerCheck,
  serverMatchScore,
  slugify,
  urlKey,
  type ServerFacts,
  type ServersIndex,
} from "../src/servers";
import snapshot from "../src/servers-snapshot.json";

const srv = (o: Partial<ServerFacts>): ServerFacts => ({
  slug: "x",
  name: "X",
  registryId: "com.x/x",
  url: "https://x.example/mcp",
  transport: "streamable-http",
  tracking: "daily",
  lastScanned: "2026-12-27",
  lastStatus: "ok",
  lastOk: "2026-12-27",
  auth: "none",
  authEvidence: "tools/list answered without credentials on 2026-12-27",
  toolCount: 3,
  writeTools: [],
  destructiveTools: [],
  suspiciousRules: [],
  recent: null,
  ...o,
});

const SERVERS: ServerFacts[] = [
  srv({
    slug: "com-stripe-mcp",
    name: "com.stripe/mcp",
    registryId: "com.stripe/mcp",
    url: "https://mcp.stripe.com",
    tracking: "once",
    lastScanned: "2026-12-19",
    lastStatus: "auth_required",
    lastStatusDetail: "initialize: HTTP 401 + WWW-Authenticate",
    lastOk: null,
    auth: "unknown",
    authEvidence: "credentials required on 2026-12-19 (initialize: HTTP 401 + WWW-Authenticate); the scanner does not record whether it is an API key or OAuth",
    toolCount: null,
  }),
  srv({
    slug: "audio-sona-sona",
    name: "Sona: AI music, sound effects and voice",
    registryId: "audio.sona/sona",
    url: "https://sona.audio/api/mcp",
    serverVersion: "1.0.0",
    toolCount: 20,
    writeTools: ["buy_tokens", "cancel_pack", "create_pack"],
    destructiveTools: ["buy_tokens", "cancel_pack"],
    suspiciousRules: ["call_this_first"],
    recent: { from: "2026-12-19", to: "2026-12-27", added: ["buy_tokens"], removed: [], versionFrom: "1.0.0", versionTo: "1.0.0", versionChanged: false },
  }),
  srv({
    slug: "ai-greenlandai-greenlandai",
    name: "GreenlandAI",
    registryId: "ai.greenlandai/greenlandai",
    url: "https://mcp.greenlandai.ai/mcp",
    recent: { from: "2026-12-19", to: "2026-12-27", added: [], removed: ["old_tool"], versionFrom: "0.8.3", versionTo: "0.9.0", versionChanged: true },
  }),
  srv({ slug: "io-github-acme-tools", name: "Acme Tools", registryId: "io.github.acme/tools", url: "https://acme.example.com/mcp" }),
  srv({ slug: "io-github-acme-tools-sse", name: "Acme Tools (SSE)", registryId: "io.github.acme/tools-sse", url: "https://acme.example.com/sse", transport: "sse" }),
];

const INDEX: ServersIndex = {
  generated: "2026-12-27T08:00:00Z",
  latestRun: "2026-12-27.0757",
  latestScan: "2026-12-27",
  baselineScan: "2026-12-19",
  methodUrl: METHOD_URL,
  servers: SERVERS,
};

const ask = (q: string) => formatServerCheck(q, INDEX, findServer(SERVERS, q));

describe("urlKey / slugify / brandLabels", () => {
  it("normalises URLs", () => {
    expect(urlKey("https://WWW.Example.com/mcp/")).toBe("example.com/mcp");
    expect(urlKey("example.com/mcp")).toBe("example.com/mcp");
    expect(urlKey("http://example.com")).toBe("example.com");
    expect(urlKey("not a url")).toBeNull();
    expect(urlKey("")).toBeNull();
  });
  it("slugifies registry names", () => {
    expect(slugify("io.github.Foo/bar_mcp")).toBe("io-github-foo-bar-mcp");
    expect(slugify("!!!")).toBe("server");
  });
  it("extracts brand labels and skips generic ones", () => {
    expect(brandLabels({ url: "https://mcp.stripe.com", registryId: "com.stripe/mcp" })).toEqual(["stripe"]);
    expect(brandLabels({ url: "https://x.workers.dev/mcp", registryId: "io.github.someone/x" })).toEqual(["someone"]);
  });
});

describe("findServer", () => {
  it("matches by exact URL, with or without scheme / trailing slash", () => {
    for (const q of ["https://sona.audio/api/mcp", "sona.audio/api/mcp/", "HTTPS://SONA.AUDIO/api/mcp"]) {
      const m = findServer(SERVERS, q);
      expect(m?.server.slug).toBe("audio-sona-sona");
      expect(m?.score).toBe(1);
    }
  });
  it("matches by host and lists other servers on the same host", () => {
    const m = findServer(SERVERS, "acme.example.com");
    expect(m?.server.slug).toMatch(/^io-github-acme-tools/);
    expect(m?.others.length).toBe(1);
  });
  it("matches by registry name and by name, fuzzily", () => {
    expect(findServer(SERVERS, "audio.sona/sona")?.score).toBe(1);
    expect(findServer(SERVERS, "com.stripe/mcp")?.server.slug).toBe("com-stripe-mcp");
    expect(findServer(SERVERS, "greenlandai")?.server.slug).toBe("ai-greenlandai-greenlandai");
    expect(findServer(SERVERS, "GreenlndAI")?.server.slug).toBe("ai-greenlandai-greenlandai");
    expect(findServer(SERVERS, "stripe")?.server.slug).toBe("com-stripe-mcp");
  });
  it("prefers the server named exactly so, or by its own namespace, over a registry-tail match (Hugging Face case)", () => {
    const thirdParty = srv({ slug: "io-usefulapi-huggingface", name: "Hugging Face MCP by usefulapi", registryId: "io.usefulapi/huggingface", url: "https://huggingface.usefulapi.io/mcp" });
    const official = srv({ slug: "co-huggingface-hf-mcp-server", name: "Hugging Face", registryId: "co.huggingface/hf-mcp-server", url: "https://huggingface.co/mcp", lastStatus: "auth_required", lastOk: null });
    const nsOnly = srv({ slug: "co-huggingface-other", name: "HF Hub", registryId: "co.huggingface/huggingface", url: "https://hf.co/mcp", lastStatus: "auth_required", lastOk: null });
    // Both score 1; without the rank the third party won on "scan ok".
    expect(serverMatchScore("Hugging Face", thirdParty)).toBe(1);
    expect(serverMatchScore("Hugging Face", official)).toBe(1);
    expect(findServer([thirdParty, official], "Hugging Face")?.server.slug).toBe("co-huggingface-hf-mcp-server");
    expect(findServer([thirdParty, official], "hugging face")?.others.map((s) => s.slug)).toEqual(["io-usefulapi-huggingface"]);
    // Namespace brand beats a foreign registry tail when neither display name is exact.
    expect(findServer([thirdParty, nsOnly], "huggingface")?.server.slug).toBe("co-huggingface-other");
    // Exact URL / registry ID still win outright.
    expect(findServer([thirdParty, official], "https://huggingface.usefulapi.io/mcp")?.server.slug).toBe("io-usefulapi-huggingface");
    expect(findServer([thirdParty, official], "io.usefulapi/huggingface")?.server.slug).toBe("io-usefulapi-huggingface");
  });
  it("returns null for unknown or generic queries", () => {
    for (const q of ["notion", "mcp", "github", "https://example.org/mcp", "   "]) {
      expect(findServer(SERVERS, q)).toBeNull();
    }
    expect(serverMatchScore("", SERVERS[0])).toBe(0);
  });
});

describe("formatServerCheck", () => {
  it("states a payment offer and the transport that answered as facts", async () => {
    const { formatServer } = await import("../src/servers");
    const { serverFactsOut, serverFactsSchema } = await import("../src/structured");
    const pay = srv({
      lastStatus: "payment_required", lastStatusDetail: "initialize: HTTP 402 (x402) {}", lastOk: null, toolCount: null, httpStatus: 402,
      paymentScheme: "x402", transport: "sse", answeredTransport: "streamable-http", auth: "unknown", authEvidence: "payment offer (HTTP 402) on 2026-12-27",
    });
    const t = formatServer(pay, METHOD_URL);
    expect(t).toContain("URL: https://x.example/mcp (sse; answered on streamable-http in the latest scan)");
    expect(t).toContain("result: payment required (HTTP 402 with a payment offer) (initialize: HTTP 402 (x402) {})");
    expect(t).toContain("Payment: HTTP 402 with a payment offer (x402 protocol); nothing was paid");
    expect(t).not.toMatch(/\b(dangerous|risky|unsafe|scam|score:)\b/i);
    const out = serverFactsOut(pay);
    expect(out).toMatchObject({ last_status: "payment_required", payment_scheme: "x402", answered_transport: "streamable-http" });
    expect(serverFactsSchema.safeParse(out).success).toBe(true);
    expect(serverFactsOut(srv({})).payment_scheme).toBeNull();
    expect(serverFactsOut(srv({}))).toMatchObject({ payment: null, payment_history: [], payment_changes: [] });
  });
  it("returns facts for a scanned server and ends with scan date, method and source", () => {
    const t = ask("https://sona.audio/api/mcp");
    expect(t).toContain("MCP server: Sona: AI music, sound effects and voice (registry name: audio.sona/sona)");
    expect(t).toContain("URL: https://sona.audio/api/mcp (streamable-http)");
    expect(t).toContain("Last scanned: 2026-12-27, result: tools/list answered");
    expect(t).toContain("Auth seen: none — tools/list answered without credentials");
    expect(t).toContain("Tools: 20");
    expect(t).toContain("Write/delete-type tools: 3 (buy_tokens, cancel_pack, create_pack)");
    expect(t).toContain("of which destructive/delete-type: 2 (buy_tokens, cancel_pack)");
    expect(t).toContain("Suspicious-text rule hits: call_this_first");
    expect(t).toContain("2026-12-19 -> 2026-12-27: 1 tool(s) added (buy_tokens); no tools removed; server version unchanged (1.0.0)");
    expect(t).toContain("Page: https://frontierbuilder.ai/mcp/servers/audio-sona-sona/");
    expect(t.endsWith(`Scan date: 2026-12-27. Method: ${METHOD_URL}\n${ATTRIBUTION}`)).toBe(true);
    expect(t).not.toContain("Closest match");
  });
  it("states facts only: no scores, ratings or judgement words", () => {
    for (const q of ["sona.audio/api/mcp", "stripe", "greenlandai"]) {
      expect(ask(q)).not.toMatch(/\b(dangerous|risky|unsafe|safe|score:|grade|rating|[A-F] grade)\b/i);
    }
  });
  it("says plainly when auth was required and tools were never seen", () => {
    const t = ask("mcp.stripe.com");
    expect(t).toContain("result: credentials required (initialize: HTTP 401 + WWW-Authenticate)");
    expect(t).toContain("Auth seen: unknown — credentials required");
    expect(t).toContain("Tools: not seen");
    expect(t).not.toContain("Write/delete-type");
    expect(t).toContain("not available (scanned once");
    expect(t.endsWith(`Scan date: 2026-12-19. Method: ${METHOD_URL}\n${ATTRIBUTION}`)).toBe(true);
  });
  it("reports version changes and removed tools", () => {
    const t = ask("GreenlandAI");
    expect(t).toContain("no tools added; 1 tool(s) removed (old_tool); server version changed (0.8.3 -> 0.9.0)");
  });
  it("flags fuzzy matches with their confidence", () => {
    expect(ask("GreenlndAI")).toMatch(/^Closest match for "GreenlndAI" \(match confidence \d+%\):/);
  });
  it("states plainly when a server is not tracked", () => {
    const t = ask("notion");
    expect(t).toMatch(/^"notion" is not tracked: it does not match any of the 5 MCP servers/);
    expect(t).toContain("not a signal either way");
    expect(t.endsWith(`Scan date: 2026-12-27. Method: ${METHOD_URL}\n${ATTRIBUTION}`)).toBe(true);
  });
});

describe("cleanIndex and the bundled snapshot", () => {
  it("rejects unusable input", () => {
    expect(cleanIndex(null)).toBeNull();
    expect(cleanIndex({ servers: [] , latestScan: "2026-12-27" })).toBeNull();
    expect(cleanIndex({ servers: [{ name: 1 }], latestScan: "2026-12-27" })).toBeNull();
  });
  it("loads the bundled snapshot with unique slugs and well-formed facts", () => {
    const idx = cleanIndex(snapshot)!;
    expect(idx.servers.length).toBeGreaterThan(500);
    const slugs = new Set(idx.servers.map((s) => s.slug));
    expect(slugs.size).toBe(idx.servers.length);
    for (const s of idx.servers) {
      expect(s.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(s.destructiveTools.every((n) => s.writeTools.includes(n))).toBe(true);
      if (s.lastOk === null) expect(s.toolCount).toBeNull();
      if (s.auth === "none") expect(s.lastStatus).toBe("ok");
    }
    // A known scanned server resolves by URL.
    expect(findServer(idx.servers, "https://mcp.stripe.com")?.server.registryId).toBe("com.stripe/mcp");
  });
});
