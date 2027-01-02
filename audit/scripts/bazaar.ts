/**
 * Daily Coinbase x402 Bazaar payment facts (.github/workflows/bazaar.yml; audit/src/bazaar.ts has the rules).
 *
 *   npx tsx audit/scripts/bazaar.ts --data <drift-data checkout> [--date YYYY-MM-DD] [--budget-min 80]
 *     [--max-per-host 100] [--concurrency 16] [--gap-ms 300] [--limit N] [--no-report] [--onchain-min 20] [--no-onchain]
 *   npx tsx audit/scripts/bazaar.ts --report-only --data <dir>   (re)apply the drift-report section + meta.json from latest/bazaar.json
 *
 * Reads drift-data bazaar/state.json.gz (if any), reads the catalog, checks today's planned resources within the time
 * budget (resumable: whatever is not checked today comes first tomorrow), writes bazaar/state.json.gz,
 * latest/bazaar.json, latest/bazaar/part-NNN.json, the "Coinbase x402 Bazaar payment facts" section of
 * latest/drift-summary.md and meta.json `bazaar`. Also checks the URLs the MCP Registry scan saw answer 402
 * (expand/state.json.gz) and reads on-chain payTo facts (audit/src/onchain.ts; bazaar/onchain.json.gz) within
 * --onchain-min minutes. Nothing is paid or signed; no keys are held.
 */
import { existsSync, readFileSync } from "node:fs";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { hostPool } from "../src/pool.ts";
import { withSection } from "../src/payments.ts";
import { applyProbe, BAZAAR_SECTION, basePayTos, bazaarMarkdown, mergeCatalog, mergeScan402, planProbes, probeResource, publish, readCatalog, type BazaarState } from "../src/bazaar.ts";
import { publicRpc, runOnchain, type OnchainState } from "../src/onchain.ts";
import type { ExpandState } from "../src/expand.ts";
import type { BazaarManifest } from "../../src/bazaar.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const num = (n: string, d: number) => (arg(n) !== undefined ? Number(arg(n)) : d);
const log = (s: string) => process.stderr.write(`[bazaar] ${s}\n`);

async function main() {
  const data = arg("data");
  if (!data) throw new Error("--data is required");
  const date = arg("date") ?? new Date().toISOString().slice(0, 10);
  const budgetMs = num("budget-min", 80) * 60_000, maxPerHost = num("max-per-host", 100), conc = num("concurrency", 16), gap = num("gap-ms", 300), limit = num("limit", 0);
  const t0 = Date.now();
  const statePath = join(data, "bazaar", "state.json.gz");
  const prev: BazaarState | null = existsSync(statePath) ? JSON.parse(gunzipSync(readFileSync(statePath)).toString("utf8")) : null;

  const cat = await readCatalog({ log });
  log(`catalog: ${cat.items.length} items in ${cat.pages} pages (reported total ${cat.reportedTotal}, complete ${cat.complete}${cat.error ? `, ${cat.error}` : ""})`);
  if (!cat.items.length && !prev) throw new Error("catalog read returned nothing and there is no previous state");
  let state = mergeCatalog(prev, cat.items.length ? cat : { ...cat, complete: false }, date);
  const scanPath = join(data, "expand", "state.json.gz");
  const scan: ExpandState | null = existsSync(scanPath) ? JSON.parse(gunzipSync(readFileSync(scanPath)).toString("utf8")) : null;
  const before = Object.keys(state.resources).length;
  state = mergeScan402(state, scan);
  log(`MCP scan 402 URLs: ${scan ? "read" : "no expand state"}; ${Object.keys(state.resources).length - before} new resources`);

  let plan = planProbes(state, maxPerHost);
  if (limit > 0) plan = plan.slice(0, limit);
  log(`plan: ${plan.length} resources (max ${maxPerHost} per host), budget ${budgetMs / 60_000} min, concurrency ${conc}`);
  const held = new Set<string>();
  let done = 0, skippedBudget = 0, skippedHeld = 0;
  await hostPool(plan, conc, async (r) => {
    if (Date.now() - t0 > budgetMs) { skippedBudget++; return; }
    if (held.has(r.host)) { skippedHeld++; return; }
    const o = await probeResource(r, date);
    state.resources[r.url] = applyProbe(state.resources[r.url], o);
    if (o.rateLimited) held.add(r.host);
    if (++done % 1000 === 0) log(`checked ${done}/${plan.length} (${Math.round((Date.now() - t0) / 1000)} s)`);
    await new Promise((s) => setTimeout(s, gap));
  });
  log(`checked ${done}; not checked today: ${skippedBudget} (time budget), ${skippedHeld} (host answered 429/503); ${held.size} hosts held`);

  await mkdir(join(data, "bazaar"), { recursive: true });
  await writeFile(statePath, gzipSync(JSON.stringify(state), { level: 9 }));

  const chainPath = join(data, "bazaar", "onchain.json.gz");
  let chain: OnchainState | null = existsSync(chainPath) ? JSON.parse(gunzipSync(readFileSync(chainPath)).toString("utf8")) : null;
  if (!process.argv.includes("--no-onchain")) {
    const t1 = Date.now();
    const addrs = basePayTos(state);
    const { state: next, run } = await runOnchain(chain, addrs, date, { rpc: publicRpc(), budgetMs: num("onchain-min", 20) * 60_000, log });
    chain = next;
    await writeFile(chainPath, gzipSync(JSON.stringify(chain), { level: 9 }));
    log(`on-chain step: ${addrs.length} Base payTo addresses, ${Math.round((Date.now() - t1) / 1000)} s, ${JSON.stringify(run)}`);
  }
  const { manifest, parts } = publish(state, undefined, undefined, chain);
  const latest = join(data, "latest");
  await mkdir(join(latest, "bazaar"), { recursive: true });
  for (const p of parts) await writeFile(join(latest, "bazaar", `part-${String(p.part).padStart(3, "0")}.json.gz`), gzipSync(JSON.stringify(p), { level: 9 }));
  await writeFile(join(latest, "bazaar.json"), JSON.stringify(manifest, null, 1));
  if (!process.argv.includes("--no-report")) await report(data, manifest);
  const md = bazaarMarkdown(manifest);
  if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `\n${md}\n\nRuntime: ${Math.round((Date.now() - t0) / 1000)} s; checked ${done}, deferred ${skippedBudget + skippedHeld}.\n`);
  log(`done in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify({ tracked: manifest.tracked, probedToday: manifest.probedToday, byStatus: manifest.byStatusToday, parsed: manifest.parsedToday, changes: manifest.changesToday.length, sharedPayTo: manifest.sharedPayToCount, union: manifest.union, onchain: manifest.onchain })}`);
}

/** The drift report section and meta.json `bazaar` from a manifest (run again after a rebase: it only replaces its own section). */
async function report(data: string, manifest: BazaarManifest) {
  const latest = join(data, "latest");
  const md = bazaarMarkdown(manifest);
  const sum = join(latest, "drift-summary.md");
  if (existsSync(sum)) await writeFile(sum, withSection(await readFile(sum, "utf8"), BAZAAR_SECTION, md));
  const metaPath = join(latest, "meta.json");
  if (existsSync(metaPath)) {
    const m = JSON.parse(await readFile(metaPath, "utf8"));
    if (m.run && existsSync(join(data, "reports", m.run, "drift-summary.md"))) {
      const rp = join(data, "reports", m.run, "drift-summary.md");
      await writeFile(rp, withSection(await readFile(rp, "utf8"), BAZAAR_SECTION, md));
    }
    m.bazaar = { latestRun: manifest.latestRun, catalog: manifest.catalog, probedToday: manifest.probedToday, byStatusToday: manifest.byStatusToday, parsedToday: manifest.parsedToday, changesToday: manifest.changesToday.length, sharedPayToCount: manifest.sharedPayToCount, union: manifest.union, onchain: manifest.onchain, url: "https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/latest/bazaar.json" };
    await writeFile(metaPath, JSON.stringify(m, null, 1));
  }
}

if (process.argv.includes("--report-only")) {
  const data = arg("data");
  if (!data) throw new Error("--data is required");
  report(data, JSON.parse(readFileSync(join(data, "latest", "bazaar.json"), "utf8"))).catch((e) => { console.error(e); process.exit(1); });
} else {
  main().catch((e) => { console.error(e); process.exit(1); });
}
