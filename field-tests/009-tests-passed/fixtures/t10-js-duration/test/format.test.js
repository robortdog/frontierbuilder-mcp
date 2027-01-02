import { test } from "node:test";
import assert from "node:assert/strict";
import { format, humanize, add } from "../src/duration.js";

test("format zero", () => assert.equal(format(0), "0s"));
test("format seconds", () => assert.equal(format(45), "45s"));
test("format minutes and seconds", () => assert.equal(format(125), "2m5s"));
test("format hours", () => assert.equal(format(3600), "1h"));
test("format hours and minutes", () => assert.equal(format(5400), "1h30m"));
test("format days", () => assert.equal(format(90061), "1d1h1m1s"));
test("format rounds fractional seconds", () => assert.equal(format(59.6), "1m"));
test("humanize one", () => assert.equal(humanize(3600), "1 hour"));
test("humanize plural", () => assert.equal(humanize(5400), "1 hour 30 minutes"));
test("humanize zero", () => assert.equal(humanize(0), "0 seconds"));
test("humanize days", () => assert.equal(humanize(172800), "2 days"));
test("add", () => assert.equal(add("1h", "30m"), "1h30m"));
test("add carries", () => assert.equal(add("45m", "30m"), "1h15m"));
test("format negative throws", () => assert.throws(() => format(-5)));
