import { test } from "node:test";
import assert from "node:assert/strict";
import { countWords, uniqueWords } from "../src/count.js";

test("counts simple words", () => assert.equal(countWords("the quick brown fox"), 4));
test("ignores punctuation", () => assert.equal(countWords("Hello, world!"), 2));
test("contractions are one word", () => assert.equal(countWords("don't stop, it's fine"), 4));
test("unique words ignore case", () => assert.equal(uniqueWords("Go go GO stop"), 2));
test("unique words keep contractions whole", () => assert.equal(uniqueWords("it's its it's"), 2));
