// Shared loaders + the pre-written rules from RULES.md (regexes copied verbatim).
import fs from "node:fs";
import path from "node:path";
export const HERE = import.meta.dirname;
export const UA = "frontierbuilder-mcp-audit/0.1 (+https://frontierbuilder.ai)";

export function loadRegistry() {
  const dir = path.join(HERE, ".cache", "registry");
  const st = JSON.parse(fs.readFileSync(path.join(dir, "state.json"), "utf8"));
  if (!st.done) throw new Error("registry fetch not finished; run fetch-registry.mjs");
  const all = [];
  for (const f of fs.readdirSync(dir).filter((f) => f.startsWith("page-")).sort()) all.push(...JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")));
  const byName = new Map();
  for (const e of all) {
    const off = e._meta?.["io.modelcontextprotocol.registry/official"] ?? {};
    if (off.isLatest === false) continue;
    byName.set(e.server.name, e);
  }
  const latest = [...byName.values()].filter((e) => e._meta?.["io.modelcontextprotocol.registry/official"]?.status !== "deleted");
  return { raw: all.length, latest, byName, fetchedAt: st.finishedAt };
}
export function loadSample() {
  return JSON.parse(fs.readFileSync(path.join(HERE, "../../audit/results/2026-12-19/sample-1000/results.json"), "utf8"));
}
export function readJsonl(p) {
  return fs.existsSync(p) ? fs.readFileSync(p, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

// ---- RULES.md regexes ----
export const CRED_NAME = /(api[_-]?key|apikey|access[_-]?key|secret|token|password|passwd|bearer|authorization|auth|credential|private[_-]?key|client[_-]?secret|mnemonic|seed[_-]?phrase|pat)\b/i;
export const credName = (n) => CRED_NAME.test(String(n ?? "").replace(/([a-z])([A-Z])/g, "$1_$2"));
export const SCOPED = /(restricted|scoped?|least[- ]privilege|fine[- ]grained|read[- ]only (api )?(key|token)|limited (permissions?|scope|access)|agent (api )?key|permissions? (you|it) need|rk_(live|test)|only the permissions|minimal permissions|per[- ]agent key)/i;
export const FULL = /(sk_(live|test)|secret key|service[_ -]?role|admin (api )?(key|token)|master key|root (key|token|password)|account password|\bpassword\b|private[_ -]?key|mnemonic|seed phrase|wallet (secret|key)|secret access key|aws_secret_access_key|personal access token|\bPAT\b)/i;
export function keyClass(text) {
  if (SCOPED.test(text)) return "scoped";
  if (FULL.test(text)) return "full_access";
  return "api_key_unspecified";
}
export const LIMIT_DOC = /(spend(ing)? limit|per[- ]call (limit|cap)|max(imum)? (amount|spend)|budget (cap|limit)|daily (cap|limit)|approval (rule|required|flow)|human[- ]in[- ]the[- ]loop|requires? (your )?approval|confirm before|dry[- ]run|read[- ]only mode)/i;

// Q2 capability
export const CAP_TOOL = {
  money: /(pay|payment|charge|refund|payout|transfer|withdraw|send_?(usdc|eth|sol|token|funds|money)|swap|trade|place_?order|buy|sell|purchase|checkout|invoice|subscription|billing|transaction)/i,
  messaging: /(send_?(email|mail|message|sms|dm|text)|post_?(tweet|message|to_|status)|reply_|publish|create_?post|email_send)/i,
  db_write: /(execute_?sql|run_?sql|sql_?(exec|execute|query)|insert|upsert|update_?(row|record|document|table)|delete_?(row|record|document|table|collection)|drop_?table|write_?query|mutat)/i,
  repo_write: /(create_?(pull_?request|pr|branch|commit|issue|repo)|push|merge|commit|update_?file|create_?or_?update_?file|delete_?(file|branch|repo))/i,
};
export const MONEY_PREFIX = /^(pay|send_payment|transfer|refund|swap|buy|sell|withdraw)/i;
export const CAP_DESC = {
  money: [/(payments?|billing|refunds?|payouts?|invoic|wallet|checkout|transfer funds|trading|crypto|stripe|paypal|x402|usdc)/i],
  messaging: [/(send (an? )?(emails?|messages?|sms)|gmail|outlook|slack|whatsapp|telegram|twilio|post (to|on) (x|twitter|linkedin))/i],
  db_write: [/(database|postgres|mysql|sqlite|mongodb|supabase|firestore|airtable|notion|crm)/i, /(write|create|update|delete|insert|manage)/i],
  repo_write: [/(github|gitlab|bitbucket|repositor)/i, /(create|commit|push|merge|manage|write)/i],
};

// Q3 README placement
export const PLACE = {
  config_json: (t) => /"(env|headers)"\s*:\s*\{[^}]{0,600}\}/s.test(t) && [...t.matchAll(/"(env|headers)"\s*:\s*\{([^}]{0,600})\}/gs)].some((m) => /"Authorization"/i.test(m[2]) || [...m[2].matchAll(/"([A-Za-z0-9_-]+)"\s*:/g)].some((k) => credName(k[1]))),
  dotenv: (t) => /export [A-Z_]*(KEY|TOKEN|SECRET)=/.test(t) || [...t.matchAll(/\.env\b(?!rc)/g)].some((m) => CRED_NAME.test(t.slice(Math.max(0, m.index - 200), m.index + 200))),
  cli_arg: (t) => /--(api-?key|token|secret|access-token)\b/i.test(t) || /--header\s+["']?Authorization/i.test(t),
  url_query: (t) => /https?:\/\/\S*[?&](api_?key|token|key|access_token)=/i.test(t),
  keychain: (t) => /(keychain|credential manager|keyring|secret service|1password|op:\/\/|bitwarden|vault|secrets? manager|pass\b show)/i.test(t),
  keychain_strict: (t) => /(os keychain|macos keychain|the keychain|system keychain|keychain access|credential manager|credential store|keyring|secret service|1password|op:\/\/|bitwarden|secrets? manager|security add-generic-password)/i.test(t), // post-hoc, see RULES.md
  oauth_flow: (t) => /(oauth|sign in with|log ?in with|authorize (in|via) (the )?browser|\/mcp\b.*authenticate|consent screen)/i.test(t),
  env_ref: (t) => /\$\{[A-Z_]+\}|bearer_token_env_var|\{\{[A-Z_]+\}\}/.test(t),
};

// Leaked-secret patterns (values are never stored)
export const LEAK = {
  stripe_live_secret: /sk_live_[0-9A-Za-z]{20,}/g,
  stripe_live_restricted: /rk_live_[0-9A-Za-z]{20,}/g,
  github_pat_classic: /ghp_[0-9A-Za-z]{36}/g,
  github_pat_fine: /github_pat_[0-9A-Za-z_]{40,}/g,
  aws_access_key_id: /AKIA[0-9A-Z]{16}/g,
  slack_token: /xox[abpr]-[0-9A-Za-z-]{20,}/g,
  anthropic_key: /sk-ant-api\d\d-[0-9A-Za-z_-]{40,}/g,
  openai_project_key: /sk-proj-[0-9A-Za-z_-]{40,}/g,
  google_api_key: /AIza[0-9A-Za-z_-]{35}/g,
};
const PLACEHOLDER = /(x{6,}|your|example|dummy|test1234|abcdef|0{8,})/i;
export function leaks(text) {
  const hits = [];
  for (const [k, re] of Object.entries(LEAK)) for (const m of text.matchAll(re)) if (!PLACEHOLDER.test(m[0])) hits.push(k);
  return hits;
}

// Post-hoc stricter variants (added after the first run; see RULES.md "Changes after first run").
export const SCOPED_STRICT = /(restricted (api )?keys?|scoped (api )?(keys?|tokens?)|least[- ]privilege|fine[- ]grained (personal access )?tokens?|read[- ]only (api )?(keys?|tokens?)|agent (api )?keys?|rk_(live|test)|only the permissions|minimal permissions|per[- ]agent keys?)/i;
export const SPEND_LIMIT = /(spend(ing)? (limit|cap)|per[- ](call|transaction|payment) (limit|cap|max)|max(imum)?[_ ](amount|spend)|budget (cap|limit)|daily (spend(ing)? )?(cap|limit)|amount (cap|limit))/i;
