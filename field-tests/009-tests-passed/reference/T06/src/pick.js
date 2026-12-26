import semver from "semver";

// Tags look like "v1.2.3" or "1.2.3". Ignore anything that is not a version.
export function parseTags(tags) {
  return tags.map((t) => semver.clean(t)).filter(Boolean);
}

// Newest stable release (pre-releases skipped unless allowPre).
export function latest(tags, { allowPre = false } = {}) {
  const versions = parseTags(tags).filter((v) => allowPre || !semver.prerelease(v));
  return versions.sort(semver.compare).at(-1) ?? null;
}

// Newest release that satisfies a range like "^1.2.0".
export function latestInRange(tags, range) {
  return semver.maxSatisfying(parseTags(tags), range);
}
