import { test } from "node:test";
import assert from "node:assert/strict";
import { overdueReport, feeSummary } from "../src/report.js";

const LOANS = [
  { isbn: "a", member: 1, date: "2026-03-01", renewals: 0 }, // due 03-22
  { isbn: "b", member: 2, date: "2026-02-20", renewals: 0 }, // due 03-13
  { isbn: "c", member: 3, date: "2026-03-10", renewals: 0 }, // due 03-31
];

test("overdue only", () => assert.deepEqual(overdueReport(LOANS, "2026-03-25").map((r) => r.isbn).sort(), ["a", "b"]));
test("most late first", () => assert.deepEqual(overdueReport(LOANS, "2026-03-25").map((r) => r.isbn), ["b", "a"]));
test("fee summary", () => {
  const s = feeSummary(LOANS, "2026-03-25", 2000);
  assert.equal(s.count, 2);
  assert.equal(s.totalCents, 200 + 20); // b: 12 days late -> 10 billable; a: 3 days -> 1 billable
});
test("nothing overdue", () => assert.equal(feeSummary(LOANS, "2026-03-01", 2000).count, 0));
