/**
 * Dry run of the OAuth discovery check on a sample (nothing is published).
 *
 *   npx tsx audit/scripts/authcheck.ts [results.json] [--n 60] [--out tmp/authcheck.json]
 *
 * Takes servers that answered auth_required in a saved scan (default: the 2026-12-19 sample), every k-th one
 * for a spread sample of --n, and runs the same read-only steps as the daily scan: probe (initialize only gets
 * as far as the refusal), then authcheck.ts (published metadata GETs, no login, no registration, no tokens).
 * Concurrency 5, one request per site at a time. Prints the totals and writes per-server facts to --out.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { probe } from "../src/probe.ts";
import { authCheckCounts, authCheckLine, checkAuth, type AsFacts } from "../src/authcheck.ts";
import { hostPool } from "../src/pool.ts";
import { rateKey } from "../src/expand.ts";
import type { ServerRecord } from "../src/report.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const file = process.argv.slice(2).find((a, i, all) => !a.startsWith("--") && !all[i - 1]?.startsWith("--")) ?? "audit/results/2026-12-19/sample-1000/results.json";
const n = Number(arg("n") ?? 60);
const outPath = arg("out") ?? "tmp/authcheck.json";

const base = JSON.parse(await readFile(file, "utf8")) as { servers: ServerRecord[] };
const pool = base.servers.filter((s) => s.status === "auth_required" && !s.isReference);
const step = Math.max(1, Math.floor(pool.length / n));
const sample = pool.filter((_, i) => i % step === 0).slice(0, n);
const asCache = new Map<string, Promise<AsFacts>>();
const rows: { url: string; status: string; httpStatus?: number; auth?: ServerRecord["auth"] }[] = [];
const t0 = Date.now();
await hostPool(sample, 5, async (t) => {
  const p = await probe(t.url, t.transport as "streamable-http" | "sse", { timeoutMs: 10_000, retries: 1, readAuthMetadata: true });
  if (p.status === "auth_required" && p.httpStatus !== 429 && p.httpStatus !== 503) {
    p.auth = { ...(p.auth ?? { schemes: [] }), check: await checkAuth(t.url, p.auth, { timeoutMs: 10_000, siteOf: rateKey, heldSite: rateKey(t.url), asCache }) };
  }
  rows.push({ url: t.url, status: p.status, httpStatus: p.httpStatus, auth: p.auth });
}, rateKey);
const statuses: Record<string, number> = {};
for (const r of rows) statuses[r.status] = (statuses[r.status] ?? 0) + 1;
const counts = authCheckCounts(rows);
await mkdir(dirname(outPath), { recursive: true });
await writeFile(outPath, JSON.stringify({ source: file, sampled: sample.length, of: pool.length, seconds: Math.round((Date.now() - t0) / 1000), statuses, counts, authorizationServers: asCache.size, rows }, null, 1));
console.log(`sample ${sample.length} of ${pool.length} auth_required servers from ${file}, ${Math.round((Date.now() - t0) / 1000)} s`);
console.log(`statuses today: ${JSON.stringify(statuses)}; distinct authorization servers read: ${asCache.size}`);
console.log(authCheckLine(counts));
console.log(`per-server facts: ${outPath}`);
