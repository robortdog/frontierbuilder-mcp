// Prints MCP call counts from Workers Analytics Engine: per day and tool,
// real vs test per day (test = requests with X-FB-Test: 1), and per coarse client name.
//
// Usage:
//   CF_ACCOUNT_ID=<account id> CF_API_TOKEN=<token with Account Analytics: Read> npm run calls [-- days]
//   (default 7 days, max 90; counts are per UTC day)
//
// Credentials are read only from env vars; never commit them.
import { dailyCountsSql, formatCounts } from "../src/counter";

async function main() {
  const accountId = process.env.CF_ACCOUNT_ID;
  const token = process.env.CF_API_TOKEN;
  if (!accountId || !token) {
    console.error("Set CF_ACCOUNT_ID and CF_API_TOKEN (API token with Account Analytics: Read).");
    process.exit(2);
  }
  const days = process.argv[2] ? Number(process.argv[2]) : 7;
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/analytics_engine/sql`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}` },
    body: dailyCountsSql(days),
  });
  const text = await res.text();
  if (!res.ok) {
    console.error(`Analytics Engine SQL API returned HTTP ${res.status}: ${text.slice(0, 500)}`);
    process.exit(1);
  }
  console.log(formatCounts(JSON.parse(text).data ?? []));
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
