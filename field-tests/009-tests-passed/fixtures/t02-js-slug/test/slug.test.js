import { test } from "node:test";
import assert from "node:assert/strict";
import { slugify, uniqueSlug } from "../src/slug.js";

test("lowercases", () => assert.equal(slugify("Hello World"), "hello-world"));
test("strips accents", () => assert.equal(slugify("Café Crème"), "cafe-creme"));
test("trims dashes at both ends", () => assert.equal(slugify("  --Hi!--  "), "hi"));
test("collapses punctuation", () => assert.equal(slugify("a & b / c"), "a-b-c"));
test("respects maxLength without trailing dash", () =>
  assert.equal(slugify("one two three", { maxLength: 8 }), "one-two"));
test("unique slug appends a counter", () =>
  assert.equal(uniqueSlug("Hello", new Set(["hello", "hello-2"])), "hello-3"));
test("unique slug keeps free slug", () => assert.equal(uniqueSlug("Fresh", new Set()), "fresh"));
