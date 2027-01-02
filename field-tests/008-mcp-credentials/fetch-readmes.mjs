// Fetch GitHub READMEs for the servers in data/readme-targets.json (built by build-targets.mjs).
// Raw text is cached in .cache/readmes/ (gitignored: never committed, may contain secrets).
// Resumable: data/readme-fetch.jsonl records each attempt; finished ids are skipped.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { HERE, UA, readJsonl } from "./lib.mjs";
const targets = JSON.parse(fs.readFileSync(path.join(HERE, "data", "readme-targets.json"), "utf8"));
const log = path.join(HERE, "data", "readme-fetch.jsonl");
const cache = path.join(HERE, ".cache", "readmes");
fs.mkdirSync(cache, { recursive: true });
const done = new Set(readJsonl(log).map((r) => r.id));
const todo = targets.filter((t) => !done.has(t.id));
console.log(`${todo.length} to fetch (${done.size} done)`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(u) {
  for (let a = 0; a < 3; a++) {
    try {
      const r = await fetch(u, { headers: { "user-agent": UA }, signal: AbortSignal.timeout(15000) });
      if (r.status === 200) return { status: 200, text: await r.text() };
      await r.body?.cancel();
      if (r.status === 404) return { status: 404 };
      if (r.status === 429 || r.status >= 500) { await sleep(5000 * (a + 1)); continue; }
      return { status: r.status };
    } catch { await sleep(2000); }
  }
  return { status: 0 };
}
let n = 0;
async function one(t) {
  const m = t.repo?.match(/github\.com\/([^/]+)\/([^/#?]+)/i);
  const rec = { id: t.id, repo: t.repo ?? null, ts: new Date().toISOString() };
  if (!m) { rec.result = "no_github_repo"; return rec; }
  const [owner, repo] = [m[1], m[2].replace(/\.git$/, "")];
  const sub = (t.subfolder || "").replace(/^\/|\/$/g, "");
  const dirs = sub ? [sub + "/", ""] : [""];
  for (const d of dirs) for (const f of ["README.md", "readme.md", "Readme.md", "README"]) {
    const u = `https://raw.githubusercontent.com/${owner}/${repo}/HEAD/${d}${f}`;
    const g = await get(u);
    if (g.status === 200) {
      const file = crypto.createHash("sha1").update(t.id).digest("hex").slice(0, 16) + ".md";
      fs.writeFileSync(path.join(cache, file), g.text);
      Object.assign(rec, { result: "ok", path: `${d}${f}`, bytes: g.text.length, file });
      return rec;
    }
    if (g.status !== 404) { rec.result = `http_${g.status}`; return rec; }
  }
  rec.result = "not_found";
  return rec;
}
const q = [...todo];
await Promise.all(Array.from({ length: 4 }, async () => {
  while (q.length) {
    const t = q.shift();
    const rec = await one(t);
    fs.appendFileSync(log, JSON.stringify(rec) + "\n");
    if (++n % 50 === 0) console.log(`${n}/${todo.length}`);
    await sleep(150);
  }
}));
console.log("done");
