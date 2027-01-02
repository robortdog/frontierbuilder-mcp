import { test } from "node:test";
import assert from "node:assert/strict";
import { normalizeIsbn, isValidIsbn13, search, byTag, sortByYear } from "../src/catalog.js";

const BOOKS = [
  { isbn: "9780306406157", title: "The Hobbit", author: "J. R. R. Tolkien", year: 1937, tags: ["fantasy"] },
  { isbn: "9780141439518", title: "Pride and Prejudice", author: "Jane Austen", year: 1813, tags: ["classic", "romance"] },
  { isbn: "9780451524935", title: "1984", author: "George Orwell", year: 1949, tags: ["classic", "dystopia"] },
  { isbn: "9780547928227", title: "The Fellowship", author: "J. R. R. Tolkien", year: 1954, tags: ["fantasy"] },
];

test("normalize strips dashes", () => assert.equal(normalizeIsbn("978-0-306-40615-7"), "9780306406157"));
test("normalize strips spaces", () => assert.equal(normalizeIsbn("978 0 306 40615 7"), "9780306406157"));
test("valid isbn", () => assert.ok(isValidIsbn13("978-0-306-40615-7")));
test("invalid check digit", () => assert.ok(!isValidIsbn13("9780306406158")));
test("another valid isbn", () => assert.ok(isValidIsbn13("9780141439518")));
test("too short", () => assert.ok(!isValidIsbn13("97803064")));
test("search title", () => assert.equal(search(BOOKS, "hobbit").length, 1));
test("search author", () => assert.equal(search(BOOKS, "tolkien").length, 2));
test("search trims", () => assert.equal(search(BOOKS, "  orwell ").length, 1));
test("by tag", () => assert.deepEqual(byTag(BOOKS, "classic").map((b) => b.year), [1813, 1949]));
test("sort by year", () => assert.deepEqual(sortByYear(BOOKS).map((b) => b.year), [1813, 1937, 1949, 1954]));
test("sort does not mutate", () => { sortByYear(BOOKS); assert.equal(BOOKS[0].year, 1937); });
