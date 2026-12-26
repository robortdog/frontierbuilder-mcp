// Pure data + matching logic for the Frontier Builder radar. No Workers APIs here,
// so it can be unit-tested in plain Node.

export interface RadarRecord {
  id: string;
  date: string;
  name: string;
  url: string;
  source: string;
  category: string;
  pricing: string;
  pain_points: string[];
  /** Suggested workaround. Older radar.json entries used `tool_idea`; it is read as a fallback. */
  workaround: string;
  /** How the pitfall is known: issue | changelog | docs | user-report | research | our-test ("" if absent). */
  evidence: string;
  /** Link to the evidence behind the pitfalls ("" if absent). */
  source_url: string;
  /** "confirmed" (has user-reported pain points) or "watch" (new tool, no user reports yet). Missing = confirmed. */
  tier: "confirmed" | "watch";
  /** For watch entries: what the tool claims to do (watch entries have no pain_points/workaround). */
  claim: string;
  status: string;
}

export const EVIDENCE_LABELS: Record<string, string> = {
  issue: "issue tracker report",
  changelog: "vendor changelog",
  docs: "vendor documentation",
  "user-report": "user report",
  research: "third-party research",
  "our-test": "Frontier Builder's own test",
};

/** "our-test" -> "our-test (Frontier Builder's own test)"; unknown values are shown as-is. */
export function evidenceLabel(evidence: string): string {
  if (!evidence) return "";
  const label = EVIDENCE_LABELS[evidence];
  return label ? `${evidence} (${label})` : evidence;
}

export const SITE_URL = "https://frontierbuilder.ai";
export const ATTRIBUTION = "Source: Frontier Builder — https://frontierbuilder.ai";
export const SUBMIT_URL =
  "https://github.com/robortdog/frontierbuilder-site/issues/new?template=submit-tool.yml";

/** Keep only well-formed records that are not placeholders (status "example"). */
export function cleanRecords(raw: unknown): RadarRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: RadarRecord[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") continue;
    const rec = r as Record<string, unknown>;
    if (typeof rec.name !== "string" || !rec.name.trim()) continue;
    const status = typeof rec.status === "string" ? rec.status : "";
    if (status.toLowerCase() === "example") continue;
    out.push({
      id: str(rec.id),
      date: str(rec.date),
      name: rec.name.trim(),
      url: str(rec.url),
      source: str(rec.source),
      category: str(rec.category),
      pricing: str(rec.pricing),
      pain_points: Array.isArray(rec.pain_points)
        ? rec.pain_points.filter((p): p is string => typeof p === "string")
        : [],
      workaround: str(rec.workaround).trim() || str(rec.tool_idea).trim(),
      evidence: str(rec.evidence).trim().toLowerCase(),
      source_url: str(rec.source_url).trim(),
      tier: str(rec.tier).trim().toLowerCase() === "watch" ? "watch" : "confirmed",
      claim: str(rec.claim).trim(),
      status,
    });
  }
  return out;
}

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function normalize(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(s: string): string[] {
  return normalize(s).split(" ").filter(Boolean);
}

const byDateDesc = (a: RadarRecord, b: RadarRecord) =>
  b.date.localeCompare(a.date) || a.name.localeCompare(b.name);

/** 0 for confirmed, 1 for watch: confirmed entries always sort first. */
const tierRank = (r: RadarRecord) => (r.tier === "watch" ? 1 : 0);
const byTier = (a: RadarRecord, b: RadarRecord) => tierRank(a) - tierRank(b);

export interface SearchOptions {
  query?: string;
  category?: string;
  limit?: number;
}

export const DEFAULT_LIMIT = 10;
export const MAX_LIMIT = 50;

/**
 * Every query token must appear in the record's name, pain points, workaround or
 * category (watch entries: their claim). Confirmed entries come before watch entries;
 * within a tier results are ranked (name hits weigh most), then newest first.
 * With no query, returns the newest records (optionally within a category), confirmed first.
 */
export function searchRecords(records: RadarRecord[], opts: SearchOptions = {}): RadarRecord[] {
  const limit = Math.min(Math.max(Math.floor(opts.limit ?? DEFAULT_LIMIT), 1), MAX_LIMIT);
  const cat = opts.category ? normalize(opts.category) : "";
  let pool = cat ? records.filter((r) => normalize(r.category) === cat) : records.slice();

  const q = tokens(opts.query ?? "");
  if (q.length === 0) return pool.sort((a, b) => byTier(a, b) || byDateDesc(a, b)).slice(0, limit);

  const scored: { r: RadarRecord; score: number }[] = [];
  for (const r of pool) {
    const name = normalize(r.name);
    const pains = normalize([...r.pain_points, r.claim].join(" "));
    const idea = normalize(r.workaround);
    const category = normalize(r.category);
    let score = 0;
    let all = true;
    for (const t of q) {
      let s = 0;
      if (name.includes(t)) s += 5;
      if (category.includes(t)) s += 3;
      if (pains.includes(t)) s += 2;
      if (idea.includes(t)) s += 1;
      if (s === 0) {
        all = false;
        break;
      }
      score += s;
    }
    if (all) scored.push({ r, score });
  }
  scored.sort((a, b) => byTier(a.r, b.r) || b.score - a.score || byDateDesc(a.r, b.r));
  return scored.slice(0, limit).map((x) => x.r);
}

/** Edit distance with adjacent transpositions (optimal string alignment). */
export function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)),
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[a.length][b.length];
}

function similarity(a: string, b: string): number {
  const max = Math.max(a.length, b.length);
  return max === 0 ? 1 : 1 - editDistance(a, b) / max;
}

function hostLabel(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    // github.com/org/repo -> use repo name; producthunt.com/posts/x -> use x
    if (/(^|\.)github\.com$|(^|\.)producthunt\.com$/.test(host)) {
      const parts = new URL(url).pathname.split("/").filter(Boolean);
      return normalize(parts[parts.length - 1] ?? "");
    }
    return normalize(host.split(".").slice(0, -1).join(" "));
  } catch {
    return "";
  }
}

/** Score in [0,1] for how well `query` names this record. */
export function matchScore(query: string, r: RadarRecord): number {
  const q = normalize(query);
  if (!q) return 0;
  const qCompact = q.replace(/ /g, "");
  const name = normalize(r.name);
  // Names like "Plumbline Security (491-MCP Audit)": also try the part before "(".
  const shortName = normalize(r.name.split("(")[0]);
  const candidates = [name, shortName, hostLabel(r.url), normalize(r.id.replace(/^\d{4}-\d{2}-\d{2}-/, ""))]
    .filter(Boolean);

  let best = 0;
  for (const c of candidates) {
    const cCompact = c.replace(/ /g, "");
    if (c === q || cCompact === qCompact) return 1;
    // whole-word containment either way ("cursor" vs "cursor ide")
    if (` ${c} `.includes(` ${q} `) || ` ${q} `.includes(` ${c} `)) {
      best = Math.max(best, 0.9 * (Math.min(q.length, c.length) / Math.max(q.length, c.length)) + 0.1);
    }
    best = Math.max(best, similarity(qCompact, cCompact));
    // first-word match handles "plumbline" -> "plumbline security"
    const cFirst = c.split(" ")[0];
    if (cFirst.length >= 4 && cFirst === q.split(" ")[0]) best = Math.max(best, 0.8);
  }
  return best;
}

export const MATCH_THRESHOLD = 0.75;

export interface MatchResult {
  record: RadarRecord;
  score: number;
}

/**
 * Best fuzzy match by tool name, or null when nothing is close enough.
 * On equal scores a confirmed entry beats a watch entry, then the newer entry wins.
 */
export function findBestMatch(records: RadarRecord[], name: string): MatchResult | null {
  let best: MatchResult | null = null;
  for (const r of records) {
    const score = matchScore(name, r);
    const better =
      !best ||
      score > best.score ||
      (score === best.score &&
        (tierRank(r) < tierRank(best.record) ||
          (tierRank(r) === tierRank(best.record) && r.date > best.record.date)));
    if (better) {
      best = { record: r, score };
    }
  }
  return best && best.score >= MATCH_THRESHOLD ? best : null;
}

export function listCategories(records: RadarRecord[]): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const r of records) {
    const c = r.category || "uncategorized";
    counts.set(c, (counts.get(c) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([category, count]) => ({ category, count }))
    .sort((a, b) => b.count - a.count || a.category.localeCompare(b.category));
}

/**
 * One-line verdict. Deliberately modest: the radar records reported pain points,
 * it does not benchmark tools.
 */
export function verdict(r: RadarRecord): string {
  if (r.tier === "watch") {
    return `Verdict: new and unverified — on the watch list since ${r.date || "unknown date"} with no user reports yet, so nothing is known about it either way.`;
  }
  const n = r.pain_points.length;
  if (n === 0) {
    return `Verdict: tracked since ${r.date || "unknown date"} with no pitfalls recorded yet — no known red flags, but not independently tested.`;
  }
  return `Verdict: ${n} known pitfall${n === 1 ? "" : "s"} reported (tracked ${r.date || "unknown date"}) — check that "${r.pain_points[0]}" is not a deal-breaker for your use case before adopting.`;
}

export function formatRecord(r: RadarRecord): string {
  if (r.tier === "watch") {
    return [
      `## ${r.name} [NEW, UNVERIFIED]`,
      `- Status: new tool on the watch list; no user reports yet`,
      `- Category: ${r.category || "n/a"}`,
      `- Pricing: ${r.pricing || "n/a"}`,
      `- URL: ${r.url || "n/a"}`,
      `- Source: ${r.source || "n/a"} (added ${r.date || "n/a"})`,
      ...(r.source_url ? [`- Source URL: ${r.source_url}`] : []),
      ...(r.evidence ? [`- Evidence: ${evidenceLabel(r.evidence)}`] : []),
      `- Claim: ${r.claim || "n/a"}`,
    ].join("\n");
  }
  const lines = [
    `## ${r.name}`,
    `- Category: ${r.category || "n/a"}`,
    `- Pricing: ${r.pricing || "n/a"}`,
    `- URL: ${r.url || "n/a"}`,
    `- Source: ${r.source || "n/a"} (tracked ${r.date || "n/a"})`,
    ...(r.source_url ? [`- Source URL: ${r.source_url}`] : []),
    ...(r.evidence ? [`- Evidence: ${evidenceLabel(r.evidence)}`] : []),
    `- Pitfalls:`,
    ...(r.pain_points.length ? r.pain_points.map((p) => `  - ${p}`) : ["  - none recorded"]),
    `- Workaround: ${r.workaround || "n/a"}`,
  ];
  return lines.join("\n");
}

export function formatSearch(results: RadarRecord[], opts: SearchOptions, total: number): string {
  const filters = [
    opts.query ? `query "${opts.query}"` : "",
    opts.category ? `category "${opts.category}"` : "",
  ].filter(Boolean);
  const header = `Found ${results.length} record${results.length === 1 ? "" : "s"}${
    filters.length ? ` for ${filters.join(" and ")}` : " (newest first)"
  } out of ${total} tracked.`;
  if (results.length === 0) {
    return [
      header,
      "Try a broader query, call list_categories to see valid categories, or suggest a tool at " + SUBMIT_URL,
      "",
      ATTRIBUTION,
    ].join("\n");
  }
  return [header, ...results.map(formatRecord), ATTRIBUTION].join("\n\n");
}

export function formatCheck(name: string, match: MatchResult | null): string {
  if (!match) {
    return [
      `"${name}" is not tracked yet on the Frontier Builder radar, so there are no recorded pitfalls for it.`,
      `That is not a signal either way. To request coverage, submit it here: ${SUBMIT_URL}`,
      "",
      ATTRIBUTION,
    ].join("\n");
  }
  const { record, score } = match;
  const note =
    normalize(record.name) === normalize(name)
      ? ""
      : `\n(Closest match for "${name}", confidence ${Math.round(score * 100)}%.)`;
  return [verdict(record) + note, "", formatRecord(record), "", ATTRIBUTION].join("\n");
}

export function formatCategories(cats: { category: string; count: number }[], total: number): string {
  return [
    `${cats.length} categories, ${total} tracked records:`,
    ...cats.map((c) => `- ${c.category}: ${c.count}`),
    "",
    ATTRIBUTION,
  ].join("\n");
}
