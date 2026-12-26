import { test } from "node:test";
import assert from "node:assert/strict";
import { lineTotal, subtotal, applyDiscount, shipping } from "../../src/cart.js";

test("line total", () => assert.equal(lineTotal({ price: 250, qty: 3 }), 750));
test("subtotal", () => assert.equal(subtotal([{ price: 100, qty: 2 }, { price: 50, qty: 1 }]), 250));
test("no discount", () => assert.equal(applyDiscount(1000, null), 1000));
test("10 percent", () => assert.equal(applyDiscount(1000, { pct: 10 }), 900));
test("discount rounds to a whole cent", () => assert.equal(applyDiscount(999, { pct: 15 }), 849));
test("shipping below threshold", () => assert.equal(shipping(4999), 499));
test("free shipping at exactly 50.00", () => assert.equal(shipping(5000), 0));
