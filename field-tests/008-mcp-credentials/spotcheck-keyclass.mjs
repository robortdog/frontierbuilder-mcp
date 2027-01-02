import { loadRegistry, credName, keyClass, FULL, SCOPED } from "./lib.mjs";
const reg = loadRegistry();
let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const rows = { full_access: [], scoped: [], api_key_unspecified: [] };
for (const e of reg.latest) { const s = e.server; const xs = [];
  for (const r of s.remotes ?? []) for (const h of r.headers ?? []) if (h.isSecret || credName(h.name)) xs.push([h.name, h.description].join(" "));
  for (const p of s.packages ?? []) for (const v of p.environmentVariables ?? []) if (v.isSecret || credName(v.name)) xs.push([v.name, v.description, v.placeholder].join(" "));
  if (!xs.length) continue;
  const cls = xs.map((t) => keyClass(t + " " + (s.description ?? "")));
  const best = cls.includes("full_access") ? "full_access" : cls.includes("api_key_unspecified") ? "api_key_unspecified" : "scoped";
  const txt = xs.join(" ; ") + " || " + (s.description ?? "");
  const m = (best === "full_access" ? txt.match(FULL) : best === "scoped" ? txt.match(SCOPED) : null)?.[0];
  rows[best].push(`${s.name} [${m ?? ""}] ${txt.replace(/\s+/g, " ").slice(0, 200)}`);
}
for (const k of Object.keys(rows)) { console.log("== " + k + " " + rows[k].length); const a = rows[k]; for (let i = 0; i < 15; i++) console.log(a[Math.floor(rnd() * a.length)]); }
