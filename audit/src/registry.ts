/** Official MCP Registry client: lists latest versions and picks one remote endpoint per server. */
import { USER_AGENT } from "./probe.ts";

export const REGISTRY = "https://registry.modelcontextprotocol.io";

export interface RegistryRemote { type: string; url: string; headers?: { name: string; isRequired?: boolean; isSecret?: boolean }[]; variables?: Record<string, unknown> }
export interface RegistryEntry {
  server: { name: string; title?: string; description?: string; version: string; remotes?: RegistryRemote[]; packages?: unknown[] };
  _meta?: Record<string, any>;
}

export async function fetchRegistry(log: (s: string) => void = () => {}): Promise<RegistryEntry[]> {
  const out: RegistryEntry[] = [];
  let cursor: string | undefined;
  let page = 0;
  do {
    const u = new URL("/v0/servers", REGISTRY);
    u.searchParams.set("limit", "100");
    u.searchParams.set("version", "latest");
    if (cursor) u.searchParams.set("cursor", cursor);
    let res: Response | undefined;
    for (let attempt = 0; attempt < 2; attempt++) {
      res = await fetch(u, { headers: { "user-agent": USER_AGENT, accept: "application/json" }, signal: AbortSignal.timeout(30_000) }).catch(() => undefined);
      if (res?.ok) break;
      await new Promise((r) => setTimeout(r, 2000));
    }
    if (!res?.ok) throw new Error(`registry page ${page} failed: ${res?.status}`);
    const j = (await res.json()) as { servers: RegistryEntry[]; metadata?: { nextCursor?: string } };
    out.push(...j.servers);
    cursor = j.metadata?.nextCursor || undefined;
    page++;
    if (page % 10 === 0) log(`registry: ${out.length} entries after ${page} pages`);
  } while (cursor);
  return out;
}

export interface Target {
  name: string;
  registryId: string;
  version: string;
  title?: string;
  registryStatus?: string;
  url: string;
  transport: "streamable-http" | "sse";
  templated: boolean;
  declaresAuthHeader: boolean;
  alsoListedAs: string[];
}

export function normalizeUrl(u: string): string {
  try {
    const x = new URL(u);
    x.hash = "";
    x.hostname = x.hostname.toLowerCase();
    return x.toString().replace(/\/$/, "");
  } catch {
    return u.trim();
  }
}

/** Latest version per name; one remote per server (prefer streamable-http, non-templated); dedupe by URL. */
export function selectTargets(entries: RegistryEntry[]): { withRemotes: number; targets: Target[]; latest: RegistryEntry[] } {
  const byName = new Map<string, RegistryEntry>();
  for (const e of entries) {
    const off = e._meta?.["io.modelcontextprotocol.registry/official"];
    const prev = byName.get(e.server.name);
    const isLatest = off?.isLatest !== false;
    if (!prev || (isLatest && prev._meta?.["io.modelcontextprotocol.registry/official"]?.isLatest === false)) byName.set(e.server.name, e);
  }
  const latest = [...byName.values()].filter((e) => e._meta?.["io.modelcontextprotocol.registry/official"]?.status !== "deleted");
  const byUrl = new Map<string, Target>();
  let withRemotes = 0;
  for (const e of latest) {
    const remotes = (e.server.remotes ?? []).filter((r) => r.type === "streamable-http" || r.type === "sse");
    if (!remotes.length) continue;
    withRemotes++;
    const rank = (r: RegistryRemote) => (r.url.includes("{") ? 2 : 0) + (r.type === "streamable-http" ? 0 : 1);
    const r = [...remotes].sort((a, b) => rank(a) - rank(b))[0];
    const key = normalizeUrl(r.url);
    const existing = byUrl.get(key);
    if (existing) { existing.alsoListedAs.push(e.server.name); continue; }
    const off = e._meta?.["io.modelcontextprotocol.registry/official"];
    byUrl.set(key, {
      name: e.server.title ?? e.server.name,
      registryId: e.server.name,
      version: e.server.version,
      title: e.server.title,
      registryStatus: off?.status,
      url: r.url,
      transport: r.type as Target["transport"],
      templated: r.url.includes("{"),
      declaresAuthHeader: !!r.headers?.some((h) => /authorization|api[-_]?key|token/i.test(h.name) && h.isRequired),
      alsoListedAs: [],
    });
  }
  return { withRemotes, targets: [...byUrl.values()], latest };
}
