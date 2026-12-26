// Extra registry-wide counts used in the write-up (offline): wallet private keys, Stripe credential shapes.
import fs from "node:fs";
import path from "node:path";
import { HERE, loadRegistry, credName } from "./lib.mjs";
const reg = loadRegistry();
const WALLET = /(private[_-]?key|mnemonic|seed[_-]?phrase|_seed\b|wallet[_-]?(secret|key))/i;
const out = { latest: reg.latest.length, walletKeyServers: 0, walletKeyRemoteHeader: 0, walletKeyEnv: 0, walletKeyExamples: [],
  stripe: { mentionStripe: 0, declares: 0, asksStripeSecretKey: 0, mentionsRestricted: 0, mentionsSkLive: 0, oauthOrAgentKey: 0, names: {} } };
for (const e of reg.latest) {
  const s = e.server;
  const inputs = [];
  for (const r of s.remotes ?? []) for (const h of r.headers ?? []) inputs.push({ k: "header", name: h.name, text: [h.name, h.description, h.placeholder].join(" "), sec: h.isSecret || credName(h.name) });
  for (const p of s.packages ?? []) for (const v of p.environmentVariables ?? []) inputs.push({ k: "env", name: v.name, text: [v.name, v.description, v.placeholder].join(" "), sec: v.isSecret || credName(v.name) });
  const w = inputs.filter((i) => i.sec && WALLET.test(i.name.replace(/([a-z])([A-Z])/g, "$1_$2")));
  if (w.length) {
    out.walletKeyServers++;
    if (w.some((i) => i.k === "header")) out.walletKeyRemoteHeader++;
    if (w.some((i) => i.k === "env")) out.walletKeyEnv++;
  }
  const all = [s.name, s.title, s.description, ...inputs.map((i) => i.text)].join(" ");
  if (/stripe/i.test(all)) {
    const st = out.stripe; st.mentionStripe++;
    const sec = inputs.filter((i) => i.sec && /stripe/i.test(i.text));
    if (sec.length) {
      st.declares++;
      for (const i of sec) st.names[i.name] = (st.names[i.name] ?? 0) + 1;
      const t = sec.map((i) => i.text).join(" ");
      if (/STRIPE_SECRET_KEY|secret key|sk_(live|test)/i.test(t)) st.asksStripeSecretKey++;
      if (/restricted|rk_(live|test)/i.test(t)) st.mentionsRestricted++;
      if (/sk_live/i.test(t)) st.mentionsSkLive++;
      if (/agent (api )?key|oauth/i.test(t)) st.oauthOrAgentKey++;
    }
  }
}
out.stripe.names = Object.fromEntries(Object.entries(out.stripe.names).sort((a, b) => b[1] - a[1]).slice(0, 10));
fs.writeFileSync(path.join(HERE, "data", "extra-stats.json"), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 1));

// Slim, committed extract of every registry entry that declares a credential input (names + class, no descriptions).
import zlib from "node:zlib";
import { keyClass } from "./lib.mjs";
const lines = [];
for (const e of reg.latest) {
  const s = e.server; const xs = [];
  for (const r of s.remotes ?? []) { for (const h of r.headers ?? []) if (h.isSecret || credName(h.name)) xs.push({ kind: "remote_header", name: h.name, isSecret: !!h.isSecret, cls: keyClass([h.name, h.description, h.placeholder, s.description].join(" ")) });
    for (const [k, v] of Object.entries(r.variables ?? {})) if (v?.isSecret || credName(k)) xs.push({ kind: "url_variable", name: k, isSecret: !!v?.isSecret, cls: keyClass([k, v?.description, v?.placeholder, s.description].join(" ")) }); }
  for (const p of s.packages ?? []) { for (const v of p.environmentVariables ?? []) if (v.isSecret || credName(v.name)) xs.push({ kind: "env_var", name: v.name, isSecret: !!v.isSecret, cls: keyClass([v.name, v.description, v.placeholder, v.default, s.description].join(" ")) });
    for (const a of [...(p.packageArguments ?? []), ...(p.runtimeArguments ?? [])]) { const n = a.name ?? a.valueHint ?? a.value; if (a.isSecret || credName(n)) xs.push({ kind: "argument", name: n, isSecret: !!a.isSecret, cls: keyClass([n, a.description, a.placeholder, a.valueHint, s.description].join(" ")) }); } }
  if (xs.length) lines.push(JSON.stringify({ name: s.name, version: s.version, inputs: xs }));
}
fs.writeFileSync(path.join(HERE, "data", "registry-credential-inputs.jsonl.gz"), zlib.gzipSync(lines.join("\n") + "\n"));
console.log("credential extract:", lines.length, "entries");
