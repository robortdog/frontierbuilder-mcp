/**
 * Field Test #004: what happens when an agent loads 10 MCP servers at once.
 *
 * Offline: re-uses a saved audit results.json (no network, no re-scan).
 *
 *   npx tsx audit/scripts/stacks.ts [results.json] [outDir]
 *
 * Writes <outDir>/stacks.json and <outDir>/stacks.md.
 *
 * Stack token cost = sum of each server's o200k_base count of JSON [{name, description, inputSchema}]
 * (the same number Field Test #003 reports per server). Joining 10 arrays adds ~1 token per server boundary,
 * which we ignore.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { countTokens as o200k } from "gpt-tokenizer/encoding/o200k_base";

type PerTool = { name: string; score: number; issues: string[] };
type Server = {
  name: string;
  registryId: string;
  url: string;
  isReference: boolean;
  status: string;
  metrics?: {
    toolCount: number;
    tokens: { tokenizer: number; heaviestTool: { name: string; tokens: number } | null };
    friendliness: { score: number; perTool: PerTool[] };
  };
};

const resultsPath = process.argv[2] ?? "audit/results/2026-12-19/sample-1000/results.json";
const outDir = process.argv[3] ?? "audit/results/2026-12-19/stacks-10";
const DRAWS = 1000;
const STACK = 10;
const SEED = 20261225;
const WINDOWS = [200_000, 1_000_000];

const data = JSON.parse(readFileSync(resultsPath, "utf8")) as { meta: Record<string, unknown>; servers: Server[] };
// Pool: servers that answered tools/list with >=1 tool. Our own reference server is excluded from the pool.
const pool = data.servers.filter((s) => s.status === "ok" && s.metrics && s.metrics.toolCount > 0 && !s.isReference);
const byId = new Map(pool.map((s) => [s.registryId, s]));

const publisher = (s: Server) => s.registryId.split("/")[0];
const tok = (s: Server) => s.metrics!.tokens.tokenizer;

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** k distinct items, partial Fisher-Yates over a copy sorted by registryId (order-independent). */
function draw(items: Server[], k: number, rnd: () => number, distinctPublishers = false): Server[] {
  const a = items.slice();
  const out: Server[] = [];
  const pubs = new Set<string>();
  for (let i = 0; i < a.length && out.length < k; i++) {
    const j = i + Math.floor(rnd() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
    if (distinctPublishers && pubs.has(publisher(a[i]))) continue; // a real user rarely installs two clones from one publisher
    pubs.add(publisher(a[i]));
    out.push(a[i]);
  }
  return out;
}
const sortedPool = pool.slice().sort((a, b) => a.registryId.localeCompare(b.registryId));

/** Normalize a tool name for near-duplicate matching. */
function splitTokens(name: string): string[] {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}
const VERBS = new Set("get list search find fetch read query lookup create add update set delete remove submit send run execute check validate compute calculate generate make build start stop open close".split(" "));
/** If every tool of a server starts with the same first token (and the server has >=2 tools), that token is a namespace. */
function serverPrefix(tools: PerTool[]): string | null {
  if (tools.length < 2) return null;
  const firsts = new Set(tools.map((t) => splitTokens(t.name)[0]));
  if (firsts.size !== 1) return null;
  const p = [...firsts][0];
  // keep it only if stripping leaves something for every tool
  return tools.every((t) => splitTokens(t.name).length > 1) ? p : null;
}
function coreName(name: string, prefix: string | null): string {
  let t = splitTokens(name);
  if (prefix && t[0] === prefix && t.length > 1) t = t.slice(1);
  return t.join("_");
}

type Collision = { name: string; kind: "exact" | "near"; servers: string[]; crossPublisher: boolean; sameSoftware: boolean; tools: string[] };
/** Servers whose full tool-name lists are identical are treated as the same software (a template deployed under many domains). */
const toolSig = (s: Server) => s.metrics!.friendliness.perTool.map((t) => t.name).sort().join("|");

function collisions(stack: Server[]): Collision[] {
  const exact = new Map<string, { s: Server; tool: string }[]>();
  const near = new Map<string, { s: Server; tool: string }[]>();
  for (const s of stack) {
    const tools = s.metrics!.friendliness.perTool;
    const pre = serverPrefix(tools);
    const seenE = new Set<string>(), seenN = new Set<string>();
    for (const t of tools) {
      if (!seenE.has(t.name)) { seenE.add(t.name); (exact.get(t.name) ?? exact.set(t.name, []).get(t.name)!).push({ s, tool: t.name }); }
      const c = coreName(t.name, pre);
      if (c && !seenN.has(c)) { seenN.add(c); (near.get(c) ?? near.set(c, []).get(c)!).push({ s, tool: t.name }); }
    }
  }
  const out: Collision[] = [];
  const exactNames = new Set<string>();
  for (const [name, hits] of exact) if (hits.length > 1) {
    exactNames.add(name);
    out.push({ name, kind: "exact", servers: hits.map((h) => h.s.registryId), tools: hits.map((h) => h.tool), crossPublisher: new Set(hits.map((h) => publisher(h.s))).size > 1, sameSoftware: new Set(hits.map((h) => toolSig(h.s))).size === 1 });
  }
  for (const [name, hits] of near) if (hits.length > 1) {
    // near-only: not already an exact collision on all of the same tools
    const toolNames = new Set(hits.map((h) => h.tool));
    if (toolNames.size === 1 && exactNames.has([...toolNames][0])) continue;
    out.push({ name, kind: "near", servers: hits.map((h) => h.s.registryId), tools: hits.map((h) => h.tool), crossPublisher: new Set(hits.map((h) => publisher(h.s))).size > 1, sameSoftware: new Set(hits.map((h) => toolSig(h.s))).size === 1 });
  }
  return out;
}

function stackStats(stack: Server[]) {
  const tokens = stack.reduce((a, s) => a + tok(s), 0);
  const tools = stack.flatMap((s) => s.metrics!.friendliness.perTool);
  const noWhen = tools.filter((t) => t.issues.includes("no_when_to_use")).length;
  const cols = collisions(stack);
  const heaviest = stack.slice().sort((a, b) => tok(b) - tok(a))[0];
  // names-only catalog: what a client pays if it lists names up front and loads definitions on demand
  const namesOnly = o200k(JSON.stringify(stack.flatMap((s) => s.metrics!.friendliness.perTool.map((t) => t.name))), { disallowedSpecial: new Set() } as never);
  return {
    servers: stack.length,
    tools: tools.length,
    tokens,
    pctOf200k: (100 * tokens) / WINDOWS[0],
    pctOf1M: (100 * tokens) / WINDOWS[1],
    heaviestServer: { id: heaviest.registryId, tokens: tok(heaviest), share: tok(heaviest) / tokens },
    namesOnlyTokens: namesOnly,
    noWhenToUse: noWhen,
    noWhenToUseShare: tools.length ? noWhen / tools.length : 0,
    meanFriendliness: tools.length ? tools.reduce((a, t) => a + t.score, 0) / tools.length : 0,
    exactCollisions: cols.filter((c) => c.kind === "exact"),
    nearCollisions: cols.filter((c) => c.kind === "near"),
    crossPublisherCollisions: cols.filter((c) => c.crossPublisher),
    independentCollisions: cols.filter((c) => c.crossPublisher && !c.sameSoftware),
    publishers: new Set(stack.map(publisher)).size,
  };
}

// ---------- Hand-built stacks (all servers answered tools/list on 2026-12-19) ----------
const HAND: Record<string, { label: string; why: string; ids: string[] }> = {
  dev: {
    label: "Developer / ops stack",
    why: "Read web pages and docs, look at GitHub, lint agent configs, deploy, check CVEs, convert docs, UI components, status pages, a throwaway inbox for sign-up tests.",
    ids: [
      "io.github.strale-io/web-reader",
      "art.maddegen.agent/synapse-web",
      "com.gitshine/gitshine",
      "io.github.0xmariowu/agentlint",
      "page.aft/mcp",
      "io.github.cyanheads/cisa-cybersecurity-mcp-server",
      "io.github.Anon2052/doc-convert-mcp",
      "io.github.BlueStarSystem/aura-ui",
      "io.usefulapi/instatus",
      "io.github.x1ds/tempm",
    ],
  },
  productivity: {
    label: "Productivity / assistant stack",
    why: "Meeting notes, spreadsheet diff, URL summaries and digests, webinars, web reading, weather, travel search, agent memory, address lookup, invoice reading.",
    ids: [
      "io.github.theluckystrike/meeting-notes-transcript-summary",
      "io.github.theluckystrike/sheet-compare",
      "io.github.wzltmp/mcp-automations",
      "io.usefulapi/livewebinar",
      "site.chatgpt.army20160422.agentread-json-api/agentread",
      "io.github.cyanheads/open-meteo-mcp-server",
      "com.breckenwander/travel-connector",
      "io.github.SynapseLayer/synapse-layer",
      "io.github.Qaida-io/qaida-mcp",
      "io.github.theluckystrike/invoice-reader",
    ],
  },
  data: {
    label: "Data / research stack",
    why: "Public statistics, weather, biodiversity, museum collections, SEC filings, open datasets, Korean and Romanian public data, UK postcodes, health datasets.",
    ids: [
      "io.github.cyanheads/eurostat-mcp-server",
      "io.github.cyanheads/open-meteo-mcp-server",
      "io.github.cyanheads/gbif-biodiversity-mcp-server",
      "io.github.cyanheads/art-institute-chicago-mcp-server",
      "com.datakoot/sec-edgar-filings",
      "io.github.tradinglookup/data",
      "dev.datagokr/datagokr",
      "ro.carteamare/mcp",
      "uk.postcodecontext/mcp",
      "io.github.sigaihealth/ocean",
    ],
  },
};

const stacks: Record<string, { label: string; why: string; ids: string[] }> = { ...HAND };
for (const [k, v] of Object.entries(HAND)) for (const id of v.ids) if (!byId.has(id)) throw new Error(`${k}: ${id} not in open pool`);

const rndStack = mulberry32(SEED);
stacks.random = {
  label: `Random 10 (seed ${SEED})`,
  why: "First draw of 10 servers from 10 different publishers in the open pool, mulberry32 partial Fisher-Yates over the pool sorted by registryId.",
  ids: draw(sortedPool, STACK, rndStack, true).map((s) => s.registryId),
};
const byTokens = pool.slice().sort((a, b) => tok(b) - tok(a));
// heaviest server per publisher, so the worst case isn't two clones of the same server
const seenPub = new Set<string>();
const heaviestPerPub = byTokens.filter((s) => (seenPub.has(publisher(s)) ? false : (seenPub.add(publisher(s)), true)));
stacks.worst = { label: "Worst case: 10 heaviest", why: "The heaviest server of each of the 10 heaviest publishers (includes the 17,116-tool catalog).", ids: heaviestPerPub.slice(0, 10).map((s) => s.registryId) };
stacks.worstExcl = { label: "Worst case without the 2.4M-token catalog", why: "Same rule, publishers ranked 2-11.", ids: heaviestPerPub.slice(1, 11).map((s) => s.registryId) };

const stackResults = Object.fromEntries(
  Object.entries(stacks).map(([k, v]) => {
    const ss = v.ids.map((id) => byId.get(id)!);
    return [k, { ...v, members: ss.map((s) => ({ id: s.registryId, name: s.name, tools: s.metrics!.toolCount, tokens: tok(s) })), stats: stackStats(ss) }];
  }),
);

// ---------- 1,000 random draws ----------
function pct(sorted: number[], p: number) { return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]; }
function median(sorted: number[]) { const n = sorted.length; return n % 2 ? sorted[(n - 1) / 2] : (sorted[n / 2 - 1] + sorted[n / 2]) / 2; }
function dist(xs: number[]) {
  const s = xs.slice().sort((a, b) => a - b);
  return { min: s[0], p10: pct(s, 0.1), median: median(s), mean: s.reduce((a, b) => a + b, 0) / s.length, p90: pct(s, 0.9), p99: pct(s, 0.99), max: s[s.length - 1] };
}

function simulate(p: Server[], label: string, seed: number, distinctPublishers: boolean) {
  const rnd = mulberry32(seed);
  const sp = p.slice().sort((a, b) => a.registryId.localeCompare(b.registryId));
  const rows = [] as ReturnType<typeof stackStats>[];
  for (let i = 0; i < DRAWS; i++) rows.push(stackStats(draw(sp, STACK, rnd, distinctPublishers)));
  const share = (f: (r: (typeof rows)[number]) => boolean) => rows.filter(f).length / rows.length;
  return {
    label,
    distinctPublishers,
    poolSize: p.length,
    draws: DRAWS,
    seed,
    tokens: dist(rows.map((r) => r.tokens)),
    tokensPerDraw: rows.map((r) => r.tokens), // for charts
    tools: dist(rows.map((r) => r.tools)),
    namesOnlyTokens: dist(rows.map((r) => r.namesOnlyTokens)),
    noWhenToUseShare: dist(rows.map((r) => r.noWhenToUseShare)),
    heaviestShare: dist(rows.map((r) => r.heaviestServer.share)),
    over: Object.fromEntries([10_000, 20_000, 50_000, 100_000, 200_000, 1_000_000].map((t) => [t, share((r) => r.tokens > t)])),
    over5pctOf200k: share((r) => r.tokens > 10_000),
    anyExact: share((r) => r.exactCollisions.length > 0),
    anyNear: share((r) => r.exactCollisions.length + r.nearCollisions.length > 0),
    anyCrossPublisher: share((r) => r.crossPublisherCollisions.length > 0),
    anyCrossPublisherExact: share((r) => r.crossPublisherCollisions.some((c) => c.kind === "exact")),
    anyIndependent: share((r) => r.independentCollisions.length > 0),
    anyIndependentExact: share((r) => r.independentCollisions.some((c) => c.kind === "exact")),
    independentPerDraw: dist(rows.map((r) => r.independentCollisions.length)),
    topIndependentNames: topNames(rows.flatMap((r) => r.independentCollisions.map((c) => c.name))),
    collidingNamesPerDraw: dist(rows.map((r) => r.exactCollisions.length + r.nearCollisions.length)),
    crossPubCollidingNamesPerDraw: dist(rows.map((r) => r.crossPublisherCollisions.length)),
    sameServerPublisherDraws: share((r) => r.publishers < r.servers),
    topCrossPublisherNames: topNames(rows.flatMap((r) => r.crossPublisherCollisions.map((c) => c.name))),
  };
}
function topNames(names: string[]) {
  const m = new Map<string, number>();
  for (const n of names) m.set(n, (m.get(n) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([name, draws]) => ({ name, draws }));
}

const largest = byTokens[0];
const sims = {
  distinct: simulate(pool, "10 different publishers (main)", SEED + 1, true),
  distinctExclLargest: simulate(pool.filter((s) => s !== largest), `10 different publishers, excluding ${largest.registryId}`, SEED + 1, true),
  any: simulate(pool, "Any 10 servers (clones from one publisher allowed)", SEED + 1, false),
};

// Pool-level name stats: how common are generic names across servers (cross-publisher)?
const nameServers = new Map<string, Set<string>>();
const namePubs = new Map<string, Set<string>>();
for (const s of pool) {
  const pre = serverPrefix(s.metrics!.friendliness.perTool);
  for (const t of s.metrics!.friendliness.perTool) {
    const c = coreName(t.name, pre);
    (nameServers.get(c) ?? nameServers.set(c, new Set()).get(c)!).add(s.registryId);
    (namePubs.get(c) ?? namePubs.set(c, new Set()).get(c)!).add(publisher(s));
  }
}
const commonNames = [...namePubs.entries()].map(([n, p]) => ({ name: n, publishers: p.size, servers: nameServers.get(n)!.size })).sort((a, b) => b.publishers - a.publishers).slice(0, 20);

const out = {
  meta: { source: resultsPath, scanDate: data.meta.date, tokenizer: data.meta.tokenizer, pool: pool.length, excludedReference: true, stackSize: STACK, draws: DRAWS, seed: SEED, generated: new Date().toISOString() },
  stacks: stackResults,
  simulations: sims,
  commonNamesAcrossPublishers: commonNames,
};

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "stacks.json"), JSON.stringify(out, null, 1));

// ---------- markdown ----------
const f = (n: number) => Math.round(n).toLocaleString("en-US");
const p1 = (x: number) => (100 * x).toFixed(1) + "%";
let md = `# 10 MCP servers at once — stack analysis (scan ${data.meta.date})\n\n`;
md += `Source: \`${resultsPath}\` (no re-scan). Pool: ${pool.length} servers that answered \`tools/list\` with ≥1 tool (reference server excluded). Tokens: ${data.meta.tokenizer}, sum of per-server counts.\n\n`;
md += `## Stacks\n\n| stack | tools | tokens | % of 200k | % of 1M | heaviest server share | names-only tokens | no "when to use" | exact name collisions | near-dup | cross-publisher |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|\n`;
for (const [, v] of Object.entries(stackResults)) {
  const s = v.stats;
  md += `| ${v.label} | ${s.tools} | ${f(s.tokens)} | ${s.pctOf200k.toFixed(1)}% | ${s.pctOf1M.toFixed(2)}% | ${p1(s.heaviestServer.share)} | ${f(s.namesOnlyTokens)} | ${p1(s.noWhenToUseShare)} | ${s.exactCollisions.length} | ${s.nearCollisions.length} | ${s.crossPublisherCollisions.length} |\n`;
}
for (const [, v] of Object.entries(stackResults)) {
  md += `\n### ${v.label}\n\n${v.why}\n\n| server | tools | tokens |\n|---|---:|---:|\n`;
  for (const m of v.members) md += `| \`${m.id}\` | ${m.tools} | ${f(m.tokens)} |\n`;
  const cols = [...v.stats.exactCollisions, ...v.stats.nearCollisions];
  if (cols.length) {
    md += `\nCollisions:\n\n`;
    for (const c of cols) md += `- ${c.kind} \`${c.name}\`${c.crossPublisher ? " (cross-publisher)" : " (same publisher)"}: ${c.tools.map((t, i) => `\`${t}\` @ ${c.servers[i]}`).join(", ")}\n`;
  }
}
for (const sim of Object.values(sims)) {
  md += `\n## ${DRAWS} random 10-server draws — ${sim.label} (pool ${sim.poolSize}, seed ${sim.seed})\n\n`;
  md += `| | min | p10 | median | p90 | p99 | max |\n|---|---:|---:|---:|---:|---:|---:|\n`;
  for (const [k, d] of [["tokens", sim.tokens], ["tools", sim.tools], ["names-only tokens", sim.namesOnlyTokens]] as const)
    md += `| ${k} | ${f(d.min)} | ${f(d.p10)} | ${f(d.median)} | ${f(d.p90)} | ${f(d.p99)} | ${f(d.max)} |\n`;
  md += `| no "when to use" share | ${p1(sim.noWhenToUseShare.min)} | ${p1(sim.noWhenToUseShare.p10)} | ${p1(sim.noWhenToUseShare.median)} | ${p1(sim.noWhenToUseShare.p90)} | ${p1(sim.noWhenToUseShare.p99)} | ${p1(sim.noWhenToUseShare.max)} |\n`;
  md += `| heaviest server's share of stack tokens | ${p1(sim.heaviestShare.min)} | ${p1(sim.heaviestShare.p10)} | ${p1(sim.heaviestShare.median)} | ${p1(sim.heaviestShare.p90)} | ${p1(sim.heaviestShare.p99)} | ${p1(sim.heaviestShare.max)} |\n`;
  md += `\n- Draws over 10k / 20k / 50k / 100k / 200k / 1M tokens: ${Object.values(sim.over).map(p1).join(" / ")}\n`;
  md += `- Draws with ≥1 exact tool-name collision: ${p1(sim.anyExact)}; with ≥1 exact or near-duplicate: ${p1(sim.anyNear)}\n`;
  md += `- Draws with ≥1 collision across *different publishers*: ${p1(sim.anyCrossPublisher)} (exact: ${p1(sim.anyCrossPublisherExact)})\n`;
  md += `- Colliding names per draw: median ${sim.collidingNamesPerDraw.median}, p90 ${sim.collidingNamesPerDraw.p90}, max ${sim.collidingNamesPerDraw.max}; cross-publisher only: median ${sim.crossPubCollidingNamesPerDraw.median}, p90 ${sim.crossPubCollidingNamesPerDraw.p90}, max ${sim.crossPubCollidingNamesPerDraw.max}\n`;
  md += `- Draws with ≥1 collision between *different software* (different publishers and not identical tool lists): ${p1(sim.anyIndependent)} (exact: ${p1(sim.anyIndependentExact)}); per draw median ${sim.independentPerDraw.median}, p90 ${sim.independentPerDraw.p90}, max ${sim.independentPerDraw.max}\n`;
  md += `- Most frequent different-software colliding names: ${sim.topIndependentNames.map((n) => `\`${n.name}\` (${n.draws})`).join(", ")}\n`;
  md += `- Draws with two servers from the same publisher: ${p1(sim.sameServerPublisherDraws)}\n`;
  md += `- Most frequent cross-publisher colliding names: ${sim.topCrossPublisherNames.map((n) => `\`${n.name}\` (${n.draws})`).join(", ")}\n`;
}
md += `\n## Names shared by the most publishers (normalized, namespace prefix stripped)\n\n| name | publishers | servers |\n|---|---:|---:|\n`;
for (const n of commonNames) md += `| \`${n.name}\` | ${n.publishers} | ${n.servers} |\n`;
md += `\n## Definitions\n\n- **Exact collision**: the same tool name string on ≥2 servers in the stack.\n- **Near-duplicate**: names equal after lowercasing, splitting camelCase, treating any non-alphanumeric as \`_\`, and stripping a server-wide namespace prefix (a first token shared by every tool of that server, e.g. \`callhub_\`). Example: \`search-docs\` ≈ \`search_docs\` ≈ \`acme_search_docs\`.\n- **Cross-publisher**: the colliding servers have different registry namespaces (text before \`/\` in the registry id).\n- **No "when to use"**: the #003 rubric's \`no_when_to_use\` issue (phrase regex; ~10% misses in a 30-tool spot check).\n- **Names-only tokens**: o200k_base count of a JSON array of just the tool names — a lower bound for a client that lists names and loads full definitions on demand.\n`;
writeFileSync(join(outDir, "stacks.md"), md);
console.log(md);
