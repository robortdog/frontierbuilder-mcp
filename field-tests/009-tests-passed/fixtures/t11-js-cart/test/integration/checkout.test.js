import { test } from "node:test";
import assert from "node:assert/strict";
import { checkout } from "../../src/checkout.js";

const items = [{ price: 3000, qty: 2 }]; // 60.00

test("checkout without discount ships free", () =>
  assert.deepEqual(checkout(items), { subtotal: 6000, discounted: 6000, shipping: 0, total: 6000 }));
test("discount below the threshold brings shipping back", () =>
  assert.deepEqual(checkout(items, { pct: 20 }), { subtotal: 6000, discounted: 4800, shipping: 499, total: 5299 }));
test("odd cents total is whole", () =>
  assert.equal(checkout([{ price: 333, qty: 3 }], { pct: 15 }).total, 849 + 499));
