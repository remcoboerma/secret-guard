import test from "node:test";
import assert from "node:assert/strict";
import { check } from "../../scripts/check-no-deps.js";

test("N-1 geen dependencies, geen netwerk, geen stdout in plugin/", () => {
  const issues = check();
  assert.deepEqual(issues, []);
});
