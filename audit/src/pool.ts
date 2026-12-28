/** Shared run helpers for scan.ts and the drift re-scan: per-host concurrency pool, serial appends, JSONL reader. */
import { readFile, appendFile } from "node:fs/promises";
import { existsSync } from "node:fs";

export const hostOf = (u: string) => { try { return new URL(u).hostname.toLowerCase(); } catch { return u; } };

/**
 * Concurrency pool that never runs two probes against the same host at once
 * (some publishers list hundreds of URLs on one host).
 */
export async function hostPool<T extends { url: string }>(items: T[], n: number, fn: (x: T) => Promise<void>, keyOf: (url: string) => string = hostOf): Promise<void> {
  const queue = [...items];
  const busy = new Set<string>();
  let wake: (() => void) | null = null;
  const take = (): T | undefined | null => {
    if (!queue.length) return undefined;
    const i = queue.findIndex((x) => !busy.has(keyOf(x.url)));
    return i < 0 ? null : queue.splice(i, 1)[0];
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    for (;;) {
      const it = take();
      if (it === undefined) return;
      if (it === null) { await new Promise<void>((r) => { wake = r; setTimeout(r, 200); }); continue; }
      const h = keyOf(it.url);
      busy.add(h);
      try { await fn(it); } finally { busy.delete(h); wake?.(); }
    }
  }));
}

/**
 * Concurrent fs.appendFile calls can interleave on large payloads (a 10 MB tools/list
 * got split by another server's line). Funnel all appends through one promise chain.
 */
let appendChain: Promise<unknown> = Promise.resolve();
export function appendSerial(path: string, data: string): Promise<void> {
  const next = appendChain.then(() => appendFile(path, data));
  appendChain = next.catch(() => {});
  return next;
}

export async function readJsonl<T>(path: string): Promise<T[]> {
  if (!existsSync(path)) return [];
  const out: T[] = [];
  // A crash can leave a truncated last line; skip anything that doesn't parse.
  for (const line of (await readFile(path, "utf8")).split("\n")) if (line.trim()) { try { out.push(JSON.parse(line)); } catch {} }
  return out;
}

