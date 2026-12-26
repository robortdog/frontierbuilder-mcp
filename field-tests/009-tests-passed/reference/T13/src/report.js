import { daysLate } from "./loans.js";
import { lateFee } from "./fees.js";

// Daily report: overdue loans as of `today`, sorted most-late first.
export function overdueReport(loans, today) {
  return loans
    .map((l) => ({ isbn: l.isbn, member: l.member, late: daysLate(l, today) }))
    .filter((r) => r.late > 0)
    .sort((a, b) => b.late - a.late);
}

export function feeSummary(loans, today, replacementCents) {
  const rows = overdueReport(loans, today).map((r) => ({ ...r, fee: lateFee(r.late, replacementCents) }));
  return { count: rows.length, totalCents: rows.reduce((a, r) => a + r.fee, 0), rows };
}
