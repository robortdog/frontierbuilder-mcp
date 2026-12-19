// Refresh the bundled fallback snapshot from the live site: npm run snapshot
import { writeFile } from "node:fs/promises";

const url = "https://frontierbuilder.ai/data/radar.json";
const res = await fetch(url);
if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`);
const data = await res.json();
if (!Array.isArray(data)) throw new Error("radar.json is not an array");
await writeFile(new URL("../src/snapshot.json", import.meta.url), JSON.stringify(data, null, 2) + "\n");
console.log(`snapshot updated: ${data.length} records`);
