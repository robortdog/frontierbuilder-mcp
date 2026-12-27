import snapshot from "./snapshot.json";
import { cleanRecords, type RadarRecord } from "./radar";
import serversSnapshot from "./servers-snapshot.json";
import { cleanIndex, type ServersIndex } from "./servers";
import deadlinesSnapshot from "./deadlines-snapshot.json";
import { cleanDeadlines, type DeadlinesFile } from "./deadlines";

export const DEFAULT_RADAR_URL = "https://frontierbuilder.ai/data/radar.json";
export const CACHE_TTL_SECONDS = 300;

export interface LoadedRadar {
  records: RadarRecord[];
  /** "live" = fetched (possibly from Cloudflare's edge cache), "snapshot" = bundled fallback. */
  source: "live" | "snapshot";
}

/**
 * Fetch radar.json through Cloudflare's cache (cacheTtl), falling back to the
 * snapshot bundled at build time if the fetch fails or returns bad data.
 */
export async function loadRadar(radarUrl: string = DEFAULT_RADAR_URL): Promise<LoadedRadar> {
  try {
    const res = await fetch(radarUrl, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const records = cleanRecords(await res.json());
    if (records.length === 0) throw new Error("empty or invalid radar.json");
    return { records, source: "live" };
  } catch (err) {
    console.log(
      JSON.stringify({ event: "radar_fetch_failed", url: radarUrl, error: String(err) }),
    );
    return { records: cleanRecords(snapshot), source: "snapshot" };
  }
}

// ---------------------------------------------------------------------------
// Per-server MCP scan facts (check_mcp_server)
// ---------------------------------------------------------------------------

/** Generated daily by .github/workflows/mcp-drift.yml (audit/scripts/daily.ts servers). */
export const DEFAULT_SERVERS_URL =
  "https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/latest/servers.json";

export interface LoadedServers {
  index: ServersIndex;
  source: "live" | "snapshot";
}

// servers.json is ~650 KB; keep the parsed copy per isolate for the cache TTL instead of re-parsing per call.
const serversMemo = new Map<string, { at: number; value: LoadedServers }>();

export async function loadServers(url: string = DEFAULT_SERVERS_URL, now = Date.now()): Promise<LoadedServers> {
  const hit = serversMemo.get(url);
  if (hit && now - hit.at < CACHE_TTL_SECONDS * 1000) return hit.value;
  let value: LoadedServers;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const index = cleanIndex(await res.json());
    if (!index) throw new Error("empty or invalid servers.json");
    value = { index, source: "live" };
  } catch (err) {
    console.log(JSON.stringify({ event: "servers_fetch_failed", url, error: String(err) }));
    value = { index: cleanIndex(serversSnapshot)!, source: "snapshot" };
  }
  serversMemo.set(url, { at: now, value });
  return value;
}

// ---------------------------------------------------------------------------
// AI tool deadline calendar (upcoming_deadlines; appended to check_tool / check_mcp_server)
// ---------------------------------------------------------------------------

export const DEFAULT_DEADLINES_URL = "https://frontierbuilder.ai/data/deadlines.json";

export interface LoadedDeadlines {
  file: DeadlinesFile;
  source: "live" | "snapshot";
}

const deadlinesMemo = new Map<string, { at: number; value: LoadedDeadlines }>();

/** Same pattern as loadServers: Cloudflare cache + a short per-isolate memo, bundled snapshot on failure. */
export async function loadDeadlines(url: string = DEFAULT_DEADLINES_URL, now = Date.now()): Promise<LoadedDeadlines> {
  const hit = deadlinesMemo.get(url);
  if (hit && now - hit.at < CACHE_TTL_SECONDS * 1000) return hit.value;
  let value: LoadedDeadlines;
  try {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const file = cleanDeadlines(await res.json());
    if (!file) throw new Error("empty or invalid deadlines.json");
    value = { file, source: "live" };
  } catch (err) {
    console.log(JSON.stringify({ event: "deadlines_fetch_failed", url, error: String(err) }));
    value = { file: cleanDeadlines(deadlinesSnapshot)!, source: "snapshot" };
  }
  deadlinesMemo.set(url, { at: now, value });
  return value;
}
