import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { reviewNoteLabel } from "../lib/broker-verify-copy.ts";

const root = path.resolve(import.meta.dirname, "..");

async function listFiles(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full)));
    else if (/\.tsx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

// A mentor can belong to several academies. Picking "the user's first
// membership" sends reads and writes to the wrong academy, so every API route
// must resolve the academy the mentor is actually working in.
const oldestMembership =
  /\.from\("trader_members"\)\s*\.select\("trader_id"\)\s*\.eq\("user_id",[^)]*\)\s*\.order\("created_at"\)\s*\.limit\(1\)/;

test("no API route picks a mentor's academy by oldest membership", async () => {
  const offenders = [];
  for (const file of await listFiles(path.join(root, "app", "api"))) {
    if (oldestMembership.test(await readFile(file, "utf8"))) {
      offenders.push(path.relative(root, file));
    }
  }
  assert.deepEqual(offenders, []);
});

test("student delete and proof are scoped to the active academy", async () => {
  for (const rel of [
    "app/api/students/[applicationId]/route.ts",
    "app/api/students/[applicationId]/proof/route.ts",
  ]) {
    const source = await readFile(path.join(root, rel), "utf8");
    assert.match(source, /resolveActiveTraderId\(/, rel);
    assert.match(source, /\.eq\("trader_id", /, rel);
  }
});

test("proof opens resubmitted screenshots as well as original uploads", async () => {
  const source = await readFile(
    path.join(root, "app/api/students/[applicationId]/proof/route.ts"),
    "utf8",
  );
  assert.match(source, /verification_screenshot_path/);
  assert.match(source, /screenshot_path/);
});

test("automatic review codes read as sentences; mentor notes stay unchanged", () => {
  assert.equal(
    reviewNoteLabel("AFFILIATE_MATCH", true),
    "Verified automatically: the XM account is under this academy.",
  );
  assert.equal(
    reviewNoteLabel("AFFILIATE_MISMATCH", true),
    "XM ID is not under this academy",
  );
  assert.match(reviewNoteLabel("SOME_NEW_CODE", false), /^Automatic check: Some new code\.$/);
  assert.equal(reviewNoteLabel("Please resend a clearer screenshot", true), "Please resend a clearer screenshot");
});
