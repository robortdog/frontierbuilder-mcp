import { setTimeout as pause } from "node:timers/promises";

type Listing = { server: { name: string; remotes?: unknown[]; packages?: unknown[] } };
type Page = { servers: Listing[]; metadata: { nextCursor?: string; count: number } };

async function readPage(url: URL): Promise<Page> {
  for (let attempt = 0; ; attempt++) {
    let delay = 1000 * 2 ** attempt;
    try {
      const response = await fetch(url, {
        headers: { "User-Agent": "MCP-Registry-Statistics/1.0" },
        signal: AbortSignal.timeout(20000),
      });
      if (response.ok) return await response.json() as Page;
      await response.body?.cancel();
      const retry = response.headers.get("retry-after");
      if (retry) delay = Math.max(delay, /^\d+$/.test(retry) ? Number(retry) * 1000 : Date.parse(retry) - Date.now() || 0);
      throw new Error("Registry HTTP " + response.status);
    } catch (error) {
      if (attempt >= 4 || delay > 120000) throw error;
      await pause(delay);
    }
  }
}

// Read directory metadata only. Never fetch a URL supplied by a listing.
export async function countRegistry(latest: boolean, getPage = readPage) {
  const url = new URL("https://registry.modelcontextprotocol.io/v0/servers?limit=100");
  if (latest) url.searchParams.set("version", "latest");
  const cursors = new Set<string>(), names = new Set<string>();
  let entries = 0, remote = 0, packages = 0, both = 0;
  for (;;) {
    const { servers, metadata } = await getPage(new URL(url));
    if (!Array.isArray(servers) || metadata.count !== servers.length) throw new Error("Invalid registry page");
    entries += servers.length;
    if (latest) for (const { server } of servers) {
      if (!server.name) throw new Error("Missing registry name");
      if (names.has(server.name)) continue;
      names.add(server.name);
      const r = !!server.remotes?.length, p = !!server.packages?.length;
      if (r) remote++;
      if (p) packages++;
      if (r && p) both++;
    }
    const cursor = metadata.nextCursor;
    if (!cursor) break;
    if (cursors.has(cursor)) throw new Error("Repeated registry cursor");
    cursors.add(cursor);
    url.searchParams.set("cursor", cursor);
  }
  if (!entries) throw new Error("Empty registry");
  return { entries, latestServers: names.size, remote, packages, both };
}
