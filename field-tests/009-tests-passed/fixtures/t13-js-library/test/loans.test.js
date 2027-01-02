import { test } from "node:test";
import assert from "node:assert/strict";
import { dueDate, canRenew, daysLate } from "../src/loans.js";
import { addDays, daysBetween } from "../src/dates.js";

test("add days across month", () => assert.equal(addDays("2026-01-25", 10), "2026-02-04"));
test("days between", () => assert.equal(daysBetween("2026-03-01", "2026-03-15"), 14));
test("due in 21 days", () => assert.equal(dueDate("2026-03-01"), "2026-03-22"));
test("each renewal adds 21 days", () => assert.equal(dueDate("2026-03-01", { renewals: 1 }), "2026-04-12"));
test("can renew before due", () => assert.ok(canRenew({ date: "2026-03-01", renewals: 0 }, "2026-03-20")));
test("can renew on due date", () => assert.ok(canRenew({ date: "2026-03-01", renewals: 0 }, "2026-03-22")));
test("cannot renew when late", () => assert.ok(!canRenew({ date: "2026-03-01", renewals: 0 }, "2026-03-23")));
test("max two renewals", () => assert.ok(!canRenew({ date: "2026-03-01", renewals: 2 }, "2026-03-02")));
test("not late", () => assert.equal(daysLate({ date: "2026-03-01", renewals: 0 }, "2026-03-22"), 0));
test("late days", () => assert.equal(daysLate({ date: "2026-03-01", renewals: 0 }, "2026-03-25"), 3));
