import snapshot from "./snapshot.json";
import { cleanRecords, type RadarRecord } from "./radar";
import serversSnapshot from "./servers-snapshot.json";
import { buildNameIndex, cleanIndex, findServer, matchRank, nameCandidates, type NameIndex, looksLikeUrl, lookupPartPath, partOf, partPath, type ServerFacts, type ServerMatch, type ServersIndex, type ServersLookup } from "./servers";
import deadlinesSnapshot from "./deadlines-snapshot.json";
import { cleanManifest, nameKey, nameKeyPart, packagePartPath, packageQueryKeys, registryIdPart, validPackage, type PackageFacts, type PackageNamesPart, type PackagesManifest, type PackagesPart } from "./packages";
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

// Split layout: registry-wide servers live in part files next to servers.json (see ServersIndex.parts).
const partMemo = new Map<string, { at: number; value: Promise<unknown> }>();

/** Fetch a JSON file next to servers.json, memoised per isolate for the cache TTL. Rejects on any failure. */
function fetchSibling(serversUrl: string, rel: string, now: number): Promise<unknown> {
  const url = new URL(rel, serversUrl).toString();
  const hit = partMemo.get(url);
  if (hit && now - hit.at < CACHE_TTL_SECONDS * 1000) return hit.value;
  const value = (async () => {
    const res = await fetch(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(5000),
      cf: { cacheTtl: CACHE_TTL_SECONDS, cacheEverything: true },
    } as RequestInit);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  })();
  value.catch(() => partMemo.delete(url));
  partMemo.set(url, { at: now, value });
  return value;
}

const validFacts = (s: unknown): s is ServerFacts =>
  !!s && typeof s === "object" && typeof (s as ServerFacts).name === "string" && typeof (s as ServerFacts).url === "string" &&
  typeof (s as ServerFacts).slug === "string" && Array.isArray((s as ServerFacts).writeTools);

export async function loadServerPart(serversUrl: string, index: ServersIndex, n: number, now = Date.now()): Promise<ServerFacts[]> {
  if (!index.parts) return [];
  const raw = (await fetchSibling(serversUrl, partPath(index.parts.path, n), now)) as { servers?: unknown[] };
  return Array.isArray(raw?.servers) ? raw.servers.filter(validFacts) : [];
}

const lookupRows = (raw: { rows?: unknown[] } | undefined): ServersLookup["rows"] =>
  Array.isArray(raw?.rows)
    ? (raw.rows.filter((r) => Array.isArray(r) && r.length >= 3 && r.slice(0, 3).every((x) => typeof x === "string")) as ServersLookup["rows"])
    : [];

/** Name table: the split files (lookupParts, fetched in parallel, each small) when listed, else the single lookup.json. */
export async function loadServerLookup(serversUrl: string, index: ServersIndex, now = Date.now()): Promise<ServersLookup["rows"]> {
  const lp = index.lookupParts;
  if (lp) {
    const all = await Promise.all(Array.from({ length: lp.count }, (_, n) => fetchSibling(serversUrl, lookupPartPath(lp.path, n), now)));
    return all.flatMap((raw) => lookupRows(raw as { rows?: unknown[] }));
  }
  if (!index.lookup) return [];
  return lookupRows((await fetchSibling(serversUrl, index.lookup, now)) as { rows?: unknown[] });
}

// Name index over the lookup rows, built once per isolate per published index (see buildNameIndex).
let nameIndexMemo: { key: string; at: number; value: Promise<NameIndex> } | null = null;

export function loadNameIndex(serversUrl: string, index: ServersIndex, now = Date.now()): Promise<NameIndex> {
  const key = `${serversUrl}|${index.latestScan}|${index.generated}|${index.parts?.total ?? 0}`;
  if (nameIndexMemo && nameIndexMemo.key === key && now - nameIndexMemo.at < CACHE_TTL_SECONDS * 1000) return nameIndexMemo.value;
  const value = loadServerLookup(serversUrl, index, now).then(buildNameIndex);
  value.catch(() => { if (nameIndexMemo?.value === value) nameIndexMemo = null; });
  nameIndexMemo = { key, at: now, value };
  return value;
}

/**
 * findServer over the whole index, split or not. Cohort first (always loaded); then, for a URL query, its one
 * part; for a name query, the name table and the parts of its best candidates. On any fetch failure the
 * cohort-only answer is returned, so a missing part never breaks a reply.
 */
export async function lookupServer(serversUrl: string | undefined, index: ServersIndex, query: string, now = Date.now()): Promise<ServerMatch | null> {
  const base0 = serversUrl ?? DEFAULT_SERVERS_URL;
  const base = findServer(index.servers, query);
  // An exact score of 1 from the cohort is final only when it is also a direct name/ID/URL match (matchRank 2): a
  // registry-tail match ("Hugging Face" -> io.usefulapi/huggingface) must still meet the registry-wide candidates.
  if (!index.parts || (base && base.score >= 1 && matchRank(query, base.server) >= 2)) return base;
  try {
    const count = index.parts.count;
    const load = async (parts: number[]) => (await Promise.all(parts.map((n) => loadServerPart(base0, index, n, now)))).flat();
    if (looksLikeUrl(query)) {
      const m = findServer([...index.servers, ...(await load([partOf(query, count)]))], query) ?? base;
      // A dotted registry ID without a scheme (trade.coil/stock-market-scanner) also looks like a URL: if the URL's
      // part has no exact match, look it up by name across parts below.
      if (/:\/\//.test(query) || (m && m.score >= 1)) return m;
    }
    const ix = await loadNameIndex(base0, index, now);
    // Name-only stubs for the few candidate rows (slug left empty: the final match runs on the full entries from the parts).
    const stubs = nameCandidates(ix, query).map(([name, registryId, host]) => ({ slug: "", name, registryId, url: `https://${host}/`, tracking: "daily", lastOk: null }) as unknown as ServerFacts);
    const m = findServer(stubs, query);
    if (!m || (base && m.score < base.score)) return base;
    const extra = await load([...new Set([m.server, ...m.others].map((s) => partOf(s.url, count)))]);
    return findServer([...index.servers, ...extra], query) ?? base;
  } catch (err) {
    console.log(JSON.stringify({ event: "servers_part_failed", error: String(err) }));
    return base;
  }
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

// ---------------------------------------------------------------------------
// npm / PyPI package profiles (check_mcp_server): drift-data latest/packages.json + parts
// ---------------------------------------------------------------------------

/** Generated daily by .github/workflows/packages.yml (audit/scripts/packages.ts). */
export const DEFAULT_PACKAGES_URL =
  "https://raw.githubusercontent.com/robortdog/frontierbuilder-mcp/drift-data/latest/packages.json";

/** packages.json next to a servers.json URL (so a test or self-hosted servers URL brings its own packages). */
export const packagesUrlFor = (serversUrl?: string) => (serversUrl ? new URL("packages.json", serversUrl).toString() : DEFAULT_PACKAGES_URL);

const manifestMemo = new Map<string, { at: number; value: Promise<PackagesManifest | null> }>();

/** The packages manifest, or null when it is missing or invalid (never throws; memoised for the cache TTL). */
export function loadPackagesManifest(url: string = DEFAULT_PACKAGES_URL, now = Date.now()): Promise<PackagesManifest | null> {
  const hit = manifestMemo.get(url);
  if (hit && now - hit.at < CACHE_TTL_SECONDS * 1000) return hit.value;
  const value = fetchSibling(url, url, now)
    .then(cleanManifest)
    .catch((err) => {
      console.log(JSON.stringify({ event: "packages_fetch_failed", url, error: String(err) }));
      return null;
    });
  manifestMemo.set(url, { at: now, value });
  return value;
}

/**
 * Package profiles for a check: the matched server's registry ID, plus the query itself when it looks like a
 * registry ID or a package name (package-only servers are not in the remote scan). Never throws: [] on any failure.
 */
export async function lookupPackages(
  url: string,
  registryIds: string[],
  query: string,
  now = Date.now(),
): Promise<{ manifest: PackagesManifest | null; packages: PackageFacts[] }> {
  const manifest = await loadPackagesManifest(url, now);
  if (!manifest) return { manifest: null, packages: [] };
  try {
    const keys = packageQueryKeys(query);
    const ids = new Set(registryIds.filter(Boolean));
    if (keys.registryId) ids.add(keys.registryId);
    if (keys.name) {
      const raw = (await fetchSibling(url, packagePartPath(manifest.names.path, nameKeyPart(keys.name, manifest.names.count), 2), now)) as Partial<PackageNamesPart>;
      const want = nameKey(keys.name);
      for (const r of Array.isArray(raw?.rows) ? raw.rows : []) {
        if (Array.isArray(r) && typeof r[1] === "string" && nameKey(r[1]) === want && Array.isArray(r[2])) for (const id of r[2].slice(0, 20)) if (typeof id === "string") ids.add(id);
      }
    }
    const lc = new Set([...ids].map((i) => i.toLowerCase()));
    const partNos = [...new Set([...ids].map((i) => registryIdPart(i, manifest.parts.count)))].slice(0, 8);
    const parts = await Promise.all(partNos.map((n) => fetchSibling(url, packagePartPath(manifest.parts.path, n), now).catch(() => null)));
    const seen = new Set<string>();
    const out: PackageFacts[] = [];
    for (const raw of parts) {
      const servers = (raw as Partial<PackagesPart> | null)?.servers;
      if (!servers || typeof servers !== "object") continue;
      for (const [id, list] of Object.entries(servers)) {
        if (!lc.has(id.toLowerCase()) || !Array.isArray(list)) continue;
        for (const p of list) {
          if (!validPackage(p)) continue;
          const k = `${p.registryType}:${nameKey(p.name)}`;
          if (!seen.has(k)) { seen.add(k); out.push(p); }
        }
      }
    }
    return { manifest, packages: out.slice(0, 10) };
  } catch (err) {
    console.log(JSON.stringify({ event: "packages_part_failed", error: String(err) }));
    return { manifest, packages: [] };
  }
}
