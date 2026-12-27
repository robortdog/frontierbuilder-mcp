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

// ---------------------------------------------------------------------------
// Stored tool lists (verify_tool_list): drift-data objects/<sha256>.json.gz
// ---------------------------------------------------------------------------

/** Content-addressed: each object is the gzipped canonical JSON whose sha256 is its name. */
export const DEFAULT_OBJECTS_URL = "https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/objects/";

const objectMemo = new Map<string, unknown[]>();
const SHA_RE = /^[0-9a-f]{64}$/;

export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Load one stored tool list. Returns null (and logs) if it cannot be fetched, is not gzip/JSON,
 * or its content does not hash to `sha`. Objects never change, so they are memoised without expiry.
 */
export async function loadToolObject(sha: string, baseUrl: string = DEFAULT_OBJECTS_URL): Promise<unknown[] | null> {
  if (!SHA_RE.test(sha)) return null;
  const hit = objectMemo.get(sha);
  if (hit) return hit;
  const url = `${baseUrl.replace(/\/?$/, "/")}${sha}.json.gz`;
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(5000),
      cf: { cacheTtl: 86_400, cacheEverything: true },
    } as RequestInit);
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const text = await new Response(res.body.pipeThrough(new DecompressionStream("gzip"))).text();
    if ((await sha256Hex(text)) !== sha) throw new Error("content hash mismatch");
    const tools = JSON.parse(text);
    if (!Array.isArray(tools)) throw new Error("not a tool list");
    if (objectMemo.size > 200) objectMemo.clear();
    objectMemo.set(sha, tools);
    return tools;
  } catch (err) {
    console.log(JSON.stringify({ event: "object_fetch_failed", sha, error: String(err) }));
    return null;
  }
}

/** The bundled servers index (used when a live index predates the toolNames/toolsSha fields). */
export const bundledServers = (): ServersIndex => cleanIndex(serversSnapshot)!;
