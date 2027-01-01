/**
 * npm / PyPI package profiles for official MCP Registry servers that ship packages (audit/scripts/packages.ts).
 * Pure except fetchPackage (one conditional GET, fetch injected). Facts only: what the MCP Registry and npm / PyPI
 * report, plus owner / publisher changes we saw between our own reads. No scores.
 */
import type { RegistryEntry } from "./registry.ts";
import {
  MAX_OWNER_CHANGES,
  PACKAGE_NAME_PARTS,
  PACKAGE_PARTS,
  PACKAGE_SOURCES,
  PACKAGES_METHOD_URL,
  CADENCE_DAYS,
  NPM_REGISTRY_URL,
  PYPI_URL,
  nameKey,
  nameKeyPart,
  packageKey,
  packagePageUrl,
  registryIdPart,
  releasesWithin,
  type OwnerChange,
  type PackageFacts,
  type PackageNamesPart,
  type PackageRegistry,
  type PackagesManifest,
  type PackagesPart,
} from "../../src/packages.ts";

// ---------------------------------------------------------------------------
// Registry side: which packages, listed by which servers
// ---------------------------------------------------------------------------

export interface PackageRef {
  key: string;
  type: PackageRegistry;
  name: string;
  registryIds: string[];
  registryVersion?: string;
  runtimeHint?: string;
  /** Repository URL from the first MCP Registry entry that has one. */
  registryRepo?: string;
}

const OFFICIAL = "io.modelcontextprotocol.registry/official";
const DEFAULT_BASES: Record<PackageRegistry, string[]> = {
  npm: ["https://registry.npmjs.org", "https://registry.npmjs.com", "https://registry.npmjs.org/"],
  pypi: ["https://pypi.org", "https://pypi.org/", "https://pypi.org/simple", "https://pypi.org/pypi"],
};

/** Latest, not deleted entry per server name (same rule as selectTargets). */
export function latestEntries(entries: RegistryEntry[]): RegistryEntry[] {
  const byName = new Map<string, RegistryEntry>();
  for (const e of entries) {
    const prev = byName.get(e.server.name);
    const isLatest = e._meta?.[OFFICIAL]?.isLatest !== false;
    if (!prev || (isLatest && prev._meta?.[OFFICIAL]?.isLatest === false)) byName.set(e.server.name, e);
  }
  return [...byName.values()].filter((e) => e._meta?.[OFFICIAL]?.status !== "deleted");
}

/** One package entry of a registry server: current schema (registryType / identifier) or the 2025 draft (registry_name / name). */
export function packageOf(p: unknown): { type: PackageRegistry; name: string; version?: string; runtimeHint?: string } | null {
  if (!p || typeof p !== "object") return null;
  const o = p as Record<string, unknown>;
  const rawType = String(o.registryType ?? o.registry_type ?? o.registry_name ?? "").toLowerCase();
  const type: PackageRegistry | null = rawType === "npm" ? "npm" : rawType === "pypi" ? "pypi" : null;
  const name = String(o.identifier ?? o.name ?? "").trim();
  if (!type || !name || name.length > 214 || /\s/.test(name)) return null;
  // Only the public registries: a package on another base URL (private npm, TestPyPI) is not looked up.
  const base = String(o.registryBaseUrl ?? o.registry_base_url ?? "").trim().toLowerCase();
  if (base && !DEFAULT_BASES[type].includes(base)) return null;
  if (type === "npm" && !/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name)) return null;
  if (type === "pypi" && !/^[a-z0-9]([\w.-]*[a-z0-9])?$/i.test(name)) return null;
  const version = typeof o.version === "string" && o.version ? o.version : undefined;
  const runtimeHint = typeof (o.runtimeHint ?? o.runtime_hint) === "string" ? String(o.runtimeHint ?? o.runtime_hint) : undefined;
  return { type, name, version, runtimeHint };
}

/** npm / PyPI packages of the latest registry entries, deduplicated by package (registry IDs sorted). */
export function packageRefs(entries: RegistryEntry[]): { servers: number; refs: PackageRef[] } {
  const refs = new Map<string, PackageRef>();
  let servers = 0;
  for (const e of latestEntries(entries).sort((a, b) => a.server.name.localeCompare(b.server.name))) {
    let any = false;
    for (const raw of e.server.packages ?? []) {
      const p = packageOf(raw);
      if (!p) continue;
      any = true;
      const key = packageKey(p.type, p.name);
      let r = refs.get(key);
      if (!r) { r = { key, type: p.type, name: p.name, registryIds: [] }; refs.set(key, r); }
      if (!r.registryIds.includes(e.server.name)) r.registryIds.push(e.server.name);
      r.registryVersion ??= p.version;
      r.runtimeHint ??= p.runtimeHint;
      const repo = (e.server as { repository?: { url?: unknown } }).repository?.url;
      if (!r.registryRepo && typeof repo === "string") r.registryRepo = normalizeRepo(repo) ?? undefined;
    }
    if (any) servers++;
  }
  return { servers, refs: [...refs.values()].sort((a, b) => a.key.localeCompare(b.key)) };
}

// ---------------------------------------------------------------------------
// npm / PyPI side
// ---------------------------------------------------------------------------

/** What we keep from one successful read. */
export interface Parsed {
  latestVersion: string | null;
  latestPublished: string | null;
  firstPublished: string | null;
  versionCount: number;
  /** Publish dates (ISO) of versions from the last RECENT_KEEP_DAYS days, to recount releases90d on any later day. */
  recent: string[];
  maintainers: string[];
  publishedBy?: string | null;
  trustedPublisher?: boolean;
  organization?: string | null;
  deprecated?: string;
  repo: string | null;
  /** e.g. "all versions unpublished". */
  note?: string;
}
export const RECENT_KEEP_DAYS = 400;

const clip = (s: string, n = 200) => s.replace(/\s+/g, " ").trim().slice(0, n);
const iso = (s: unknown) => (typeof s === "string" && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null);
const uniqSorted = (xs: string[]) => [...new Set(xs.filter(Boolean))].sort((a, b) => a.localeCompare(b));

/** Repository URL in a comparable https form, or null (git+https, git://, git@host:, github:owner/repo, owner/repo). */
export function normalizeRepo(raw: unknown): string | null {
  let s = typeof raw === "string" ? raw : raw && typeof raw === "object" ? String((raw as { url?: unknown }).url ?? "") : "";
  s = s.trim();
  if (!s) return null;
  const short = /^(github|gitlab|bitbucket):([\w.-]+\/[\w.-]+)$/i.exec(s) ?? (/^([\w.-]+\/[\w.-]+)$/.test(s) ? [s, "github", s] : null);
  if (short) s = `https://${short[1].toLowerCase()}.${short[1].toLowerCase() === "bitbucket" ? "org" : "com"}/${short[2]}`;
  s = s.replace(/^git\+/, "").replace(/^git:\/\//, "https://").replace(/^ssh:\/\/git@/, "https://").replace(/^git@([^:]+):/, "https://$1/");
  s = s.replace(/\.git$/, "").replace(/\/$/, "");
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    u.username = ""; u.password = ""; u.hash = ""; u.search = "";
    return u.toString().replace(/\/$/, "");
  } catch {
    return null;
  }
}

export function parseNpm(doc: any, today: string): Parsed {
  const versions = Object.keys(doc?.versions ?? {});
  const time = doc?.time ?? {};
  const times = versions.map((v) => iso(time[v])).filter((t): t is string => !!t).sort();
  const latest = typeof doc?.["dist-tags"]?.latest === "string" && versions.includes(doc["dist-tags"].latest) ? doc["dist-tags"].latest : null;
  const lv = latest ? doc.versions[latest] : null;
  const maintainers = uniqSorted((Array.isArray(doc?.maintainers) ? doc.maintainers : []).map((m: any) =>
    typeof m === "string" ? m.replace(/\s*<.*$/, "").trim() : typeof m?.name === "string" ? m.name : ""));
  const keepFrom = Date.parse(`${today}T00:00:00Z`) - RECENT_KEEP_DAYS * 86_400_000;
  return {
    latestVersion: latest,
    latestPublished: latest ? iso(time[latest]) : null,
    firstPublished: times[0] ?? iso(time.created),
    versionCount: versions.length,
    recent: times.filter((t) => Date.parse(t) >= keepFrom),
    maintainers,
    publishedBy: typeof lv?._npmUser?.name === "string" ? lv._npmUser.name : null,
    trustedPublisher: !!lv?._npmUser?.trustedPublisher,
    ...(typeof lv?.deprecated === "string" && lv.deprecated ? { deprecated: clip(lv.deprecated) } : {}),
    repo: normalizeRepo(lv?.repository ?? doc?.repository),
    ...(!versions.length && time.unpublished ? { note: "all versions unpublished" } : {}),
  };
}

const REPO_KEY = /^(source|source ?code|sources|repository|repo|code|github|gitlab|git)$/i;
const FORGE = /^https?:\/\/(www\.)?(github\.com|gitlab\.com|codeberg\.org|bitbucket\.org)\//i;

export function parsePypi(doc: any, today: string): Parsed {
  const info = doc?.info ?? {};
  const rel: Record<string, any[]> = doc?.releases && typeof doc.releases === "object" ? doc.releases : {};
  const dates = new Map<string, string>();
  for (const [v, files] of Object.entries(rel)) {
    const ts = (Array.isArray(files) ? files : []).map((f) => iso(f?.upload_time_iso_8601 ?? f?.upload_time)).filter((t): t is string => !!t).sort();
    if (ts.length) dates.set(v, ts[0]);
  }
  const latest = typeof info.version === "string" && info.version ? info.version : null;
  const latestFiles = Array.isArray(doc?.urls) ? doc.urls.map((f: any) => iso(f?.upload_time_iso_8601 ?? f?.upload_time)).filter(Boolean).sort() : [];
  const all = [...dates.values()].sort();
  const keepFrom = Date.parse(`${today}T00:00:00Z`) - RECENT_KEEP_DAYS * 86_400_000;
  const urls: Record<string, unknown> = info.project_urls && typeof info.project_urls === "object" ? info.project_urls : {};
  const entries = Object.entries(urls).filter(([, v]) => typeof v === "string") as [string, string][];
  const repoRaw = entries.find(([k]) => REPO_KEY.test(k.trim()))?.[1] ?? entries.find(([, v]) => FORGE.test(v))?.[1] ??
    (typeof info.home_page === "string" && FORGE.test(info.home_page) ? info.home_page : null);
  const own = doc?.ownership;
  return {
    latestVersion: latest,
    latestPublished: (latest ? dates.get(latest) : undefined) ?? latestFiles[0] ?? null,
    firstPublished: all[0] ?? null,
    versionCount: dates.size,
    recent: all.filter((t) => Date.parse(t) >= keepFrom),
    maintainers: uniqSorted((Array.isArray(own?.roles) ? own.roles : []).map((r: any) => (typeof r?.user === "string" ? `${r.user}${typeof r.role === "string" ? ` (${r.role})` : ""}` : ""))),
    organization: typeof own?.organization === "string" && own.organization ? own.organization : null,
    repo: repoRaw ? normalizeRepo(repoRaw) : null,
  };
}

export type FetchResult =
  | { kind: "ok"; parsed: Parsed; etag?: string; lastModified?: string }
  | { kind: "not_modified" }
  | { kind: "not_found" }
  | { kind: "rate_limited"; retryAfterS: number }
  | { kind: "error"; detail: string };

export const MAX_BODY_BYTES = 40 * 1024 * 1024;

export function packageApiUrl(type: PackageRegistry, name: string): string {
  return type === "npm"
    ? `${NPM_REGISTRY_URL}/${encodeURIComponent(name).replace(/^%40/, "@")}`
    : `${PYPI_URL}/pypi/${encodeURIComponent(name)}/json`;
}

/** One conditional GET (If-None-Match / If-Modified-Since from the last read). Never throws. */
export async function fetchPackage(
  ref: Pick<PackageRef, "type" | "name">,
  prev: Pick<PackageState, "etag" | "lastModified" | "parsed"> | undefined,
  today: string,
  opts: { fetch?: typeof fetch; userAgent: string; timeoutMs?: number },
): Promise<FetchResult> {
  const headers: Record<string, string> = { "user-agent": opts.userAgent, accept: "application/json" };
  // Only conditional when we still hold the parsed facts the 304 would confirm.
  if (prev?.parsed && prev.etag) headers["if-none-match"] = prev.etag;
  if (prev?.parsed && prev.lastModified) headers["if-modified-since"] = prev.lastModified;
  try {
    const res = await (opts.fetch ?? fetch)(packageApiUrl(ref.type, ref.name), { headers, signal: AbortSignal.timeout(opts.timeoutMs ?? 30_000) });
    if (res.status === 304) return { kind: "not_modified" };
    if (res.status === 404 || res.status === 410) return { kind: "not_found" };
    if (res.status === 429 || res.status === 503) {
      const ra = Number(res.headers.get("retry-after"));
      return { kind: "rate_limited", retryAfterS: Number.isFinite(ra) && ra > 0 ? Math.min(ra, 120) : 30 };
    }
    if (!res.ok) return { kind: "error", detail: `HTTP ${res.status}` };
    const len = Number(res.headers.get("content-length"));
    if (len > MAX_BODY_BYTES) { await res.body?.cancel(); return { kind: "error", detail: `response too large (${len} bytes)` }; }
    const text = await res.text();
    if (text.length > MAX_BODY_BYTES) return { kind: "error", detail: "response too large" };
    const doc = JSON.parse(text);
    const parsed = ref.type === "npm" ? parseNpm(doc, today) : parsePypi(doc, today);
    return {
      kind: "ok",
      parsed,
      ...(res.headers.get("etag") ? { etag: res.headers.get("etag")! } : {}),
      ...(res.headers.get("last-modified") ? { lastModified: res.headers.get("last-modified")! } : {}),
    };
  } catch (err) {
    const e = err as Error;
    return { kind: "error", detail: e?.name === "TimeoutError" ? "timeout" : e instanceof SyntaxError ? "invalid JSON" : clip(String(e?.message ?? err), 120) };
  }
}

// ---------------------------------------------------------------------------
// State (drift-data packages/state.json.gz) and the daily update
// ---------------------------------------------------------------------------

export interface PackageState {
  key: string;
  type: PackageRegistry;
  name: string;
  etag?: string;
  lastModified?: string;
  status: "ok" | "not_found" | "error" | "pending";
  statusDetail?: string;
  parsed?: Parsed;
  /** Last successful read (200 or 304). */
  lastRead: string | null;
  lastChecked: string | null;
  trackedSince: string;
  ownerChanges: OwnerChange[];
}
export interface PackagesState { version: 1; run: string | null; packages: Record<string, PackageState> }

export const emptyState = (): PackagesState => ({ version: 1, run: null, packages: {} });

function diffList(a: string[], b: string[]) {
  const A = new Set(a), B = new Set(b);
  return { added: b.filter((x) => !A.has(x)), removed: a.filter((x) => !B.has(x)) };
}

/** Owner / publisher changes between two successful reads. */
export function ownerChanges(prev: Parsed, cur: Parsed, seen: string, previous: string): OwnerChange[] {
  const out: OwnerChange[] = [];
  const m = diffList(prev.maintainers, cur.maintainers);
  // A read that returns no maintainers at all (e.g. an unpublished npm package) is not an owner change.
  if ((m.added.length || m.removed.length) && cur.maintainers.length && prev.maintainers.length) {
    out.push({ seen, previous, field: "maintainers", ...(m.added.length ? { added: m.added } : {}), ...(m.removed.length ? { removed: m.removed } : {}) });
  }
  if ((prev.publishedBy ?? null) !== (cur.publishedBy ?? null) && cur.publishedBy && prev.publishedBy) {
    out.push({ seen, previous, field: "publishedBy", from: prev.publishedBy, to: cur.publishedBy });
  }
  if ((prev.organization ?? null) !== (cur.organization ?? null) && (prev.organization !== undefined || cur.organization !== undefined)) {
    out.push({ seen, previous, field: "organization", from: prev.organization ?? null, to: cur.organization ?? null });
  }
  return out;
}

/** Fold one fetch result into a package's state (returns a new object). */
export function applyResult(st: PackageState, r: FetchResult, today: string): PackageState {
  const s: PackageState = { ...st, lastChecked: today };
  switch (r.kind) {
    case "ok": {
      const changes = st.parsed && st.lastRead ? ownerChanges(st.parsed, r.parsed, today, st.lastRead) : [];
      const gone = !r.parsed.versionCount && !!r.parsed.note;
      return {
        ...s,
        status: gone ? "not_found" : "ok",
        ...(gone ? { statusDetail: r.parsed.note } : { statusDetail: undefined }),
        parsed: r.parsed,
        etag: r.etag,
        lastModified: r.lastModified,
        lastRead: today,
        ownerChanges: [...st.ownerChanges, ...changes].slice(-MAX_OWNER_CHANGES),
      };
    }
    case "not_modified":
      // Only sent conditionally when parsed facts exist, so a 304 confirms them.
      return { ...s, status: st.parsed && !st.parsed.versionCount && st.parsed.note ? "not_found" : "ok", statusDetail: st.parsed?.note && !st.parsed.versionCount ? st.parsed.note : undefined, lastRead: today };
    case "not_found":
      return { ...s, status: "not_found", statusDetail: "HTTP 404", etag: undefined, lastModified: undefined };
    case "rate_limited":
      return { ...s, status: st.parsed ? st.status : "error", statusDetail: "rate limited, retried next run" };
    case "error":
      // Keep the last good facts; only the status / detail say the latest try failed.
      return { ...s, status: st.parsed ? st.status : "error", statusDetail: r.detail };
  }
}

/** State entries for today's refs (new ones pending), dropping packages no registry entry lists any more. */
export function syncState(state: PackagesState, refs: PackageRef[], today: string): PackagesState {
  const packages: Record<string, PackageState> = {};
  for (const r of refs) {
    packages[r.key] = state.packages[r.key] ?? { key: r.key, type: r.type, name: r.name, status: "pending", lastRead: null, lastChecked: null, trackedSince: today, ownerChanges: [] };
  }
  return { ...state, packages };
}

/** Refresh order: never checked first, then least recently checked (ties by key), so an unfinished run resumes. */
export function refreshOrder(state: PackagesState): PackageState[] {
  return Object.values(state.packages).sort((a, b) => (a.lastChecked ?? "").localeCompare(b.lastChecked ?? "") || a.key.localeCompare(b.key));
}

// ---------------------------------------------------------------------------
// Published files
// ---------------------------------------------------------------------------

const RUN_HINT: Record<string, (n: string) => string> = {
  npx: (n) => `npx -y ${n}`,
  bunx: (n) => `bunx ${n}`,
  uvx: (n) => `uvx ${n}`,
  pipx: (n) => `pipx run ${n}`,
};

export function commands(ref: Pick<PackageRef, "type" | "name" | "runtimeHint">): { install: string; run: string } {
  const hint = ref.runtimeHint?.toLowerCase();
  if (ref.type === "npm") return { install: `npm install ${ref.name}`, run: (hint && (hint === "npx" || hint === "bunx") ? RUN_HINT[hint] : RUN_HINT.npx)(ref.name) };
  return { install: `pip install ${ref.name}`, run: (hint && (hint === "uvx" || hint === "pipx") ? RUN_HINT[hint] : RUN_HINT.uvx)(ref.name) };
}

export function packageFacts(ref: PackageRef, st: PackageState, asOf: string): PackageFacts {
  const p = st.parsed;
  const repo = ref.registryRepo
    ? { url: ref.registryRepo, source: "mcp-registry" as const }
    : p?.repo ? { url: p.repo, source: ref.type } : null;
  const status: PackageFacts["status"] = st.status === "pending" ? "error" : st.status;
  return {
    registryType: ref.type,
    name: ref.name,
    registryIds: ref.registryIds,
    ...(ref.registryVersion ? { registryVersion: ref.registryVersion } : {}),
    status,
    ...(st.status === "pending" ? { statusDetail: "not read yet" } : st.statusDetail ? { statusDetail: st.statusDetail } : {}),
    latestVersion: p?.latestVersion ?? null,
    latestPublished: p?.latestPublished ?? null,
    firstPublished: p?.firstPublished ?? null,
    versionCount: p ? p.versionCount : null,
    releases90d: p ? releasesWithin(p.recent, asOf, CADENCE_DAYS) : null,
    maintainers: p?.maintainers ?? [],
    ...(ref.type === "npm" ? { publishedBy: p?.publishedBy ?? null, trustedPublisher: !!p?.trustedPublisher } : { organization: p?.organization ?? null }),
    ...(p?.deprecated ? { deprecated: p.deprecated } : {}),
    ownerChanges: st.ownerChanges,
    ...commands(ref),
    repository: repo,
    packageUrl: packagePageUrl(ref.type, ref.name),
    lastRead: st.lastRead,
    lastChecked: st.lastChecked,
    trackedSince: st.trackedSince,
    asOf,
  };
}

export function buildPackageFiles(
  refs: PackageRef[],
  state: PackagesState,
  run: string,
  servers: number,
  generated = new Date().toISOString(),
  partCount = PACKAGE_PARTS,
  nameCount = PACKAGE_NAME_PARTS,
): { manifest: PackagesManifest; parts: PackagesPart[]; names: PackageNamesPart[]; all: PackageFacts[] } {
  const asOf = run.slice(0, 10);
  const parts: PackagesPart[] = Array.from({ length: partCount }, (_, part) => ({ part, latestRun: run, servers: {} }));
  const names: PackageNamesPart[] = Array.from({ length: nameCount }, (_, part) => ({ part, rows: [] }));
  const all: PackageFacts[] = [];
  const counts = { registryServers: servers, packages: refs.length, npm: 0, pypi: 0, ok: 0, notFound: 0, error: 0, neverRead: 0 };
  for (const ref of refs) {
    const st = state.packages[ref.key];
    if (!st) continue;
    const f = packageFacts(ref, st, asOf);
    all.push(f);
    counts[ref.type]++;
    if (f.status === "ok") counts.ok++; else if (f.status === "not_found") counts.notFound++; else counts.error++;
    if (!st.lastRead) counts.neverRead++;
    for (const id of ref.registryIds) (parts[registryIdPart(id, partCount)].servers[id] ??= []).push(f);
    names[nameKeyPart(ref.name, nameCount)].rows.push([ref.type, ref.name, ref.registryIds]);
  }
  for (const n of names) n.rows.sort((a, b) => nameKey(a[1]).localeCompare(nameKey(b[1])) || a[0].localeCompare(b[0]));
  return {
    manifest: {
      generated,
      latestRun: run,
      methodUrl: PACKAGES_METHOD_URL,
      sources: PACKAGE_SOURCES,
      cadenceDays: CADENCE_DAYS,
      counts,
      parts: { count: partCount, path: "packages/part-{n}.json" },
      names: { count: nameCount, path: "packages/names-{n}.json" },
    },
    parts,
    names,
    all,
  };
}
