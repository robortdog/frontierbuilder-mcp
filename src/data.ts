import snapshot from "./snapshot.json";
import { cleanRecords, type RadarRecord } from "./radar";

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
