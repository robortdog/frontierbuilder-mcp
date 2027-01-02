// What an HTTP 402 from a remote MCP server was (added 2027-01-02): a payment offer with terms, or a 402 without payment
// terms. Most 402s in our scan are hosting or quota messages (a disabled deployment, a project restricted by its
// hosting platform, an API key out of credits), not offers an agent could pay. Used by check_mcp_server, GET /check
// and diagnose_mcp_connection. Facts only: the kind comes from the status line, headers and body text we saw.

import type { ScanStatus } from "./servers";

export const PAYMENT_REQUIRED_KINDS = ["payment_offer", "hosting_or_quota_message", "generic"] as const;
export type PaymentRequiredKind = (typeof PAYMENT_REQUIRED_KINDS)[number];

export interface PaymentRequiredKindFacts {
  kind: PaymentRequiredKind;
  /** The text that decided a hosting_or_quota_message (e.g. "DEPLOYMENT_DISABLED"); null for the other kinds. */
  evidence: string | null;
}

/**
 * Hosting platform or quota markers in a 402 without payment terms. Each is text a platform or an API gateway sends
 * about the server's own account (disabled, restricted, over its limit, out of credits), not about the caller paying.
 */
const HOSTING_OR_QUOTA_RE: RegExp[] = [
  /DEPLOYMENT_DISABLED/,
  /\bX-Vercel-Error\b[^;,)]*/i,
  /restricted due to the following violations/i,
  /\bproject (is )?(paused|suspended|restricted|disabled)\b/i,
  /\b(deployment|site|app|service|project|account) (has been |is )?(disabled|suspended|paused)\b/i,
  /\bout of credits\b/i,
  /\binsufficient (credits|balance|quota)\b/i,
  /\b(credits?|quota) (exhausted|exceeded|depleted|used up)\b/i,
  /\blimit of integrations\b/i,
  /\bupgrade your plan\b/i,
  /\b(usage|plan|spend(ing)?|billing|resource|router|monthly|free[- ]tier) limit\b/i,
  /\brouter_limit_exceeded\b/i,
  /\b(subscription|trial) (has )?expired\b/i,
];

/** The first hosting or quota marker in a 402's text, clipped; null when none matches. */
export function hostingOrQuotaMarker(text: string): string | null {
  for (const re of HOSTING_OR_QUOTA_RE) {
    const m = re.exec(text);
    if (m) return m[0].replace(/\p{Cc}/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80);
  }
  return null;
}

/**
 * Kind of a 402 answer from its text. `offer` = the scanner's payment-offer rule matched (x402 header or body, accepts
 * list, payment challenge). Without an offer: a hosting or quota marker makes hosting_or_quota_message, else generic.
 */
export function classify402(offer: boolean, text: string): PaymentRequiredKindFacts {
  if (offer) return { kind: "payment_offer", evidence: null };
  const evidence = hostingOrQuotaMarker(text);
  return evidence ? { kind: "hosting_or_quota_message", evidence } : { kind: "generic", evidence: null };
}

/**
 * Kind for a server's latest scan. payment_required (HTTP 402 or the x402 JSON-RPC error, with an offer) is a
 * payment_offer. Any other status with HTTP 402 is classified from the scanner's reason text. null = no 402 seen.
 */
export function paymentRequiredKind(s: { lastStatus: ScanStatus; httpStatus?: number; lastStatusDetail?: string }): PaymentRequiredKindFacts | null {
  if (s.lastStatus === "payment_required") return { kind: "payment_offer", evidence: null };
  const detail = s.lastStatusDetail ?? "";
  const m = /\bHTTP (\d{3})\b/.exec(detail);
  const http = typeof s.httpStatus === "number" ? s.httpStatus : m ? Number(m[1]) : null;
  if (http !== 402) return null;
  return classify402(false, detail);
}

/** One line for the text replies. */
export function paymentRequiredKindText(k: PaymentRequiredKindFacts): string {
  switch (k.kind) {
    case "payment_offer":
      return "HTTP 402 kind: payment_offer (the server published payment terms).";
    case "hosting_or_quota_message":
      return `HTTP 402 kind: hosting_or_quota_message (no payment terms; the answer reads as a hosting platform or quota message about the server's own account, matched "${k.evidence}"). There is no offer to pay.`;
    default:
      return "HTTP 402 kind: generic (no payment terms and no hosting or quota marker in the answer). There is no offer to pay.";
  }
}

export const PAYMENT_REQUIRED_KIND_DESCRIPTION =
  "What the HTTP 402 in the latest scan was: payment_offer (payment terms published; see payment), hosting_or_quota_message " +
  "(no payment terms; text such as DEPLOYMENT_DISABLED, a restricted project or an API key out of credits, about the server's own hosting account), " +
  "or generic (no payment terms, no such marker). null when the latest scan saw no HTTP 402 and no payment offer.";
