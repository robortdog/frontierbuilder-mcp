// Refresh a bundled fallback snapshot from the live site:
//   npm run snapshot              -> src/snapshot.json (radar.json)
//   npm run deadlines:snapshot    -> src/deadlines-snapshot.json (deadlines.json)
//   npm run deeptests:snapshot    -> src/deeptests-snapshot.json (data/deep-tests/*.json, compacted)
import { writeFile } from "node:fs/promises";

const which = process.argv[2] ?? "radar";

if (which === "deep-tests") {
  // The site has no deep-test index file: list data/deep-tests/ on the site repo's main branch, then fetch each JSON from the site.
  const listUrl = "https://api.github.com/repos/robortdog/frontierbuilder-site/contents/data/deep-tests?ref=main";
  const listRes = await fetch(listUrl, { headers: { accept: "application/vnd.github+json", "user-agent": "frontierbuilder-mcp-snapshot" } });
  if (!listRes.ok) throw new Error(`${listUrl} -> HTTP ${listRes.status}`);
  const files = (await listRes.json()).filter((f) => f.type === "file" && /^[\w.-]+\.json$/.test(f.name)).map((f) => f.name).sort();
  // Daily registry check (data/deep-test-versions.json); optional, the Worker also reads it live.
  const versions = new Map();
  const vRes = await fetch("https://frontierbuilder.ai/data/deep-test-versions.json");
  if (vRes.ok) for (const r of (await vRes.json()).tests ?? []) versions.set(r.id, r);
  else console.log(`deep-test-versions.json -> HTTP ${vRes.status}; snapshot without version_watch`);
  const deep_tests = [];
  for (const name of files) {
    const url = `https://frontierbuilder.ai/data/deep-tests/${name}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
    const d = await res.json();
    if (!d.id || !d.title || !d.url || !d.package?.name) throw new Error(`${url}: unexpected shape`);
    // Keep what check_tool / check_mcp_server return; per-tool case tables stay on the site.
    deep_tests.push({
      id: d.id,
      title: d.title,
      url: d.url,
      md_url: d.md_url,
      date: d.date,
      ...(d.aliases ? { aliases: d.aliases } : {}),
      card: d.card,
      package: { name: d.package.name, version: d.package.version, repo: d.package.repo },
      findings: d.findings,
      other_facts: d.other_facts,
      not_tested: d.not_tested,
      ...(versions.get(d.id)?.tested_version === d.package.version
        ? (({ registry, tested_version, latest_version, newer_since, retest_pending }) => ({ version_watch: { registry, tested_version, latest_version, newer_since, retest_pending } }))(versions.get(d.id))
        : {}),
    });
  }
  if (!deep_tests.length) throw new Error("no deep tests found");
  const out = {
    description: "Compact copy of https://frontierbuilder.ai/data/deep-tests/*.json for check_tool / check_mcp_server. Regenerate with: npm run deeptests:snapshot",
    deep_tests,
  };
  await writeFile(new URL("../src/deeptests-snapshot.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
  console.log(`deep-tests snapshot updated: ${deep_tests.length} records`);
  process.exit(0);
}

const targets = {
  radar: { url: "https://frontierbuilder.ai/data/radar.json", out: "../src/snapshot.json", check: (d) => Array.isArray(d) && d.length, count: (d) => d.length },
  deadlines: {
    url: "https://frontierbuilder.ai/data/deadlines.json",
    out: "../src/deadlines-snapshot.json",
    check: (d) => d && Array.isArray(d.entries) && d.entries.length,
    count: (d) => d.entries.length,
  },
};
const t = targets[which];
if (!t) throw new Error(`unknown snapshot "${which}" (radar | deadlines | deep-tests)`);
const res = await fetch(t.url);
if (!res.ok) throw new Error(`${t.url} -> HTTP ${res.status}`);
const data = await res.json();
if (!t.check(data)) throw new Error(`${t.url}: unexpected shape`);
await writeFile(new URL(t.out, import.meta.url), JSON.stringify(data, null, 2) + "\n");
console.log(`${which} snapshot updated: ${t.count(data)} records`);
