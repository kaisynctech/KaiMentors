import assert from "node:assert/strict";
import test from "node:test";
import {
  isStudentProjectFilePath,
  projectFileDisplayName,
  projectFileKind,
  safeProjectFileName,
} from "../lib/project-submissions.ts";

const ksi = "f5184d50-5d96-42b6-91ca-4ccfa0c91afa";
const other = "c2818620-067e-4d4a-9296-41e616215b4e";
const me = "11111111-1111-4111-8111-111111111111";
const someoneElse = "22222222-2222-4222-8222-222222222222";

test("a student can only attach files from their own folder in this academy", () => {
  assert.equal(isStudentProjectFilePath(ksi, me, `${ksi}/${me}/abc-plan.pdf`), true);
  assert.equal(isStudentProjectFilePath(ksi, me, `${other}/${me}/abc-plan.pdf`), false);
  assert.equal(isStudentProjectFilePath(ksi, me, `${ksi}/${someoneElse}/abc-plan.pdf`), false);
  assert.equal(isStudentProjectFilePath(ksi, me, `${ksi}/${me}/../${someoneElse}/x.pdf`), false);
  assert.equal(isStudentProjectFilePath(ksi, me, `${ksi}/${me}/`), false);
  assert.equal(isStudentProjectFilePath(ksi, me, null), false);
});

test("file names are cleaned and shown without the random prefix", () => {
  assert.equal(safeProjectFileName("My Gold Plan (final).PDF", "pdf"), "My-Gold-Plan-final.pdf");
  assert.equal(safeProjectFileName("???.png", "png"), "file.png");
  assert.equal(
    projectFileDisplayName(`${ksi}/${me}/0f8fad5b-d9cb-469f-a165-70867728950e-My-Gold-Plan.pdf`),
    "My-Gold-Plan.pdf",
  );
  assert.equal(projectFileKind("a/b/chart.PNG"), "image");
  assert.equal(projectFileKind("a/b/walkthrough.mov"), "video");
  assert.equal(projectFileKind("a/b/journal.xlsx"), "file");
});
