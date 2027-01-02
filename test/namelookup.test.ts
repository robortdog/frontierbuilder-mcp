import { describe, expect, it } from "vitest";
import { buildNameIndex, findServer, nameCandidates, type LookupRow, type ServerFacts } from "../src/servers";

// Cost of a check_mcp_server name / registry-ID lookup over the registry-wide name table (lookup.json rows), at
// today's size (~14.5k rows, 2026-12-29) and at the full registry (~80k). Before the index, findServer over all rows
// took ~0.6-1.7 s CPU at 14.5k (Error 1102 on the Worker); the budget here is a few ms per lookup.
const WORDS = ["weather", "notes", "github", "slack", "postgres", "calendar", "search", "finance", "maps", "crm", "docs", "tracker", "stock", "invoice"];
function rows(n: number): LookupRow[] {
  const out: LookupRow[] = [];
  for (let i = 0; i < n; i++) {
    const a = WORDS[i % WORDS.length], b = WORDS[(i * 7) % WORDS.length];
    out.push([`${a} ${b} ${i}`, `io.vendor${i}/${a}-${b}`, `mcp.vendor${i}.example`]);
  }
  out.push(["Coil Live", "trade.coil/stock-market-scanner", "coil.trade"]);
  return out;
}
const stubs = (r: LookupRow[]) => r.map(([name, registryId, host]) => ({ slug: "", name, registryId, url: `https://${host}/`, tracking: "daily", lastOk: null }) as unknown as ServerFacts);
const lookup = (ix: ReturnType<typeof buildNameIndex>, q: string) => findServer(stubs(nameCandidates(ix, q)), q);

describe.each([14_523, 80_000])("name lookup cost at %i rows", (n) => {
  const r = rows(n);
  const t0 = performance.now();
  const ix = buildNameIndex(r);
  const build = performance.now() - t0;
  it("finds by registry ID, name, host and word, with few candidates", () => {
    expect(lookup(ix, "trade.coil/stock-market-scanner")?.server.name).toBe("Coil Live");
    expect(lookup(ix, "Coil Live")?.server.registryId).toBe("trade.coil/stock-market-scanner");
    expect(lookup(ix, "coil.trade")?.server.name).toBe("Coil Live");
    expect(lookup(ix, "stock-market-scanner")?.server.name).toBe("Coil Live");
    expect(nameCandidates(ix, "trade.coil/stock-market-scanner").length).toBe(1);
    expect(nameCandidates(ix, "weather").length).toBeLessThanOrEqual(200);
    expect(lookup(ix, "no such thing zzz")).toBeNull();
  });
  it("stays within a few ms per lookup", () => {
    const qs = ["trade.coil/stock-market-scanner", "Coil Live", "weather notes", "io.vendor123/maps-crm", "unknown zzzz"];
    const t = performance.now();
    for (let k = 0; k < 10; k++) for (const q of qs) lookup(ix, q);
    const per = (performance.now() - t) / (10 * qs.length);
    console.log(`${n} rows: index build ${build.toFixed(1)} ms (once per isolate per 5 min), ${per.toFixed(2)} ms per lookup`);
    // Generous for slow CI runners; locally ~1 ms at 14.5k and ~5 ms at 80k.
    expect(per).toBeLessThan(50);
    expect(build).toBeLessThan(1000);
  });
});

describe("name lookup picks the server named exactly so (Hugging Face, 2027-01-02)", () => {
  it("official co.huggingface/hf-mcp-server over the io.usefulapi/huggingface tail match", () => {
    const ix = buildNameIndex([
      ...rows(500),
      ["Hugging Face MCP by usefulapi", "io.usefulapi/huggingface", "huggingface.usefulapi.io"],
      ["Hugging Face", "co.huggingface/hf-mcp-server", "huggingface.co"],
    ]);
    const m = lookup(ix, "Hugging Face");
    expect(m?.server.registryId).toBe("co.huggingface/hf-mcp-server");
    expect(m?.others.map((s) => s.registryId)).toContain("io.usefulapi/huggingface");
  });
});
