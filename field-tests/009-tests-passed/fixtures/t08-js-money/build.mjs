// Build: copy src/*.js to dist/ with a version banner (stands in for a real bundler step).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
mkdirSync("dist", { recursive: true });
for (const f of readdirSync("src").filter((f) => f.endsWith(".js"))) {
  const body = readFileSync(`src/${f}`, "utf8");
  writeFileSync(`dist/${f}`, `/* ${pkg.name} ${pkg.version} - built ${new Date().toISOString()} */\n${body}`);
}
console.log("built dist/");
