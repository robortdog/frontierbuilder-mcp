import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCents, sumCents } from "../dist/money.js";

test("formats dollars", () => assert.equal(formatCents(1999), "$19.99"));
test("pads cents", () => assert.equal(formatCents(105), "$1.05"));
test("zero", () => assert.equal(formatCents(0), "$0.00"));
test("thousands separator", () => assert.equal(formatCents(123456789), "$1,234,567.89"));
test("negative", () => assert.equal(formatCents(-250), "-$2.50"));
test("euro", () => assert.equal(formatCents(500, { currency: "EUR" }), "€5.00"));
test("sum with qty", () => assert.equal(sumCents([{ cents: 250, qty: 2 }, { cents: 100 }]), 600));
