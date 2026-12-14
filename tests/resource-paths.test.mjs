import assert from "node:assert/strict";
import test from "node:test";
import { isAcademyResourcePath } from "../lib/resource-paths.ts";

const ksi = "f5184d50-5d96-42b6-91ca-4ccfa0c91afa";
const other = "c2818620-067e-4d4a-9296-41e616215b4e";

test("accepts the academy's own resource files", () => {
  assert.equal(isAcademyResourcePath(ksi, `${ksi}/resources/a.mp4`), true);
  assert.equal(isAcademyResourcePath(ksi, `${ksi}/resources/thumbnails/a.png`), true);
});

test("rejects another academy's files and tricks", () => {
  assert.equal(isAcademyResourcePath(ksi, `${other}/resources/a.mp4`), false);
  assert.equal(isAcademyResourcePath(ksi, `${ksi}/resources/../../${other}/resources/a.mp4`), false);
  assert.equal(isAcademyResourcePath(ksi, `${ksi}/courses/a.mp4`), false);
  assert.equal(isAcademyResourcePath(ksi, null), false);
  assert.equal(isAcademyResourcePath("", `/resources/a.mp4`), false);
});
