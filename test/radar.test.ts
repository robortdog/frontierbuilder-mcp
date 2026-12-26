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
  workaround: "",
  evidence: "",
  source_url: "",
  tier: "confirmed",
  claim: "",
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
    workaround: "A pre-merge hook that blocks weakened tests.",
  }),
  rec({
    id: "2026-12-18-plumbline-mcp-research",
    date: "2026-12-18",
    name: "Plumbline Security (491-MCP Audit)",
    url: "https://plumblinesecurity.com/research/",
    category: "agent-security",
    pain_points: ["MCP servers contradicted their readOnlyHint annotations"],
    workaround: "A local MCP honeypot verifier.",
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
  it("reads the new schema: workaround, evidence, source_url", () => {
    const [r] = cleanRecords([
      {
        name: "New",
        status: "tracked",
        workaround: " Pin the version. ",
        evidence: "Our-Test",
        source_url: "https://frontierbuilder.ai/field-tests/007/",
      },
    ]);
    expect(r.workaround).toBe("Pin the version.");
    expect(r.evidence).toBe("our-test");
    expect(r.source_url).toBe("https://frontierbuilder.ai/field-tests/007/");
  });
  it("falls back to legacy tool_idea when workaround is absent", () => {
    const [legacy, both] = cleanRecords([
      { name: "Old", status: "tracked", tool_idea: "A pre-merge hook." },
      { name: "Both", status: "tracked", tool_idea: "old idea", workaround: "new workaround" },
    ]);
    expect(legacy.workaround).toBe("A pre-merge hook.");
    expect(legacy.evidence).toBe("");
    expect(legacy.source_url).toBe("");
    expect(both.workaround).toBe("new workaround");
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
  it("matches name, pain points, workaround and category", () => {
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
  it("shows workaround, evidence type and source_url for new-schema entries", () => {
    const [r] = cleanRecords([
      {
        name: "Claude Code",
        date: "2026-12-26",
        url: "https://code.claude.com/docs/en/overview",
        source: "Field Test #007",
        source_url: "https://frontierbuilder.ai/field-tests/007-mcp-tool-selection/",
        evidence: "our-test",
        pain_points: ["Price text steers tool choice"],
        workaround: "Keep pricing out of tool descriptions.",
        status: "tracked",
      },
    ]);
    const text = formatCheck("Claude Code", findBestMatch([r], "Claude Code"));
    expect(text).toContain("- URL: https://code.claude.com/docs/en/overview");
    expect(text).toContain("- Source: Field Test #007 (tracked 2026-12-26)");
    expect(text).toContain("- Source URL: https://frontierbuilder.ai/field-tests/007-mcp-tool-selection/");
    expect(text).toContain("- Evidence: our-test (Frontier Builder's own test)");
    expect(text).toContain("  - Price text steers tool choice");
    expect(text).toContain("- Workaround: Keep pricing out of tool descriptions.");
    expect(text).not.toContain("Tool idea");
    expect(text.trimEnd().endsWith(ATTRIBUTION)).toBe(true);
    const search = formatSearch([r], { query: "pricing" }, 1);
    expect(search).toContain("- Evidence: our-test");
    expect(search).toContain("- Workaround: Keep pricing out of tool descriptions.");
  });
  it("legacy entries show tool_idea as the workaround and omit evidence lines", () => {
    const [r] = cleanRecords([{ name: "Old", status: "tracked", tool_idea: "A local honeypot." }]);
    const text = formatCheck("Old", findBestMatch([r], "Old"));
    expect(text).toContain("- Workaround: A local honeypot.");
    expect(text).not.toContain("Evidence:");
    expect(text).not.toContain("Source URL:");
  });
  it("search matches words that only appear in the workaround", () => {
    const [r] = cleanRecords([
      { name: "Claude Code (headless / CI)", status: "tracked", workaround: "use --permission-mode auto" },
    ]);
    expect(searchRecords([r], { query: "permission" }).map((x) => x.name)).toEqual(["Claude Code (headless / CI)"]);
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

describe("tier: confirmed vs watch", () => {
  const raw = [
    { name: "Old Confirmed", date: "2026-12-01", status: "tracked", category: "coding-agent", pain_points: ["Agent loops forever"] },
    { name: "Fresh Agent", date: "2026-12-25", status: "tracked", tier: "watch", category: "coding-agent", claim: "Autonomous agent that loops on your tests" },
    { name: "Explicit Confirmed", date: "2026-12-20", status: "tracked", tier: "confirmed", category: "coding-agent", pain_points: ["Agent ignores lint"] },
  ];
  const recs = cleanRecords(raw);

  it("missing or unknown tier counts as confirmed", () => {
    expect(recs.map((r) => r.tier)).toEqual(["confirmed", "watch", "confirmed"]);
    expect(cleanRecords([{ name: "Z", tier: "bogus" }])[0].tier).toBe("confirmed");
  });
  it("search_radar lists confirmed entries before watch entries, even when the watch entry is newer", () => {
    expect(searchRecords(recs).map((r) => r.name)).toEqual(["Explicit Confirmed", "Old Confirmed", "Fresh Agent"]);
    expect(searchRecords(recs, { query: "agent" }).map((r) => r.name)).toEqual([
      "Explicit Confirmed",
      "Old Confirmed",
      "Fresh Agent",
    ]);
  });
  it("search matches a watch entry's claim", () => {
    expect(searchRecords(recs, { query: "autonomous" }).map((r) => r.name)).toEqual(["Fresh Agent"]);
  });
  it("watch entries are labeled new and unverified, with no pitfall wording", () => {
    const text = formatCheck("Fresh Agent", findBestMatch(recs, "Fresh Agent"));
    expect(text).toMatch(/^Verdict: new and unverified/);
    expect(text).toContain("## Fresh Agent [NEW, UNVERIFIED]");
    expect(text).toContain("- Claim: Autonomous agent that loops on your tests");
    expect(text).not.toMatch(/pitfall|workaround|pain/i);
    expect(text.trimEnd().endsWith(ATTRIBUTION)).toBe(true);
    const search = formatSearch(searchRecords(recs, { query: "autonomous" }), { query: "autonomous" }, 3);
    expect(search).toContain("[NEW, UNVERIFIED]");
    expect(search).not.toMatch(/pitfall/i);
  });
  it("check_tool prefers a confirmed entry over a watch entry with the same name", () => {
    const pair = cleanRecords([
      { name: "Dup", date: "2026-12-25", status: "tracked", tier: "watch", claim: "c" },
      { name: "Dup", date: "2026-12-01", status: "tracked", pain_points: ["p"] },
    ]);
    expect(findBestMatch(pair, "Dup")?.record.tier).toBe("confirmed");
  });
});
