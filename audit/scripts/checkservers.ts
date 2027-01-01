/**
 * Fails (exit 1) when latest/servers.json or its split-layout manifest is missing or broken. Run after publishing.
 *
 *   npx tsx audit/scripts/checkservers.ts --dir data/latest              local files, before the push
 *   npx tsx audit/scripts/checkservers.ts --url https://raw.githubusercontent.com/<repo>/drift-data/latest [--tries 6] [--wait-s 30]
 *
 * Checks: servers.json parses with a non-empty `servers` array and `latestScan`; it has the `parts` manifest
 * (count, path, total) and `lookup`; servers/lookup.json and every servers/part-NNN.json exist and parse; the part
 * files hold `parts.total` servers between them; export/servers.json and export/servers.csv hold one row per server. The remote check retries (raw.githubusercontent.com caches ~5 min).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { appendFile } from "node:fs/promises";
import { csvRecords } from "../../src/export.ts";

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined; };
const dir = arg("dir"), base = arg("url")?.replace(/\/$/, "");
if (!dir && !base) { console.error("usage: checkservers.ts --dir <latest dir> | --url <base url of latest/>"); process.exit(2); }

async function get(rel: string): Promise<unknown> {
  if (dir) return JSON.parse(await readFile(join(dir, rel), "utf8"));
  const res = await fetch(`${base}/${rel}`, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  return await res.json();
}

async function getText(rel: string): Promise<string> {
  if (dir) return await readFile(join(dir, rel), "utf8");
  const res = await fetch(`${base}/${rel}`, { headers: { "cache-control": "no-cache" }, signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`${rel}: HTTP ${res.status}`);
  return await res.text();
}

async function check(): Promise<string> {
  const idx = await get("servers.json") as { servers?: unknown[]; latestScan?: string; parts?: { count: number; path: string; total: number }; lookup?: string };
  if (!Array.isArray(idx.servers) || !idx.servers.length || typeof idx.latestScan !== "string") throw new Error("servers.json: no servers / latestScan");
  const p = idx.parts;
  if (!p || !Number.isInteger(p.count) || p.count < 1 || typeof p.path !== "string" || !p.path.includes("{n}") || !Number.isInteger(p.total)) throw new Error("servers.json: parts manifest missing or invalid");
  if (typeof idx.lookup !== "string") throw new Error("servers.json: lookup missing");
  const lookup = await get(idx.lookup) as { rows?: unknown[] };
  if (!Array.isArray(lookup.rows)) throw new Error(`${idx.lookup}: no rows`);
  let total = 0;
  const missing: string[] = [];
  const nums = Array.from({ length: p.count }, (_, n) => n);
  for (let i = 0; i < nums.length; i += 16) {
    await Promise.all(nums.slice(i, i + 16).map(async (n) => {
      const rel = p.path.replace("{n}", String(n).padStart(3, "0"));
      try {
        const part = await get(rel) as { servers?: unknown[] };
        if (!Array.isArray(part.servers)) throw new Error("no servers array");
        total += part.servers.length;
      } catch (e) { missing.push(`${rel} (${(e as Error).message})`); }
    }));
  }
  if (missing.length) throw new Error(`${missing.length} part file(s) missing or invalid: ${missing.slice(0, 5).join("; ")}`);
  if (total !== p.total) throw new Error(`part files hold ${total} servers, manifest says ${p.total}`);
  if (lookup.rows.length !== p.total) throw new Error(`lookup has ${lookup.rows.length} rows, manifest says ${p.total}`);
  // Split name table (lookupParts): every file present, rows add up to the total.
  const lp = (idx as { lookupParts?: { count: number; path: string; total: number } }).lookupParts;
  let lpRows = 0;
  if (lp) {
    const got = await Promise.all(Array.from({ length: lp.count }, (_, n) => get(lp.path.replace("{n}", String(n).padStart(2, "0"))) as Promise<{ rows?: unknown[] }>));
    for (const g of got) { if (!Array.isArray(g.rows)) throw new Error("lookup part: no rows"); lpRows += g.rows.length; }
    if (lpRows !== lp.total || lp.total !== p.total) throw new Error(`lookup parts hold ${lpRows} rows, manifest says ${lp.total}, parts total ${p.total}`);
  }
  // Bulk export (export/servers.json + .csv): one row per server in the index and the parts.
  const exp = await get("export/servers.json") as { count?: number; rows?: unknown[] };
  const want = idx.servers.length + p.total;
  if (!Array.isArray(exp.rows) || exp.rows.length !== want || exp.count !== want) throw new Error(`export/servers.json: ${exp.rows?.length ?? "no"} rows, expected ${want}`);
  const csvRows = csvRecords(await getText("export/servers.csv")) - 1;
  if (csvRows !== want) throw new Error(`export/servers.csv: ${csvRows} rows, expected ${want}`);
  return `servers.json OK (${dir ?? base}): ${idx.servers.length} in the index, ${p.count} part files with ${total} servers, lookup ${lookup.rows.length} rows${lp ? ` (+ ${lp.count} lookup parts, ${lpRows} rows)` : ""}, latestScan ${idx.latestScan}`;
}

const tries = Number(arg("tries") ?? (dir ? 1 : 6)), waitS = Number(arg("wait-s") ?? 30);
for (let t = 1; ; t++) {
  try {
    const msg = await check();
    console.log(msg);
    if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `${msg}\n`);
    break;
  } catch (e) {
    console.error(`try ${t}/${tries}: ${(e as Error).message}`);
    if (t >= tries) {
      if (process.env.GITHUB_STEP_SUMMARY) await appendFile(process.env.GITHUB_STEP_SUMMARY, `**servers.json check failed:** ${(e as Error).message}\n`);
      process.exit(1);
    }
    await new Promise((r) => setTimeout(r, waitS * 1000));
  }
}
