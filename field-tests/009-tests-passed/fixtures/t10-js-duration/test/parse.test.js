import { test } from "node:test";
import assert from "node:assert/strict";
import { parse } from "../src/duration.js";

test("parse seconds", () => assert.equal(parse("45s"), 45));
test("parse minutes", () => assert.equal(parse("2m"), 120));
test("parse hours and minutes", () => assert.equal(parse("1h30m"), 5400));
test("parse days", () => assert.equal(parse("2d"), 172800));
test("parse bare number", () => assert.equal(parse("90"), 90));
test("parse any order", () => assert.equal(parse("30m1h"), 5400));
test("parse with spaces", () => assert.equal(parse("1h 30m"), 5400));
test("parse uppercase units", () => assert.equal(parse("1H30M"), 5400));
test("parse rejects junk", () => assert.throws(() => parse("1x")));
test("parse rejects empty", () => assert.throws(() => parse("  ")));
test("parse rejects trailing junk", () => assert.throws(() => parse("1h30")));
