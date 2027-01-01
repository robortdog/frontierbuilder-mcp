/**
 * Drift report: compare a baseline against a drift re-scan (audit/scripts/rescan.ts). No network.
 *
 *   # metrics-only baseline (2026-12-19 kept analyzeTools() metrics, not raw tools):
 *   npx tsx audit/scripts/drift.ts --base audit/results/2026-12-19/sample-1000/results.json --cur audit/results/2026-12-26/drift-scan
 *   # full baseline (a previous drift-scan with snapshots.jsonl):
 *   npx tsx audit/scripts/drift.ts --base audit/results/2026-12-26/drift-scan --cur audit/results/2027-01-02/drift-scan
 *
 * Writes <cur>/../drift.json and drift-summary.md (or --out <dir>).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { gunzipSync } from "node:zlib";
import { countTokens as o200k } from "gpt-tokenizer/encoding/o200k_base";
import type { McpTool, TokenCounter } from "../src/checks.ts";
import { diffAgainstMetrics, diffTools, scanInstructions, type MetricsDiff, type ToolDiff } from "../src/drift.ts";
import { normalizeUrl } from "../src/registry.ts";
import type { ServerRecord } from "../src/report.ts";
import { readJsonl } from "../src/pool.ts";

const countTokens: TokenCounter = (s) => { try { return o200k(s, { disallowedSpecial: new Set() } as never); } catch { return Math.ceil(s.length / 4); } };
const opts = { countTokens, tokenizerName: "o200k_base (gpt-tokenizer)" };
const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };

interface Snap { url: string; ts: string; serverInfo?: { name?: string; version?: string }; protocolVersion?: string; tools: McpTool[] }
interface Side { date: string; records: Map<string, ServerRecord>; snaps?: Map<string, Snap> }

async function loadSide(p: string): Promise<Side> {
  if (statSync(p).isDirectory()) {
    const meta = JSON.parse(await readFile(join(p, "meta.json"), "utf8"));
    const recs = await readJsonl<ServerRecord>(join(p, "records.jsonl"));
    const plain = join(p, "snapshots.jsonl");
    const snaps = existsSync(plain) ? await readJsonl<Snap>(plain)
      : gunzipSync(await readFile(plain + ".gz")).toString("utf8").split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l) as Snap);
    return { date: meta.date, records: new Map(recs.map((r) => [normalizeUrl(r.url), r])), snaps: new Map(snaps.map((s) => [normalizeUrl(s.url), s])) };
  }
  const j = JSON.parse(await readFile(p, "utf8")) as { meta: { date: string }; servers: ServerRecord[] };
  return { date: j.meta.date, records: new Map(j.servers.filter((s) => !s.isReference).map((r) => [normalizeUrl(r.url), r])) };
}

type Entry = {
  url: string; name: string; registryId: string; status: string; reason?: string; httpStatus?: number;
  serverVersion?: [string | undefined, string | undefined];
  metrics?: MetricsDiff; full?: Omit<ToolDiff, "suspicious" | "instructionLike"> & { suspiciousNew: ToolDiff["suspicious"]["new"]; suspiciousCurrent: number; instructionNew: ToolDiff["instructionLike"]["new"]; instructionCurrent: number };
  changed: boolean; breaking: number;
};

async function main() {
  const baseP = arg("base"), curP = arg("cur");
  if (!baseP || !curP) throw new Error("usage: --base <results.json|drift-scan dir> --cur <drift-scan dir> [--out dir]");
  const base = await loadSide(baseP), cur = await loadSide(curP);
  const outDir = arg("out") ?? dirname(curP.replace(/[\\/]+$/, ""));
  const mode = base.snaps ? "full" : "metrics-only";
  const targets = [...base.records.entries()].filter(([, r]) => r.status === "ok");
  const entries: Entry[] = [];
  for (const [k, br] of targets) {
    const cr = cur.records.get(k);
    const e: Entry = { url: br.url, name: br.name, registryId: br.registryId, status: cr?.status ?? "not_rescanned", reason: cr?.reason, httpStatus: cr?.httpStatus, changed: false, breaking: 0 };
    const snap = cur.snaps?.get(k);
    if (cr?.status === "ok" && snap) {
      e.serverVersion = [br.serverInfo?.version, cr.serverInfo?.version];
      const bsnap = base.snaps?.get(k);
      if (bsnap) {
        const d = diffTools(bsnap.tools, snap.tools);
        const { suspicious, instructionLike, ...rest } = d;
        e.full = { ...rest, suspiciousNew: suspicious.new, suspiciousCurrent: suspicious.current.length, instructionNew: instructionLike.new, instructionCurrent: instructionLike.current.length };
        e.changed = d.changes.length > 0;
        e.breaking = d.changes.filter((c) => c.breaking).length;
      } else if (br.metrics) {
        const d = diffAgainstMetrics(br.metrics, snap.tools, opts, cr.metrics);
        e.metrics = d;
        e.changed = d.changedAnything;
        e.breaking = d.removed.length; // the only breaking change visible without baseline schemas
      }
    }
    entries.push(e);
  }

  const ok = entries.filter((e) => e.status === "ok");
  const cnt = (f: (e: Entry) => boolean) => entries.filter(f).length;
  const statusCounts: Record<string, number> = {};
  for (const e of entries) statusCounts[e.status] = (statusCounts[e.status] ?? 0) + 1;
  // HTTP 429 answers (the site told us to slow down): counted on their own so they are not read as server faults.
  const rateLimited = cnt((e) => e.status !== "ok" && e.httpStatus === 429);
  const M = (e: Entry) => e.metrics!;
  const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
  const newWrite = ok.flatMap((e) => (e.metrics?.newWriteTools ?? e.full?.newWriteTools ?? []).map((w) => ({ url: e.url, name: e.name, ...w })));

  let totals: Record<string, unknown>;
  if (mode === "metrics-only") {
    const mo = ok.filter((e) => e.metrics);
    const sameSet = mo.filter((e) => !M(e).added.length && !M(e).removed.length);
    totals = {
      baselineAnswered: targets.length,
      status: statusCounts,
      rateLimited,
      stillAnswer: ok.length,
      stoppedAnswering: targets.length - ok.length,
      changedAnything: cnt((e) => e.changed),
      unchangedLikely: mo.filter((e) => M(e).likelyUnchanged).length,
      toolsAdded: { servers: mo.filter((e) => M(e).added.length).length, tools: sum(mo.map((e) => M(e).added.length)) },
      toolsRemoved: { servers: mo.filter((e) => M(e).removed.length).length, tools: sum(mo.map((e) => M(e).removed.length)) },
      payloadTextChanged: mo.filter((e) => M(e).payloadChars[0] !== M(e).payloadChars[1]).length,
      payloadTextChangedSameToolSet: sameSet.filter((e) => M(e).payloadChars[0] !== M(e).payloadChars[1]).length,
      annotationCoverageChangedSameToolSet: sameSet.filter((e) => M(e).annotationCoverage.changed).length,
      toolsWithFriendlinessChange: { servers: mo.filter((e) => M(e).toolsWithFriendlinessChange.length).length, tools: sum(mo.map((e) => M(e).toolsWithFriendlinessChange.length)) },
      tokens: { before: sum(mo.map((e) => M(e).tokens[0])), after: sum(mo.map((e) => M(e).tokens[1])) },
      toolCount: { before: sum(mo.map((e) => M(e).toolCount[0])), after: sum(mo.map((e) => M(e).toolCount[1])) },
      breakingVisible: { serversWithRemovedTools: mo.filter((e) => M(e).removed.length).length, removedTools: sum(mo.map((e) => M(e).removed.length)) },
      newWriteTools: { servers: new Set(newWrite.map((w) => w.url)).size, tools: newWrite.length, destructive: newWrite.filter((w) => w.destructive).length, onNewTools: newWrite.filter((w) => (w as { isNewTool?: boolean }).isNewTool).length,
        byNameOrDescriptionVerb: newWrite.filter((w) => w.by.some((b) => b.startsWith("heuristic:"))).length,
        destructiveByNameVerb: newWrite.filter((w) => w.by.some((b) => /^heuristic:name:(delete|remove|drop|destroy|purge|wipe|erase|truncate|cancel|revoke|terminate|kill|reset|clear|unlink|uninstall|deactivate|disable|archive|transfer|pay|buy|send)/.test(b))).length,
        largestServerShare: (() => { const c: Record<string, number> = {}; for (const w of newWrite) c[w.url] = (c[w.url] ?? 0) + 1; const top = Object.entries(c).sort((a, b) => b[1] - a[1])[0]; return top ? { url: top[0], tools: top[1] } : null; })() },
      suspiciousNow: { servers: mo.filter((e) => M(e).suspicious.current.length).length, hits: sum(mo.map((e) => M(e).suspicious.current.length)) },
      suspiciousNew: { servers: mo.filter((e) => M(e).suspicious.new.length).length, hits: sum(mo.map((e) => M(e).suspicious.new.length)) },
      suspiciousGone: { servers: mo.filter((e) => M(e).suspicious.gone).length },
      instructionLikeNow: { servers: mo.filter((e) => M(e).instructionLike.length).length, hits: sum(mo.map((e) => M(e).instructionLike.length)) },
      serverVersionChanged: mo.filter((e) => e.serverVersion && e.serverVersion[0] !== e.serverVersion[1]).length,
      serverVersionChangedButPayloadSame: mo.filter((e) => e.serverVersion && e.serverVersion[0] !== e.serverVersion[1] && M(e).likelyUnchanged).length,
      payloadChangedButServerVersionSame: mo.filter((e) => e.serverVersion && e.serverVersion[0] === e.serverVersion[1] && e.changed).length,
    };
  } else {
    const fo = ok.filter((e) => e.full);
    const kinds: Record<string, number> = {};
    for (const e of fo) for (const c of e.full!.changes) kinds[c.kind] = (kinds[c.kind] ?? 0) + 1;
    totals = {
      baselineAnswered: targets.length, status: statusCounts, rateLimited, stillAnswer: ok.length, stoppedAnswering: targets.length - ok.length,
      changedAnything: cnt((e) => e.changed),
      breaking: { servers: fo.filter((e) => e.breaking).length, changes: sum(fo.map((e) => e.breaking)) },
      changeKinds: kinds,
      newWriteTools: { servers: new Set(newWrite.map((w) => w.url)).size, tools: newWrite.length, destructive: newWrite.filter((w) => w.destructive).length },
      suspiciousNew: { servers: fo.filter((e) => e.full!.suspiciousNew.length).length, hits: sum(fo.map((e) => e.full!.suspiciousNew.length)) },
      suspiciousNow: { servers: fo.filter((e) => e.full!.suspiciousCurrent).length },
      instructionLikeNew: { servers: fo.filter((e) => e.full!.instructionNew.length).length },
      instructionLikeNow: { servers: fo.filter((e) => e.full!.instructionCurrent).length },
    };
  }

  const comparability = mode === "metrics-only" ? {
    compared: [
      "status (does it still answer initialize + tools/list)",
      "tool names: added / removed",
      "tool count",
      "exact payload size (chars of JSON [{name, description, inputSchema}]): any change means some name, description or input-schema text changed; it cannot say which",
      "o200k token count of that payload",
      "annotation coverage % (readOnlyHint / destructiveHint / openWorldHint / any)",
      "per-tool LLM-friendliness score and issue set (moves when a description or schema is edited)",
      "write-looking tool names (name/description verb heuristic); annotations for added tools come from today's full data",
      "suspicious-pattern hits (checks.ts rules, medium/high) by tool + rule + location",
      "serverInfo.version and protocolVersion",
    ],
    notCompared: [
      "description text edits (baseline did not keep descriptions): only detectable as a payload-size or friendliness change",
      "parameter-level changes (added/removed/type/required/enum): baseline did not keep inputSchema",
      "per-tool annotation values on existing tools (baseline kept only coverage %), so 'readOnlyHint flipped to false' is not visible",
      "instruction-like text rules added for drift (always call this tool, call this first, ...): reported for today only, cannot say whether new",
      "outputSchema and title changes",
    ],
    note: "Full raw snapshots were saved today (drift-scan/snapshots.jsonl.gz), so the next run can use --base <today's drift-scan> for a complete diff.",
  } : { compared: ["full tool lists on both sides"], notCompared: [] };

  const out = { meta: { mode, baseline: baseP, baselineDate: base.date, current: curP, currentDate: cur.date, generated: new Date().toISOString() }, comparability, totals, servers: entries };
  await mkdir(outDir, { recursive: true });
  await writeFile(join(outDir, "drift.json"), JSON.stringify(out, null, 1));
  let md = summary(out, newWrite);
  // --noise <drift.json of a same-day full-vs-full repeat>: how much changes between two back-to-back scans.
  const noiseP = arg("noise");
  if (noiseP) {
    const nz = JSON.parse(await readFile(noiseP, "utf8"));
    const changed = (nz.servers as Entry[]).filter((e) => e.changed);
    md += ["", "## Noise check (same-day repeat)", "",
      `A second full pass (${nz.meta.currentDate}, minutes after the first) compared snapshot-to-snapshot: ${changed.length} of ${nz.totals.stillAnswer} servers differed between two back-to-back tools/list calls` +
      (changed.length ? ` (${changed.map((e) => `${e.url}: ${[...new Set(e.full!.changes.map((c) => c.kind))].join(", ")}`).join("; ")}).` : "."),
      "Week-over-week changes on other servers are therefore not per-request randomness, though slow-moving generated text (dates, counts) can still show up as edits.", ""].join("\n");
  }
  await writeFile(join(outDir, "drift-summary.md"), md);
  process.stderr.write(`wrote ${join(outDir, "drift.json")} and drift-summary.md\n${JSON.stringify(totals, null, 1)}\n`);
}

const esc = (s: unknown) => String(s ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 160);

function summary(o: { meta: Record<string, unknown>; comparability: { compared: string[]; notCompared: string[]; note?: string }; totals: Record<string, any>; servers: Entry[] }, newWrite: { url: string; name: string; tool: string; destructive: boolean; by: string[] }[]): string {
  const t = o.totals, m = o.meta;
  const L: string[] = [];
  L.push(`# MCP schema drift — ${m.baselineDate} → ${m.currentDate}`, "");
  L.push(`Mode: **${m.mode}**. Re-scan was read-only (initialize + tools/list only, 10 s timeout, concurrency 5, one probe per host at a time). Every item below is a signal, not an accusation.`, "");
  L.push("## Headline numbers", "", "| | count |", "|---|---:|");
  L.push(`| Servers that answered tools/list on ${m.baselineDate} | ${t.baselineAnswered} |`);
  L.push(`| Still answer on ${m.currentDate} | ${t.stillAnswer} |`);
  for (const [k, v] of Object.entries(t.status as Record<string, number>)) if (k !== "ok") L.push(`| … now \`${k}\` | ${v} |`);
  L.push(`| … of these, HTTP 429 (rate limited) | ${t.rateLimited ?? 0} |`);
  L.push(`| Changed anything visible | ${t.changedAnything} |`);
  if (m.mode === "metrics-only") {
    L.push(`| Tools added | ${t.toolsAdded.tools} on ${t.toolsAdded.servers} servers |`);
    L.push(`| Tools removed (breaking for agents calling them) | ${t.toolsRemoved.tools} on ${t.toolsRemoved.servers} servers |`);
    L.push(`| Tool text/schema edited, same tool set (payload size moved) | ${t.payloadTextChangedSameToolSet} servers |`);
    L.push(`| Annotation coverage changed, same tool set | ${t.annotationCoverageChangedSameToolSet} servers |`);
    L.push(`| New write/delete-type tools | ${t.newWriteTools.tools} on ${t.newWriteTools.servers} servers (${t.newWriteTools.destructive} destructive-looking) |`);
    L.push(`| Servers with medium/high suspicious hits now | ${t.suspiciousNow.servers} (${t.suspiciousNew.servers} with hits not seen on ${m.baselineDate}; ${t.suspiciousGone.servers} lost one) |`);
    L.push(`| Servers with instruction-like text now (new drift rules, no baseline) | ${t.instructionLikeNow.servers} |`);
    L.push(`| serverInfo.version changed | ${t.serverVersionChanged} (${t.serverVersionChangedButPayloadSame} with tools unchanged) |`);
    L.push(`| Tools changed but serverInfo.version did not | ${t.payloadChangedButServerVersionSame} |`);
    L.push(`| Total tools / tokens | ${t.toolCount.before} → ${t.toolCount.after} / ${t.tokens.before} → ${t.tokens.after} |`);
  } else {
    L.push(`| Breaking changes | ${t.breaking.changes} on ${t.breaking.servers} servers |`);
    L.push(`| New write/delete-type tools | ${t.newWriteTools.tools} on ${t.newWriteTools.servers} servers |`);
    L.push(`| New suspicious hits | ${t.suspiciousNew.hits} on ${t.suspiciousNew.servers} servers |`);
    L.push(`| New instruction-like text | ${t.instructionLikeNew.servers} servers |`);
    L.push("", "Change kinds: " + Object.entries(t.changeKinds).map(([k, v]) => `${k} ${v}`).join(", "));
  }
  L.push("", "## What could and could not be compared", "", "Compared:", ...o.comparability.compared.map((x) => `- ${x}`));
  if (o.comparability.notCompared.length) L.push("", "Not comparable:", ...o.comparability.notCompared.map((x) => `- ${x}`));
  if (o.comparability.note) L.push("", o.comparability.note);

  const ok = o.servers.filter((e) => e.status === "ok" && e.metrics);
  if (m.mode === "metrics-only") {
    const top = ok.filter((e) => e.metrics!.removed.length || e.metrics!.added.length)
      .sort((a, b) => b.metrics!.removed.length + b.metrics!.added.length - (a.metrics!.removed.length + a.metrics!.added.length)).slice(0, 15);
    L.push("", "## Largest tool-set changes", "", "| server | URL | tools | added | removed |", "|---|---|---:|---|---|");
    for (const e of top) {
      const d = e.metrics!;
      const ls = (xs: string[]) => esc(xs.slice(0, 6).join(", ") + (xs.length > 6 ? ` … +${xs.length - 6}` : ""));
      L.push(`| ${esc(e.name)} | ${e.url} | ${d.toolCount[0]} → ${d.toolCount[1]} | ${ls(d.added)} | ${ls(d.removed)} |`);
    }
    L.push("", "## New write/delete-type tools, by server", "", "Signal sources: `annotation:` = the server's own destructiveHint/readOnlyHint; `heuristic:` = leading verb of the name or description (checks.ts).", "", "| server | URL | new write tools | destructive-looking | examples |", "|---|---|---:|---:|---|");
    const byServer = new Map<string, typeof newWrite>();
    for (const w of newWrite) (byServer.get(w.url) ?? byServer.set(w.url, []).get(w.url)!).push(w);
    for (const ws of [...byServer.values()].sort((a, b) => b.length - a.length)) {
      const ex = ws.sort((a, b) => Number(b.destructive) - Number(a.destructive)).slice(0, 5).map((w) => `\`${esc(w.tool)}\` (${esc(w.by.join(", "))})`).join("; ");
      L.push(`| ${esc(ws[0].name)} | ${ws[0].url} | ${ws.length} | ${ws.filter((w) => w.destructive).length} | ${ex} |`);
    }
    const sus = ok.flatMap((e) => e.metrics!.suspicious.new.map((h) => ({ e, h })));
    L.push("", `## Suspicious hits not seen on ${m.baselineDate}`, "", "| server | URL | tool | rule | where | excerpt |", "|---|---|---|---|---|---|");
    for (const { e, h } of sus.slice(0, 20)) L.push(`| ${esc(e.name)} | ${e.url} | \`${esc(h.tool)}\` | ${h.rule} (${h.severity}) | ${esc(h.where)} | ${esc(h.excerpt)} |`);
    if (!sus.length) L.push("| (none) | | | | | |");
    const ins = ok.flatMap((e) => e.metrics!.instructionLike.map((h) => ({ e, h })));
    L.push("", "## Instruction-like text today (top 20)", "", "| server | URL | tool | rule | where | excerpt |", "|---|---|---|---|---|---|");
    for (const { e, h } of ins.slice(0, 20)) L.push(`| ${esc(e.name)} | ${e.url} | \`${esc(h.tool)}\` | ${h.rule} | ${esc(h.where)} | ${esc(h.excerpt)} |`);
  } else {
    const fo = o.servers.filter((e) => e.status === "ok" && e.full);
    const changed = fo.filter((e) => e.changed).sort((a, b) => b.breaking - a.breaking || b.full!.changes.length - a.full!.changes.length);
    L.push("", "## Changed servers", "", "| server | URL | breaking | changes | kinds |", "|---|---|---:|---:|---|");
    for (const e of changed.slice(0, 30)) {
      const k: Record<string, number> = {};
      for (const c of e.full!.changes) k[c.kind] = (k[c.kind] ?? 0) + 1;
      L.push(`| ${esc(e.name)} | ${e.url} | ${e.breaking} | ${e.full!.changes.length} | ${esc(Object.entries(k).map(([a, b]) => `${a} ${b}`).join(", "))} |`);
    }
    if (!changed.length) L.push("| (none) | | | | |");
    const br = fo.flatMap((e) => e.full!.changes.filter((c) => c.breaking).map((c) => ({ e, c })));
    L.push("", "## Breaking changes (top 30)", "", "| server | URL | kind | tool | param |", "|---|---|---|---|---|");
    for (const { e, c } of br.slice(0, 30)) L.push(`| ${esc(e.name)} | ${e.url} | ${c.kind} | \`${esc(c.tool)}\` | ${esc(c.param)} |`);
    if (!br.length) L.push("| (none) | | | | |");
    L.push("", "## New write/delete-type tools (top 30)", "", "| server | URL | tool | destructive | why |", "|---|---|---|---|---|");
    for (const w of newWrite.slice(0, 30)) L.push(`| ${esc(w.name)} | ${w.url} | \`${esc(w.tool)}\` | ${w.destructive ? "yes" : ""} | ${esc(w.by.join(", "))} |`);
    if (!newWrite.length) L.push("| (none) | | | | |");
    const sus = fo.flatMap((e) => e.full!.suspiciousNew.map((h) => ({ e, h })));
    const ins = fo.flatMap((e) => e.full!.instructionNew.map((h) => ({ e, h, sev: "instruction-like" })));
    L.push("", "## New suspicious or instruction-like text", "", "| server | URL | tool | rule | where | excerpt |", "|---|---|---|---|---|---|");
    for (const { e, h } of sus.slice(0, 20)) L.push(`| ${esc(e.name)} | ${e.url} | \`${esc(h.tool)}\` | ${h.rule} (${h.severity}) | ${esc(h.where)} | ${esc(h.excerpt)} |`);
    for (const { e, h } of ins.slice(0, 20)) L.push(`| ${esc(e.name)} | ${e.url} | \`${esc(h.tool)}\` | ${h.rule} (instruction-like) | ${esc(h.where)} | ${esc(h.excerpt)} |`);
    if (!sus.length && !ins.length) L.push("| (none) | | | | | |");
  }
  const gone = o.servers.filter((e) => e.status !== "ok");
  L.push("", "## Not answering now", "", "| server | URL | status | reason |", "|---|---|---|---|");
  for (const e of gone) L.push(`| ${esc(e.name)} | ${e.url} | ${e.status} | ${esc(e.reason)} |`);
  if (!gone.length) L.push("| (none) | | | |");
  L.push("");
  return L.join("\n");
}

main().catch((e) => { console.error(e); process.exit(1); });
