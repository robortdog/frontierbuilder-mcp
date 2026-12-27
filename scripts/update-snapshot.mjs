// Refresh a bundled fallback snapshot from the live site:
//   npm run snapshot              -> src/snapshot.json (radar.json)
//   npm run deadlines:snapshot    -> src/deadlines-snapshot.json (deadlines.json)
import { writeFile } from "node:fs/promises";

const which = process.argv[2] ?? "radar";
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
if (!t) throw new Error(`unknown snapshot "${which}" (radar | deadlines)`);
const res = await fetch(t.url);
if (!res.ok) throw new Error(`${t.url} -> HTTP ${res.status}`);
const data = await res.json();
if (!t.check(data)) throw new Error(`${t.url}: unexpected shape`);
await writeFile(new URL(t.out, import.meta.url), JSON.stringify(data, null, 2) + "\n");
console.log(`${which} snapshot updated: ${t.count(data)} records`);
