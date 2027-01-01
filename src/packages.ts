// npm / PyPI package profiles for official MCP Registry servers that ship packages (check_mcp_server, site pages).
// Pure data + matching + formatting, no Workers APIs, so it is shared by the Worker and the audit builder
// (audit/src/packages.ts, audit/scripts/packages.ts).
//
// Published by .github/workflows/packages.yml to the drift-data branch, next to servers.json:
//   latest/packages.json                 manifest (PackagesManifest): counts, sources, part layout
//   latest/packages/part-NNN.json        PackagesPart: registryId -> PackageFacts[], by registryIdPart(registryId)
//   latest/packages/names-NN.json        PackageNamesPart: package name -> [registryType, name, registryIds], by nameKeyPart()
// Facts only, as reported by the official MCP Registry and by npm / PyPI. No scores, ratings or judgements.

import { fnv1a } from "./servers";

export type PackageRegistry = "npm" | "pypi";

export const MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io";
export const NPM_REGISTRY_URL = "https://registry.npmjs.org";
export const PYPI_URL = "https://pypi.org";
export const PACKAGE_SOURCES = [
  { name: "Official MCP Registry", url: MCP_REGISTRY_URL },
  { name: "npm registry", url: NPM_REGISTRY_URL },
  { name: "PyPI JSON API", url: PYPI_URL },
];
export const PACKAGES_METHOD_URL = "https://frontierbuilder.ai/mcp/servers/#packages";
export const CADENCE_DAYS = 90;
export const PACKAGE_PARTS = 64;
export const PACKAGE_NAME_PARTS = 16;
/** Owner / publisher changes kept per package (newest last). */
export const MAX_OWNER_CHANGES = 10;

export interface OwnerChange {
  /** Run date the change was first seen (YYYY-MM-DD). */
  seen: string;
  /** Date of the previous successful read, i.e. the change happened between `previous` and `seen`. */
  previous: string;
  /** maintainers (npm maintainers / PyPI ownership roles), publishedBy (npm: account that published the latest version), organization (PyPI). */
  field: "maintainers" | "publishedBy" | "organization";
  added?: string[];
  removed?: string[];
  from?: string | null;
  to?: string | null;
}

export interface PackageFacts {
  registryType: PackageRegistry;
  /** Package name as published (npm name, or PyPI project name). */
  name: string;
  /** Official MCP Registry server names (latest, not deleted) that list this package. */
  registryIds: string[];
  /** Version of the package named in the MCP Registry entry (first registry ID that names one). */
  registryVersion?: string;
  /** "ok": read from npm / PyPI. "not_found": HTTP 404 there. "error": could not be read on the last try. */
  status: "ok" | "not_found" | "error";
  statusDetail?: string;
  /** Latest version (npm dist-tags.latest, PyPI info.version) and its publish date (ISO 8601). */
  latestVersion: string | null;
  latestPublished: string | null;
  firstPublished: string | null;
  versionCount: number | null;
  /** Versions first published in the CADENCE_DAYS days up to `asOf`. */
  releases90d: number | null;
  /** npm maintainers (usernames only) or PyPI ownership roles ("user (Owner)"); sorted. */
  maintainers: string[];
  /** npm only: account that published the latest version (e.g. "GitHub Actions" for trusted publishing). */
  publishedBy?: string | null;
  /** npm only: the latest version was published through a trusted publisher (OIDC). */
  trustedPublisher?: boolean;
  /** PyPI only: owning organization, if any. */
  organization?: string | null;
  /** npm only: deprecation message of the latest version (clipped). */
  deprecated?: string;
  /** Owner / publisher changes seen between our reads (at most MAX_OWNER_CHANGES, newest last). */
  ownerChanges: OwnerChange[];
  /** Commands derived from the package entry (not run by us). */
  install: string;
  run: string;
  repository: { url: string; source: "mcp-registry" | "npm" | "pypi" } | null;
  packageUrl: string;
  /** Date of our last successful read from npm / PyPI (a 304 Not Modified counts), null if never. */
  lastRead: string | null;
  /** Date of our last try, whatever the outcome. */
  lastChecked: string | null;
  trackedSince: string;
  /** Date releases90d was counted up to. */
  asOf: string;
}

export interface PackagesManifest {
  generated: string;
  latestRun: string;
  methodUrl: string;
  sources: { name: string; url: string }[];
  cadenceDays: number;
  counts: { registryServers: number; packages: number; npm: number; pypi: number; ok: number; notFound: number; error: number; neverRead: number };
  /** registryId -> packages, in `count` files (`path`, {n} = 3-digit registryIdPart). */
  parts: { count: number; path: string };
  /** package name -> registry IDs, in `count` files (`path`, {n} = 2-digit nameKeyPart). */
  names: { count: number; path: string };
}
export interface PackagesPart { part: number; latestRun: string; servers: Record<string, PackageFacts[]> }
export interface PackageNamesPart { part: number; rows: [PackageRegistry, string, string[]][] }

/** PEP 503 normalised PyPI project name. */
export const pypiNormalize = (n: string) => n.trim().toLowerCase().replace(/[-_.]+/g, "-");
/** State / dedupe key: "npm:<name>" or "pypi:<normalised name>". */
export const packageKey = (type: PackageRegistry, name: string) => `${type}:${type === "pypi" ? pypiNormalize(name) : name.trim()}`;
/** Name-table key: lowercase, runs of - _ . folded (same for both registries, so one lookup serves a bare name). */
export const nameKey = (name: string) => pypiNormalize(name);
export const registryIdPart = (registryId: string, count = PACKAGE_PARTS) => fnv1a(registryId.trim().toLowerCase()) % count;
export const nameKeyPart = (name: string, count = PACKAGE_NAME_PARTS) => fnv1a(nameKey(name)) % count;
export const packagePartPath = (path: string, n: number, width = 3) => path.replace("{n}", String(n).padStart(width, "0"));

export function packagePageUrl(type: PackageRegistry, name: string): string {
  return type === "npm" ? `https://www.npmjs.com/package/${name}` : `https://pypi.org/project/${pypiNormalize(name)}/`;
}

/** Releases published in the `days` days up to and including `asOf` (dates YYYY-MM-DD or ISO). */
export function releasesWithin(dates: string[], asOf: string, days = CADENCE_DAYS): number {
  const end = Date.parse(`${asOf.slice(0, 10)}T23:59:59.999Z`);
  const start = end - days * 86_400_000;
  return dates.filter((d) => { const t = Date.parse(d); return t > start && t <= end; }).length;
}

const SAFE_PATH = (p: unknown): p is string => typeof p === "string" && p.includes("{n}") && !/^[a-z]+:|^\/|\.\./i.test(p);

export function cleanManifest(raw: unknown): PackagesManifest | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, any>;
  const okLayout = (l: any, max: number) => l && Number.isInteger(l.count) && l.count > 0 && l.count <= max && SAFE_PATH(l.path);
  if (!okLayout(o.parts, 4096) || !okLayout(o.names, 256) || typeof o.latestRun !== "string") return null;
  return {
    generated: String(o.generated ?? ""),
    latestRun: o.latestRun,
    methodUrl: typeof o.methodUrl === "string" ? o.methodUrl : PACKAGES_METHOD_URL,
    sources: PACKAGE_SOURCES,
    cadenceDays: Number(o.cadenceDays) || CADENCE_DAYS,
    counts: o.counts && typeof o.counts === "object" ? o.counts : { registryServers: 0, packages: 0, npm: 0, pypi: 0, ok: 0, notFound: 0, error: 0, neverRead: 0 },
    parts: { count: o.parts.count, path: o.parts.path },
    names: { count: o.names.count, path: o.names.path },
  };
}

export const validPackage = (p: unknown): p is PackageFacts =>
  !!p && typeof p === "object" && ((p as PackageFacts).registryType === "npm" || (p as PackageFacts).registryType === "pypi") &&
  typeof (p as PackageFacts).name === "string" && Array.isArray((p as PackageFacts).registryIds) && Array.isArray((p as PackageFacts).maintainers) &&
  Array.isArray((p as PackageFacts).ownerChanges);

/** Registry IDs and package names worth looking up for a query (beyond the matched server's registry ID). */
export function packageQueryKeys(query: string): { registryId: string | null; name: string | null } {
  const q = query.trim();
  if (!q || /:\/\//.test(q) || /\s/.test(q) || q.length > 214) return { registryId: null, name: null };
  // Registry names are "<reverse-dns namespace>/<name>", e.g. io.github.org/repo.
  const registryId = /^[a-z0-9-]+(\.[a-z0-9-]+)+\/[\w.-]+$/i.test(q) ? q : null;
  // npm: optional @scope/, then a name; PyPI: letters, digits, - _ .
  const name = /^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(q) ? q : null;
  return { registryId, name };
}

// ---------------------------------------------------------------------------
// Text (appended to the check_mcp_server reply)
// ---------------------------------------------------------------------------

const d10 = (s: string | null | undefined) => (s ? s.slice(0, 10) : "unknown");
const LABEL: Record<PackageRegistry, string> = { npm: "npm", pypi: "PyPI" };

export function ownerChangeText(c: OwnerChange): string {
  const when = `seen ${c.seen} (previous read ${c.previous})`;
  if (c.field === "maintainers") {
    const parts = [c.added?.length ? `added ${c.added.join(", ")}` : "", c.removed?.length ? `removed ${c.removed.join(", ")}` : ""].filter(Boolean);
    return `maintainers ${parts.join("; ")}, ${when}`;
  }
  const label = c.field === "publishedBy" ? "publisher of the latest version" : "organization";
  return `${label} ${c.from ?? "none"} -> ${c.to ?? "none"}, ${when}`;
}

export function formatPackage(p: PackageFacts): string {
  const L: string[] = [`- ${LABEL[p.registryType]} ${p.name} <${p.packageUrl}>`];
  if (p.status === "not_found") L.push(`  Not found on ${LABEL[p.registryType]} (HTTP 404) on ${d10(p.lastChecked)}.`);
  else if (p.status === "error" && !p.lastRead) L.push(`  Could not be read from ${LABEL[p.registryType]} yet${p.statusDetail ? ` (${p.statusDetail})` : ""}.`);
  if (p.latestVersion) {
    L.push(`  Latest version ${p.latestVersion}, published ${d10(p.latestPublished)}${p.registryVersion && p.registryVersion !== p.latestVersion ? ` (the MCP Registry entry names ${p.registryVersion})` : ""}.`);
    L.push(`  Releases in the ${CADENCE_DAYS} days to ${p.asOf}: ${p.releases90d ?? "unknown"}; ${p.versionCount ?? "?"} versions since ${d10(p.firstPublished)}.`);
  }
  if (p.deprecated) L.push(`  Latest version is marked deprecated on npm: "${p.deprecated}"`);
  if (p.maintainers.length) L.push(`  ${p.registryType === "npm" ? "Maintainers" : "Owners / maintainers"}: ${p.maintainers.slice(0, 10).join(", ")}${p.maintainers.length > 10 ? ` and ${p.maintainers.length - 10} more` : ""}.`);
  if (p.publishedBy) L.push(`  Latest version published by ${p.publishedBy}${p.trustedPublisher ? " (trusted publishing)" : ""}.`);
  if (p.organization) L.push(`  PyPI organization: ${p.organization}.`);
  if (p.ownerChanges.length) L.push(`  Owner / publisher changes seen between our reads: ${p.ownerChanges.slice(-3).map(ownerChangeText).join("; ")}.`);
  else if (p.lastRead && p.lastRead !== p.trackedSince) L.push(`  No owner / publisher change seen since ${p.trackedSince}.`);
  L.push(`  Install: ${p.install} (run: ${p.run}).`);
  if (p.repository) L.push(`  Repository: ${p.repository.url} (from ${p.repository.source === "mcp-registry" ? "the MCP Registry entry" : LABEL[p.repository.source]}).`);
  if (p.registryIds.length) L.push(`  Listed in the official MCP Registry as: ${p.registryIds.slice(0, 5).join(", ")}${p.registryIds.length > 5 ? ` and ${p.registryIds.length - 5} more` : ""}.`);
  return L.join("\n");
}

export function formatPackages(list: PackageFacts[], m: PackagesManifest | null): string {
  if (!list.length) return "";
  return [
    `Packages (npm / PyPI), as reported by the official MCP Registry and npm / PyPI${m ? ` (read ${m.latestRun})` : ""}. Facts only, not a rating:`,
    ...list.map(formatPackage),
  ].join("\n");
}
