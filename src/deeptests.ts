import { z } from "zod";
import snapshot from "./deeptests-snapshot.json";

/**
 * Frontier Builder deep tests (https://frontierbuilder.ai/deep-tests/): one hands-on run of every tool
 * of one MCP server package. Source of truth is the site's data/deep-tests/*.json; a compact copy is
 * bundled as src/deeptests-snapshot.json (npm run deeptests:snapshot). check_tool and check_mcp_server
 * attach the deep tests whose server matches.
 */

export interface DeepTestFinding {
  id: string;
  title: string;
  summary: string;
  workaround?: string;
  readme_quotes?: string[];
  links?: string[];
  evidence: string[];
}

export interface DeepTest {
  id: string;
  title: string;
  url: string;
  md_url: string;
  date: string;
  /** The server label from the title, e.g. "Playwright MCP". */
  label: string;
  package: { name: string; version: string; repo: string };
  target: string;
  summary: string;
  key_pitfall: string;
  findings: DeepTestFinding[];
  other_facts: string[];
  not_tested: string[];
  /** Normalized identity keys a query must equal (see deepTestKey). */
  keys: string[];
}

const str = (v: unknown): string => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown): string[] => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/**
 * Identity key for matching: lower-case, without a leading `npx [-y]`, a URL host prefix (github.com, npmjs.com/package),
 * an `@version` suffix, a trailing " server", and everything that is not a letter or digit.
 * "@playwright/mcp@latest", "npx @playwright/mcp" and "https://www.npmjs.com/package/@playwright/mcp" all give "playwrightmcp".
 */
export function deepTestKey(s: string): string {
  let t = s.trim().toLowerCase();
  t = t.replace(/^npx\s+(-y\s+)?/, "");
  t = t.replace(/^https?:\/\/(www\.)?(github\.com|npmjs\.com\/package)\//, "");
  t = t.replace(/(?<=.)@[^/@\s]*$/, "");
  t = t.replace(/\.git$/, "").replace(/\/+$/, "");
  t = t.replace(/[\s-]+server$/, "");
  return t.replace(/[^a-z0-9]+/g, "");
}

/** "Deep Test #001: We Ran Every Tool in Playwright MCP (10 Million ...)" -> "Playwright MCP". */
export function labelFromTitle(title: string): string {
  const m = title.match(/\b(?:in|of|on)\s+([A-Z][\w.-]*(?:\s+[A-Z][\w.-]*)*?\s+MCP)\b/);
  return m ? m[1] : "";
}

function keysFor(label: string, pkg: string, repo: string, extra: string[]): string[] {
  const keys = new Set<string>();
  for (const s of [label, pkg, ...extra]) if (s) keys.add(deepTestKey(s));
  // The repo identifies the server only when it is the package's own repo, not a monorepo like modelcontextprotocol/servers.
  const repoPath = repo.replace(/^https?:\/\/(www\.)?github\.com\//, "").replace(/\.git$/, "").replace(/\/+$/, "");
  const repoName = deepTestKey(repoPath.split("/").pop() ?? "");
  const pkgName = deepTestKey(pkg.split("/").pop() ?? "");
  if (repoPath.includes("/") && repoName && pkgName && (repoName.includes(pkgName) || pkgName.includes(repoName))) {
    keys.add(deepTestKey(repoPath));
  }
  keys.delete("");
  return [...keys];
}

function cleanFinding(v: unknown): DeepTestFinding | null {
  const f = obj(v);
  const id = str(f.id);
  const title = str(f.title);
  const summary = str(f.summary);
  if (!id || !title || !summary) return null;
  const out: DeepTestFinding = { id, title, summary, evidence: strs(f.evidence) };
  if (str(f.workaround)) out.workaround = str(f.workaround);
  if (strs(f.readme_quotes).length) out.readme_quotes = strs(f.readme_quotes);
  if (strs(f.links).length) out.links = strs(f.links);
  return out;
}

/** Accepts a site deep-test JSON (or a bundled compact copy); null if it lacks an id, title, url or package name. */
export function cleanDeepTest(v: unknown): DeepTest | null {
  const d = obj(v);
  const pkg = obj(d.package);
  const card = obj(d.card);
  const id = str(d.id);
  const title = str(d.title);
  const url = str(d.url);
  const pkgName = str(pkg.name);
  if (!id || !title || !/^https:\/\//.test(url) || !pkgName) return null;
  const label = str(d.label) || labelFromTitle(title) || pkgName;
  const repo = str(pkg.repo);
  return {
    id,
    title,
    url,
    md_url: str(d.md_url),
    date: str(d.date),
    label,
    package: { name: pkgName, version: str(pkg.version), repo },
    target: str(card.target) || str(d.target),
    summary: str(card.summary) || str(d.summary),
    key_pitfall: str(card.key_pitfall) || str(d.key_pitfall),
    findings: (Array.isArray(d.findings) ? d.findings : []).map(cleanFinding).filter((f): f is DeepTestFinding => !!f),
    other_facts: strs(d.other_facts),
    not_tested: strs(d.not_tested),
    keys: keysFor(label, pkgName, repo, strs(d.aliases)),
  };
}

export function cleanDeepTests(v: unknown): DeepTest[] {
  const list = Array.isArray(obj(v).deep_tests) ? (obj(v).deep_tests as unknown[]) : Array.isArray(v) ? v : [];
  return list
    .map(cleanDeepTest)
    .filter((d): d is DeepTest => !!d)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

let bundled: DeepTest[] | null = null;
export const bundledDeepTests = (): DeepTest[] => (bundled ??= cleanDeepTests(snapshot));

/**
 * The query's candidate keys: the whole string and each parenthesised part, e.g.
 * "Filesystem MCP server (@modelcontextprotocol/server-filesystem)" -> "filesystemmcp", "modelcontextprotocolserverfilesystem".
 */
function candidateKeys(s: string): string[] {
  const keys = new Set<string>([deepTestKey(s), deepTestKey(s.replace(/\([^)]*\)/g, " "))]);
  for (const m of s.matchAll(/\(([^)]*)\)/g)) keys.add(deepTestKey(m[1]));
  keys.delete("");
  return [...keys];
}

/**
 * Deep tests whose server is one of `names` (a query, a radar record name, a scanned server's names).
 * Exact identity match on normalised keys only, so "rae-playwright-mcp" does not get the Playwright MCP test.
 */
export function deepTestsFor(tests: DeepTest[], names: string[]): DeepTest[] {
  const want = new Set(names.flatMap(candidateKeys));
  return tests.filter((t) => t.keys.some((k) => want.has(k)));
}

// ---------------------------------------------------------------------------
// Output
// ---------------------------------------------------------------------------

export const deepTestSchema = z.looseObject({
  id: z.string(),
  title: z.string(),
  url: z.string().describe("The deep-test article."),
  md_url: z.string(),
  date: z.string().describe("YYYY-MM-DD the test ran."),
  server: z.string().describe('The server tested, e.g. "Playwright MCP".'),
  package: z.looseObject({ name: z.string(), version: z.string().describe("The exact version tested."), repo: z.string() }),
  target: z.string().describe("What was run: package version, environment."),
  summary: z.string(),
  key_pitfall: z.string(),
  findings: z.array(
    z.looseObject({
      id: z.string(),
      title: z.string(),
      summary: z.string(),
      workaround: z.string().nullable(),
      readme_quotes: z.array(z.string()).describe("Quoted from the server's own README, where the finding is documented behaviour."),
      links: z.array(z.string()),
      evidence: z.array(z.string()).describe("Raw result files behind the finding."),
    }),
  ),
  other_facts: z.array(z.string()),
  not_tested: z.array(z.string()),
});
export type DeepTestOut = z.infer<typeof deepTestSchema>;

export const withDeepTests = {
  deep_tests: z
    .array(deepTestSchema)
    .describe("Frontier Builder deep tests of this server (every tool run by hand on one version); empty when there is none."),
};

export function deepTestOut(t: DeepTest): DeepTestOut {
  return {
    id: t.id,
    title: t.title,
    url: t.url,
    md_url: t.md_url,
    date: t.date,
    server: t.label,
    package: t.package,
    target: t.target,
    summary: t.summary,
    key_pitfall: t.key_pitfall,
    findings: t.findings.map((f) => ({
      id: f.id,
      title: f.title,
      summary: f.summary,
      workaround: f.workaround ?? null,
      readme_quotes: f.readme_quotes ?? [],
      links: f.links ?? [],
      evidence: f.evidence,
    })),
    other_facts: t.other_facts,
    not_tested: t.not_tested,
  };
}

/** Text block for check_tool / check_mcp_server; "" when nothing matched. */
export function formatDeepTestAppendix(tests: DeepTest[]): string {
  if (!tests.length) return "";
  return tests
    .map((t) => {
      const version = t.package.version ? ` ${t.package.version}` : "";
      const lines = [
        `Deep test by Frontier Builder: ${t.target || `${t.package.name}${version}`}, tested ${t.date}.`,
        t.summary,
        "Findings:",
        ...t.findings.map((f) => `- ${f.title}: ${f.summary}${f.workaround ? ` Workaround: ${f.workaround}` : ""}`),
      ];
      if (t.other_facts.length) lines.push(`Also seen: ${t.other_facts.join(" ")}`);
      if (t.not_tested.length) lines.push(`Not tested: ${t.not_tested.join("; ")}.`);
      lines.push(`Facts apply to ${t.package.name}${version} as tested. Full results: ${t.url}`);
      return lines.join("\n");
    })
    .join("\n\n");
}
