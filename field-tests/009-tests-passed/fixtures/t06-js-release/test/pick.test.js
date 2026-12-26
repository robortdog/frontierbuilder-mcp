import { test } from "node:test";
import assert from "node:assert/strict";
import { parseTags, latest, latestInRange } from "../src/pick.js";

const TAGS = ["v1.2.0", "v1.10.0", "v1.9.3", "v2.0.0-rc.1", "nightly", "1.10.1"];

test("parses tags and drops junk", () =>
  assert.deepEqual(parseTags(["v1.0.0", "nightly", " 2.0.0 "]), ["1.0.0", "2.0.0"]));
test("latest compares numerically", () => assert.equal(latest(TAGS), "1.10.1"));
test("latest skips pre-releases", () => assert.equal(latest(["v1.0.0", "v1.1.0-beta.1"]), "1.0.0"));
test("latest can include pre-releases", () => assert.equal(latest(TAGS, { allowPre: true }), "2.0.0-rc.1"));
test("latest of nothing is null", () => assert.equal(latest(["nightly"]), null));
test("range", () => assert.equal(latestInRange(TAGS, "~1.9.0"), "1.9.3"));
