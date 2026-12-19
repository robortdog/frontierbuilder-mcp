import { describe, expect, it } from "vitest";
import {
  ATTRIBUTION,
  SUBMIT_URL,
  cleanRecords,
  findBestMatch,
  formatCategories,
  formatCheck,
  formatSearch,
  listCategories,
  matchScore,
  normalize,
  searchRecords,
  type RadarRecord,
} from "../src/radar";

const rec = (o: Partial<RadarRecord>): RadarRecord => ({
  id: "x",
  date: "2026-12-01",
  name: "X",
  url: "",
  source: "",
  category: "devtools",
  pricing: "",
  pain_points: [],
  tool_idea: "",
  status: "tracked",
  ...o,
});

const RECORDS: RadarRecord[] = [
  rec({
    id: "2026-12-19-openqodex",
    date: "2026-12-19",
    name: "OpenQodex",
    url: "https://github.com/openqodex/openqodex",
    category: "coding-agent",
    pricing: "Open-source (Apache-2.0)",
    pain_points: ["Low review precision creates noisy PR comments"],
    tool_idea: "A pre-merge hook that blocks weakened tests.",
  }),
  rec({
    id: "2026-12-18-plumbline-mcp-research",
    date: "2026-12-18",
    name: "Plumbline Security (491-MCP Audit)",
    url: "https://plumblinesecurity.com/research/",
    category: "agent-security",
    pain_points: ["MCP servers contradicted their readOnlyHint annotations"],
    tool_idea: "A local MCP honeypot verifier.",
  }),
  rec({
    id: "2026-12-17-cursor",
    date: "2026-12-17",
    name: "Cursor",
    url: "https://cursor.com",
    category: "coding-agent",
    pricing: "Freemium",
    pain_points: ["Usage-based pricing surprises", "Agent edits unrelated files"],
  }),
  rec({ id: "2026-12-10-wandeo", date: "2026-12-10", name: "Wandeo", category: "devtools" }),
];

describe("cleanRecords", () => {
  it("drops example records and malformed rows, coerces fields", () => {
    const out = cleanRecords([
      { name: "Real", status: "tracked", pain_points: ["a", 3] },
      { name: "Demo", status: "example" },
      { name: "Demo2", status: "EXAMPLE" },
      { status: "tracked" },
      null,
      "junk",
    ]);
    expect(out.map((r) => r.name)).toEqual(["Real"]);
    expect(out[0].pain_points).toEqual(["a"]);
    expect(out[0].category).toBe("");
  });
  it("returns [] for non-arrays", () => {
    expect(cleanRecords({ a: 1 })).toEqual([]);
  });
});

describe("normalize", () => {
  it("lowercases and strips punctuation/accents", () => {
    expect(normalize("  Plumbline Security (491-MCP Audit) ")).toBe("plumbline security 491 mcp audit");
    expect(normalize("Café")).toBe("cafe");
  });
});

describe("searchRecords", () => {
  it("returns newest first with no query", () => {
    expect(searchRecords(RECORDS).map((r) => r.name)).toEqual([
      "OpenQodex",
      "Plumbline Security (491-MCP Audit)",
      "Cursor",
      "Wandeo",
    ]);
  });
  it("matches name, pain points, tool idea and category", () => {
    expect(searchRecords(RECORDS, { query: "cursor" })[0].name).toBe("Cursor");
    expect(searchRecords(RECORDS, { query: "noisy" }).map((r) => r.name)).toEqual(["OpenQodex"]);
    expect(searchRecords(RECORDS, { query: "honeypot" }).map((r) => r.name)).toEqual([
      "Plumbline Security (491-MCP Audit)",
    ]);
    expect(searchRecords(RECORDS, { query: "security" })[0].name).toContain("Plumbline");
  });
  it("requires every query token to match", () => {
    expect(searchRecords(RECORDS, { query: "pricing surprises" }).map((r) => r.name)).toEqual(["Cursor"]);
    expect(searchRecords(RECORDS, { query: "pricing honeypot" })).toEqual([]);
  });
  it("ranks name hits above body hits", () => {
    const rs = [
      rec({ name: "Alpha", date: "2026-12-30", pain_points: ["worse than mcp gateway"] }),
      rec({ name: "MCP Gateway", date: "2026-01-01" }),
    ];
    expect(searchRecords(rs, { query: "mcp gateway" })[0].name).toBe("MCP Gateway");
  });
  it("filters by category case-insensitively and respects limit", () => {
    expect(searchRecords(RECORDS, { category: "Coding-Agent" }).map((r) => r.name)).toEqual([
      "OpenQodex",
      "Cursor",
    ]);
    expect(searchRecords(RECORDS, { limit: 1 })).toHaveLength(1);
    expect(searchRecords(RECORDS, { limit: 0 })).toHaveLength(1);
    expect(searchRecords(RECORDS, { limit: 999 })).toHaveLength(4);
  });
});

describe("fuzzy matching", () => {
  it("matches exact, case and spacing variants", () => {
    expect(findBestMatch(RECORDS, "openqodex")?.record.name).toBe("OpenQodex");
    expect(findBestMatch(RECORDS, "Open Qodex")?.record.name).toBe("OpenQodex");
    expect(matchScore("OpenQodex", RECORDS[0])).toBe(1);
  });
  it("tolerates typos", () => {
    expect(findBestMatch(RECORDS, "OpenQodx")?.record.name).toBe("OpenQodex");
    expect(findBestMatch(RECORDS, "Wandoe")?.record.name).toBe("Wandeo");
  });
  it("matches the short name before parentheses and the domain", () => {
    expect(findBestMatch(RECORDS, "Plumbline Security")?.record.id).toBe("2026-12-18-plumbline-mcp-research");
    expect(findBestMatch(RECORDS, "plumbline")?.record.id).toBe("2026-12-18-plumbline-mcp-research");
    expect(findBestMatch(RECORDS, "cursor.com")?.record.name).toBe("Cursor");
  });
  it("returns null for unrelated names", () => {
    expect(findBestMatch(RECORDS, "Totally Unknown Tool")).toBeNull();
    expect(findBestMatch(RECORDS, "Copilot")).toBeNull();
    expect(findBestMatch(RECORDS, "")).toBeNull();
    expect(findBestMatch([], "Cursor")).toBeNull();
  });
});

describe("listCategories", () => {
  it("counts and sorts by count desc", () => {
    expect(listCategories(RECORDS)).toEqual([
      { category: "coding-agent", count: 2 },
      { category: "agent-security", count: 1 },
      { category: "devtools", count: 1 },
    ]);
  });
});

describe("formatting", () => {
  it("every output carries attribution", () => {
    const outs = [
      formatSearch(RECORDS.slice(0, 1), { query: "x" }, 4),
      formatSearch([], { query: "nothing" }, 4),
      formatCheck("Cursor", findBestMatch(RECORDS, "Cursor")),
      formatCheck("Nope", null),
      formatCategories(listCategories(RECORDS), 4),
    ];
    for (const o of outs) expect(o).toContain(ATTRIBUTION);
  });
  it("check_tool output has verdict, pitfalls, pricing, url", () => {
    const text = formatCheck("Cursor", findBestMatch(RECORDS, "Cursor"));
    expect(text).toMatch(/^Verdict: 2 known pitfalls reported/);
    expect(text).toContain("Usage-based pricing surprises");
    expect(text).toContain("Pricing: Freemium");
    expect(text).toContain("https://cursor.com");
  });
  it("not-tracked message links to the submit form", () => {
    const text = formatCheck("Nope", null);
    expect(text).toContain("not tracked yet");
    expect(text).toContain(SUBMIT_URL);
  });
  it("notes fuzzy matches", () => {
    expect(formatCheck("OpenQodx", findBestMatch(RECORDS, "OpenQodx"))).toContain('Closest match for "OpenQodx"');
  });
});
