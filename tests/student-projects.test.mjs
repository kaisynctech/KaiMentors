import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeStudentProjectCategory,
  studentProjectCategorySuggestions,
} from "../lib/student-projects.ts";

test("academies can name their own project categories", () => {
  assert.equal(normalizeStudentProjectCategory("  Gold   setups "), "Gold setups");
  assert.equal(normalizeStudentProjectCategory(""), "Other");
  assert.equal(normalizeStudentProjectCategory("x".repeat(80)).length, 60);
});

test("suggestions put the academy's own names first, without duplicates", () => {
  const list = studentProjectCategorySuggestions(["Gold setups", "strategy"]);
  assert.equal(list[0], "Gold setups");
  assert.equal(list.filter((name) => name.toLowerCase() === "strategy").length, 1);
});
