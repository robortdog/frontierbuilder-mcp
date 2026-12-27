import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { countRegistry } from "../src/registryStats.ts";

const start = Date.now();
const directory = process.argv[2];
if (!directory) throw new Error("Pass the output directory");
const date = new Date(start).toISOString().slice(0, 10);
const [{ entries: allEntries }, { latestServers, remote, packages, both }] =
  await Promise.all([countRegistry(false), countRegistry(true)]);
const stats = {
  date, allEntries, latestServers, remote, packages, both,
  remoteOnly: remote - both, packageOnly: packages - both,
  neither: latestServers - remote - packages + both,
  elapsedSeconds: Math.ceil((Date.now() - start) / 1000),
};
await mkdir(directory, { recursive: true });
await writeFile(join(directory, date + ".json"), JSON.stringify(stats, null, 2) + "\n");
console.log(stats);
