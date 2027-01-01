/**
 * npm / PyPI package profiles for official MCP Registry servers that ship packages.
 * Used by .github/workflows/packages.yml; runs locally too.
 *
 *   refresh --data D [--registry <cached registry listing.json>] [--date YYYY-MM-DD] [--budget-min 50]
 *           [--npm-concurrency 6] [--pypi-concurrency 3] [--npm-gap-ms 60] [--pypi-gap-ms 150] [--max N]
 *
 * Reads the official MCP Registry (version=latest), collects every npm / PyPI package of the latest, not deleted
 * entries (deduplicated by package), then reads each package once from the public npm registry
 * (registry.npmjs.org/<name>) or the PyPI JSON API (pypi.org/pypi/<name>/json):
 *   - conditional GETs (If-None-Match / If-Modified-Since from the last read), so an unchanged package is a 304;
 *   - least recently checked first (never checked first of all) and a time budget, so a run that stops early
 *     resumes with the rest the next day;
 *   - per-registry concurrency and a minimum gap between requests; HTTP 429 / 503 pause that registry for
 *     Retry-After (max 120 s), and after 20 such answers the registry is left for the next run.
 * GET only, no credentials, User-Agent names the project.
 *
 * Writes (drift-data branch):
 *   packages/state.json.gz           per package: ETag / Last-Modified, last parsed facts, owner / publisher changes
 *   packages/runs/<date>.json        run totals (requests, 200 / 304 / 404 / errors / 429, seconds)
 *   latest/packages.json             manifest (counts, sources, layout), read by check_mcp_server and the site
 *   latest/packages/part-NNN.json    registryId -> package profiles (by registryIdPart)
 *   latest/packages/names-NN.json    package name -> registry IDs (by nameKeyPart)
 *   latest/export/packages.json      all profiles in one file (bulk download)
 */
import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";
import { fetchRegistry, type RegistryEntry } from "../src/registry.ts";
import { USER_AGENT } from "../src/probe.ts";
import {
  applyResult,
  buildPackageFiles,
  emptyState,
  fetchPackage,
  packageRefs,
  refreshOrder,
  syncState,
  type FetchResult,
  type PackageState,
  type PackagesState,
} from "../src/packages.ts";
import { packagePartPath, PACKAGE_SOURCES, type PackageRegistry } from "../../src/packages.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const need = (n: string) => { const v = arg(n); if (!v) throw new Error(`--${n} is required`); return v; };
const num = (n: string, d: number) => { const v = arg(n); return v ? Number(v) : d; };
const log = (s: string) => process.stderr.write(`[packages] ${s}\n`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function ghSummary(md: string) {
  const f = process.env.GITHUB_STEP_SUMMARY;
  if (f) await writeFile(f, md + "\n", { flag: "a" });
}

/** Per-registry gate: at most `n` in flight, at least `gapMs` between request starts, a shared pause on 429. */
class Gate {
  private last = 0;
  pausedUntil = 0;
  rateLimited = 0;
  stopped = false;
  constructor(readonly n: number, readonly gapMs: number, readonly maxRateLimited = 20) {}
  async turn() {
    for (;;) {
      const now = Date.now();
      const wait = Math.max(this.pausedUntil - now, this.last + this.gapMs - now);
      if (wait <= 0) { this.last = now; return; }
      await sleep(wait);
    }
  }
  limited(retryAfterS: number) {
    this.rateLimited++;
    this.pausedUntil = Math.max(this.pausedUntil, Date.now() + retryAfterS * 1000);
    if (this.rateLimited >= this.maxRateLimited) this.stopped = true;
  }
}

async function refresh() {
  const t0 = Date.now();
  const data = need("data");
  const today = arg("date") ?? new Date().toISOString().slice(0, 10);
  const deadline = t0 + num("budget-min", 50) * 60_000;
  const max = num("max", Infinity);

  const cached = arg("registry");
  const entries: RegistryEntry[] = cached ? JSON.parse(await readFile(cached, "utf8")) : await fetchRegistry(log);
  const { servers, refs } = packageRefs(entries);
  log(`registry: ${entries.length} entries, ${servers} latest servers with npm / PyPI packages, ${refs.length} distinct packages`);

  const statePath = join(data, "packages", "state.json.gz");
  const loaded: PackagesState = existsSync(statePath) ? JSON.parse(gunzipSync(await readFile(statePath)).toString("utf8")) : emptyState();
  const state = syncState(loaded, refs, today);

  const gates: Record<PackageRegistry, Gate> = {
    npm: new Gate(num("npm-concurrency", 6), num("npm-gap-ms", 60)),
    pypi: new Gate(num("pypi-concurrency", 3), num("pypi-gap-ms", 150)),
  };
  const totals: Record<string, number> = { requests: 0, ok: 0, not_modified: 0, not_found: 0, error: 0, rate_limited: 0, skipped: 0 };
  const order = refreshOrder(state);
  const queues: Record<PackageRegistry, PackageState[]> = { npm: order.filter((s) => s.type === "npm"), pypi: order.filter((s) => s.type === "pypi") };
  let processed = 0;

  const one = async (st: PackageState) => {
    const gate = gates[st.type];
    let r: FetchResult | undefined;
    for (let attempt = 0; attempt < 2 && !gate.stopped; attempt++) {
      await gate.turn();
      totals.requests++;
      r = await fetchPackage(st, st, today, { userAgent: USER_AGENT });
      if (r.kind !== "rate_limited") break;
      gate.limited(r.retryAfterS);
    }
    if (!r) { totals.skipped++; return; }
    totals[r.kind]++;
    state.packages[st.key] = applyResult(state.packages[st.key], r, today);
  };

  await Promise.all((Object.keys(queues) as PackageRegistry[]).flatMap((type) => {
    const q = queues[type];
    const gate = gates[type];
    return Array.from({ length: gate.n }, async () => {
      for (;;) {
        if (Date.now() > deadline || gate.stopped || processed >= max) return;
        const st = q.shift();
        if (!st) return;
        processed++;
        await one(st);
        if (processed % 1000 === 0) log(`${processed} read (${JSON.stringify(totals)}), ${Math.round((Date.now() - t0) / 1000)} s`);
      }
    });
  }));
  const left = queues.npm.length + queues.pypi.length;

  state.run = today;
  await mkdir(join(data, "packages", "runs"), { recursive: true });
  await writeFile(statePath, gzipSync(JSON.stringify(state)));

  const files = buildPackageFiles(refs, state, today, servers);
  const latest = join(data, "latest");
  await rm(join(latest, "packages"), { recursive: true, force: true });
  await mkdir(join(latest, "packages"), { recursive: true });
  await mkdir(join(latest, "export"), { recursive: true });
  for (const p of files.parts) await writeFile(join(latest, packagePartPath(files.manifest.parts.path, p.part)), JSON.stringify(p));
  for (const n of files.names) await writeFile(join(latest, packagePartPath(files.manifest.names.path, n.part, 2)), JSON.stringify(n));
  await writeFile(join(latest, "export", "packages.json"), JSON.stringify({
    generated: files.manifest.generated, latestRun: today, sources: PACKAGE_SOURCES, license: "CC BY 4.0", packages: files.all,
  }));
  // Manifest last: a reader that sees it finds every file it points to.
  await writeFile(join(latest, "packages.json"), JSON.stringify(files.manifest, null, 1));

  const info = {
    run: today, registryEntries: entries.length, registryServers: servers, packages: refs.length,
    npm: files.manifest.counts.npm, pypi: files.manifest.counts.pypi, ...totals, leftForNextRun: left,
    npmStopped: gates.npm.stopped, pypiStopped: gates.pypi.stopped, counts: files.manifest.counts,
    seconds: Math.round((Date.now() - t0) / 1000),
  };
  await writeFile(join(data, "packages", "runs", `${today}.json`), JSON.stringify(info, null, 1));
  await ghSummary(`### npm / PyPI package profiles ${today}\n\n\`\`\`json\n${JSON.stringify(info, null, 1)}\n\`\`\``);
  log(`done: ${JSON.stringify(info)}`);
}

const cmd = process.argv[2];
if (cmd === "refresh") await refresh();
else { process.stderr.write("usage: packages.ts refresh --data D [--registry F] [--date YYYY-MM-DD] [--budget-min 50] [--max N]\n"); process.exit(2); }
