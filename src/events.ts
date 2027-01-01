/**
 * Site usage counter: POST /event from frontierbuilder.ai's beacon (site beacon.js).
 *
 * Counts two things, as one Analytics Engine data point each, in the same dataset as the tool calls:
 *   site_check_search   a lookup on frontierbuilder.ai/check/ (form, example button or a shared /check/?q= link)
 *   site_download       a click on a data download link on the site (file id from a fixed list)
 * Blobs: tool = event name, outcome "ok", traffic, client "site", version slot = the fixed detail label
 * (source or file id), User-Agent family. The body is parsed only for those fixed labels: anything else
 * becomes "other". Never stored: what was searched, page URL, referrer, IP, full User-Agent.
 */
import { countCall, trafficOf, uaFamily, type DataPointWriter, type Traffic } from "./counter";

export const EVENT_PATH = "/event";
export const SITE_ORIGIN = "https://frontierbuilder.ai";
const MAX_BODY = 256;

export const EVENTS = {
  check_search: { tool: "site_check_search", details: ["form", "example", "link"] },
  download: {
    tool: "site_download",
    details: ["state-json", "scan-stats-json", "servers-csv", "servers-json", "servers-index-json", "timeline-json", "drift-json", "scan-json", "radar-json", "deadlines-json"],
  },
} as const;

export type SiteEvent = { tool: string; detail: string };

/** Parses `{"e":"check_search","s":"form"}` / `{"e":"download","f":"state-json"}` into fixed labels; null if not one of ours. */
export function parseEvent(text: string): SiteEvent | null {
  if (!text || text.length > MAX_BODY) return null;
  let o: unknown;
  try { o = JSON.parse(text); } catch { return null; }
  if (!o || typeof o !== "object") return null;
  const { e, s, f } = o as Record<string, unknown>;
  if (e !== "check_search" && e !== "download") return null;
  const def = EVENTS[e];
  const raw = e === "check_search" ? s : f;
  const detail = typeof raw === "string" && (def.details as readonly string[]).includes(raw) ? raw : "other";
  return { tool: def.tool, detail };
}

/** Real traffic only from the live site's pages; previews, local builds and other origins count as test. */
export function eventTraffic(request: Request): Traffic {
  if (trafficOf(request) === "test") return "test";
  return request.headers.get("origin") === SITE_ORIGIN ? "real" : "test";
}

/** Always 204 with no body: the beacon does not read it, and a bad body is simply not counted. */
export async function handleEvent(request: Request, counter?: DataPointWriter): Promise<Response> {
  let text = "";
  try { text = (await request.text()).slice(0, MAX_BODY + 1); } catch { /* unreadable: not counted */ }
  const ev = parseEvent(text);
  if (ev) countCall(counter, ev.tool, "ok", { traffic: eventTraffic(request), client: "site", version: ev.detail, ua: uaFamily(request) });
  return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
}
