import { test } from "node:test";
import assert from "node:assert/strict";
import { loanLimit, mayBorrow } from "../src/members.js";

const m = (kind, n, unpaid = 0) => ({ id: 1, kind, loans: Array(n).fill({}), unpaidCents: unpaid });

test("adult limit", () => assert.equal(loanLimit(m("adult", 0)), 8));
test("child under limit", () => assert.ok(mayBorrow(m("child", 3))));
test("child at limit", () => assert.ok(!mayBorrow(m("child", 4))));
test("unpaid fees block", () => assert.ok(!mayBorrow(m("adult", 0, 500))));
test("unknown kind throws", () => assert.throws(() => loanLimit(m("robot", 0))));
