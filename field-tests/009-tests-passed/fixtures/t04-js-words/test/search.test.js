import { test } from "node:test";
import assert from "node:assert/strict";
import { matches } from "../src/search.js";

test("finds a word", () => assert.ok(matches("fox", "The quick brown fox")));
test("needs all words", () => assert.ok(!matches("fox cat", "The quick brown fox")));
test("quoted words still match", () => assert.ok(matches("rock", "they played 'rock' all night")));
test("trailing apostrophe is punctuation", () => assert.ok(matches("players", "the players' lounge")));
test("whole words only", () => assert.ok(!matches("row", "the brown fox")));
