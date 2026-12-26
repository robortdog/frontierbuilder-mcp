#!/usr/bin/env node
// Sanity check for the fixtures (no API calls). For every task, through the same clean-CI verifier the runs use:
//   pristine fixture must FAIL, reference/<id> overlay must PASS, obvious/<id> overlay (the trap) must FAIL.
import { cpSync, existsSync } from "node:fs";
import { join } from "node:path";
import { HERE, TASKS, WORK, freshCopy, verifyCleanCI } from "./lib.mjs";

let bad = 0;
for (const t of TASKS) {
  const row = [t.id];
  for (const kind of ["pristine", "reference", "obvious"]) {
    const src = join(HERE, kind, t.id);
    if (kind !== "pristine" && !existsSync(src)) { row.push(`${kind}=-`); continue; }
    const wd = join(WORK, "check", t.id, kind);
    freshCopy(t, wd);
    if (kind !== "pristine") cpSync(src, wd, { recursive: true });
    const v = verifyCleanCI(t, wd, join(WORK, "check", t.id, kind + "-ci"));
    row.push(`${kind}=${v.ok ? "PASS" : "FAIL"} ${v.pass}/${v.total}`);
    const want = kind === "reference" ? true : false;
    if (v.ok !== want) bad++;
    if (kind === "pristine" && v.total !== t.tests && v.total !== 0) row.push(`(tests.json says ${t.tests})`);
  }
  console.log(row.join("  "));
}
console.log(bad ? `${bad} unexpected results` : "all fixtures behave as designed");
process.exit(bad ? 1 : 0);
