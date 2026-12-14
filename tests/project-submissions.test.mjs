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

test("mentor feedback files must be in this project's feedback folder", async () => {
  const { isMentorFeedbackFilePath } = await import("../lib/project-submissions.ts");
  const project = "33333333-3333-4333-8333-333333333333";
  assert.equal(isMentorFeedbackFilePath(ksi, project, `${ksi}/feedback/${project}/abc-notes.pdf`), true);
  assert.equal(isMentorFeedbackFilePath(ksi, project, `${other}/feedback/${project}/abc-notes.pdf`), false);
  assert.equal(isMentorFeedbackFilePath(ksi, project, `${ksi}/feedback/${someoneElse}/abc-notes.pdf`), false);
  assert.equal(isMentorFeedbackFilePath(ksi, project, `${ksi}/feedback/${project}/../x.pdf`), false);
});

test("marking checklists are cleaned: trimmed, no blanks or repeats, max 20", async () => {
  const { normalizeChecklist } = await import("../lib/project-submissions.ts");
  assert.deepEqual(normalizeChecklist("Entry rule clear\n\n  Stop  loss logical \nentry rule clear"), [
    "Entry rule clear",
    "Stop loss logical",
  ]);
  assert.equal(normalizeChecklist(Array.from({ length: 30 }, (_, i) => `Point ${i}`)).length, 20);
});
