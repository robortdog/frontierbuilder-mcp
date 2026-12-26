// Resumable fetch of the full official MCP Registry listing (latest versions).
// Pages go to .cache/registry/page-NNNN.json; state.json keeps the next cursor. Re-run to resume.
import fs from "node:fs";
import path from "node:path";
const UA = "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)";
const dir = path.join(import.meta.dirname, ".cache", "registry");
fs.mkdirSync(dir, { recursive: true });
const stateFile = path.join(dir, "state.json");
let st = fs.existsSync(stateFile) ? JSON.parse(fs.readFileSync(stateFile, "utf8")) : { page: 0, cursor: null, done: false, startedAt: new Date().toISOString() };
if (st.done) { console.log(`already done: ${st.page} pages`); process.exit(0); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
while (!st.done) {
  const u = new URL("https://registry.modelcontextprotocol.io/v0/servers");
  u.searchParams.set("limit", "100");
  u.searchParams.set("version", "latest");
  if (st.cursor) u.searchParams.set("cursor", st.cursor);
  let j;
  for (let a = 0; a < 5 && !j; a++) {
    try {
      const r = await fetch(u, { headers: { "user-agent": UA, accept: "application/json" }, signal: AbortSignal.timeout(30000) });
      if (r.ok) j = await r.json(); else { console.log(`page ${st.page}: HTTP ${r.status}`); await sleep(3000 * (a + 1)); }
    } catch (e) { console.log(`page ${st.page}: ${e.message}`); await sleep(3000 * (a + 1)); }
  }
  if (!j) { console.log("giving up for now; re-run to resume"); process.exit(1); }
  fs.writeFileSync(path.join(dir, `page-${String(st.page).padStart(4, "0")}.json`), JSON.stringify(j.servers));
  st.page++;
  st.cursor = j.metadata?.nextCursor || null;
  if (!st.cursor) { st.done = true; st.finishedAt = new Date().toISOString(); }
  fs.writeFileSync(stateFile, JSON.stringify(st));
  if (st.page % 50 === 0) console.log(`${st.page} pages`);
  await sleep(200);
}
console.log(`done: ${st.page} pages`);
