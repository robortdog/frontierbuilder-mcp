import { test } from "node:test";
import assert from "node:assert/strict";
import { lateFee, totalFees } from "../src/fees.js";

test("within grace", () => assert.equal(lateFee(2, 2000), 0));
test("grace days are free", () => assert.equal(lateFee(5, 2000), 60));
test("capped at replacement", () => assert.equal(lateFee(500, 1500), 1500));
test("total", () => assert.equal(totalFees([60, 0, 120]), 180));
