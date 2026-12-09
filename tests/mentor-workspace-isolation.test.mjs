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

test("pictures awaiting review get their own label; verified ones do not", async () => {
  const { isPictureAwaitingReview, PICTURE_UPLOADED_LABEL } = await import(
    "../lib/students.ts"
  );
  assert.equal(isPictureAwaitingReview({ status: "pending", hasProof: true }), true);
  assert.equal(isPictureAwaitingReview({ status: "manual_review", hasProof: true }), true);
  assert.equal(isPictureAwaitingReview({ status: "pending", hasProof: false }), false);
  assert.equal(isPictureAwaitingReview({ status: "verified", hasProof: true }), false);
  assert.equal(
    isPictureAwaitingReview({ status: "needs_more_information", hasProof: true }),
    false,
  );
  assert.match(PICTURE_UPLOADED_LABEL, /needs verification/);
});

test("IDs read from pictures are digits only and never partial", async () => {
  const { normalizeDetectedAccountId, proofMediaTypeFromPath } = await import(
    "../lib/proof-id-format.ts"
  );
  assert.equal(normalizeDetectedAccountId("335 615-808"), "335615808");
  assert.equal(normalizeDetectedAccountId("1234"), null);
  assert.equal(normalizeDetectedAccountId("ABC12345"), null);
  assert.equal(normalizeDetectedAccountId(null), null);
  assert.equal(proofMediaTypeFromPath("a/b/resubmission/verification.JPG"), "image/jpeg");
  assert.equal(proofMediaTypeFromPath("a/b/resubmission/verification.pdf"), null);
});

test("students never see automatic-check codes as their mentor's note", async () => {
  const { mentorNoteForStudent } = await import("../lib/broker-verify-copy.ts");
  assert.equal(mentorNoteForStudent("AFFILIATE_MISMATCH"), null);
  assert.equal(mentorNoteForStudent("PROOF_RESUBMITTED"), null);
  assert.equal(mentorNoteForStudent("  "), null);
  assert.equal(
    mentorNoteForStudent("Please send a picture of your XM ID"),
    "Please send a picture of your XM ID",
  );
});

test("a picture sent after a mentor's request is accepted and requeued", async () => {
  const source = await readFile(
    path.join(root, "app/api/student/verification-screenshot/route.ts"),
    "utf8",
  );
  assert.match(source, /"needs_more_information"\]/);
  assert.match(source, /status: "pending"/);
  assert.match(source, /\.eq\("trader_id", application\.trader_id\)/);
});

test("requesting information emails the student", async () => {
  const source = await readFile(
    path.join(root, "app/api/students/review/route.ts"),
    "utf8",
  );
  assert.match(source, /sendMoreInformationRequested/);
  assert.match(source, /traderIds\.size !== 1/);
});

test("students may upload a picture after the mentor asks for more information", async () => {
  const dir = path.join(root, "supabase", "migrations");
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  let latest = "";
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), "utf8");
    if (sql.includes('CREATE POLICY "students upload resubmission verification proofs"')) {
      latest = sql;
    }
  }
  assert.match(latest, /'needs_more_information'::public\.verification_status/);
});

test("verified students with no broker ID get their own label", async () => {
  const { isVerifiedWithoutBrokerId, VERIFIED_NO_XM_ID_LABEL } = await import(
    "../lib/students.ts"
  );
  assert.equal(isVerifiedWithoutBrokerId({ status: "verified" }), true);
  assert.equal(
    isVerifiedWithoutBrokerId({ status: "verified", tradingAccountNumber: "335615808" }),
    false,
  );
  assert.equal(isVerifiedWithoutBrokerId({ status: "pending" }), false);
  assert.match(VERIFIED_NO_XM_ID_LABEL, /no XM ID/);
});

test("mentor XM checks stay inside the active academy", async () => {
  for (const rel of [
    "app/api/students/[applicationId]/xm-check/route.ts",
    "app/api/students/xm-check-all/route.ts",
  ]) {
    const source = await readFile(path.join(root, rel), "utf8");
    assert.match(source, /resolveActiveTraderId/);
    assert.match(source, /\.eq\("trader_id", traderId\)/);
  }
  const lib = await readFile(path.join(root, "lib/xm-mentor-check.ts"), "utf8");
  // Same XM adapter as the automatic student check, and duplicates are
  // looked up only inside one academy.
  assert.match(lib, /verify-broker-account\/adapters\/xm-mypartners/);
  assert.match(lib, /\.eq\("trader_id", params\.traderId\)/);
});

test("mentor XM check reads IDs saved as #391693107", async () => {
  const lib = await readFile(path.join(root, "lib/xm-mentor-check.ts"), "utf8");
  // A leading "#" is dropped before the ID is checked...
  assert.match(lib, /\.replace\(\/\^#\+\/, ""\)/);
  // ...and duplicates are found whether the other student saved "#" or not.
  assert.match(lib, /\[params\.accountId, `#\$\{params\.accountId\}`\]/);
});

test("shared XM ID: student is told the ID is taken and asked for another", async () => {
  const { duplicateBrokerIdTitle, duplicateBrokerIdMessage, mentorNoteForStudent } = await import(
    "../lib/broker-verify-copy.ts"
  );
  assert.equal(duplicateBrokerIdTitle(true), "This XM ID is already linked to another account.");
  assert.match(duplicateBrokerIdMessage(true), /can't use this XM ID/);
  assert.match(duplicateBrokerIdMessage(true), /enter the correct one and we'll check it again/);
  // No other student's email is ever shown to the student.
  assert.doesNotMatch(duplicateBrokerIdMessage(true), /@|sign in with/i);
  const { duplicateAccountClosedNote } = await import("../lib/duplicate-account-copy.ts");
  assert.doesNotMatch(duplicateAccountClosedNote(), /@/);
  assert.ok(mentorNoteForStudent(duplicateAccountClosedNote()));
  const page = await readFile(path.join(root, "app/student/page.tsx"), "utf8");
  assert.match(page, /initialAccountNumber=\{isDuplicateBrokerId \? "" : savedAccountNumber\}/);
});

test("closing an extra account stays inside the academy and keeps the verified one", async () => {
  const source = await readFile(
    path.join(root, "app/api/students/[applicationId]/close-duplicate/route.ts"),
    "utf8",
  );
  assert.match(source, /resolveActiveTraderId/);
  assert.match(source, /\.eq\("trader_id", traderId\)/);
  // Only a waiting account, and only when another account is verified.
  assert.match(source, /application\.status === "verified" \|\| application\.status === "rejected"/);
  assert.match(source, /holder\.status !== "verified"/);
  assert.match(source, /target_status: "rejected"/);
});

test("students can change their own email with both codes", async () => {
  const request = await readFile(path.join(root, "app/api/auth/challenges/request/route.ts"), "utf8");
  const complete = await readFile(path.join(root, "app/api/auth/email-change/complete/route.ts"), "utf8");
  for (const source of [request, complete]) {
    assert.match(source, /from\("student_applications"\)/);
    assert.match(source, /\.eq\("student_user_id", user\.id\)/);
  }
  // The new email must already be confirmed on the auth user.
  assert.match(complete, /user\.email\.toLowerCase\(\) !== parsed\.data\.newEmail/);
  // The duplicate-email check still runs for everyone.
  assert.match(request, /That email address is already in use/);
});

test("student profile: only their own application, never the XM ID or status", async () => {
  const route = await readFile(path.join(root, "app/api/student/profile/route.ts"), "utf8");
  assert.match(route, /\.eq\("student_user_id", user\.id\)/);
  assert.match(route, /\.eq\("trader_id", before\.trader_id\)/);
  const changes = route.slice(route.indexOf("const changes = {"), route.indexOf("};", route.indexOf("const changes = {")));
  assert.doesNotMatch(changes, /status|trading_account_number|broker_account_identifier|broker_verified/);
  const page = await readFile(path.join(root, "app/student/account/page.tsx"), "utf8");
  assert.match(page, /\.eq\("student_user_id", user\.id\)/);
  assert.match(page, /\.eq\("trader_id", application\.trader_id\)/);
  const { profileOptionLabel, PROFILE_YEARS_TRADING } = await import("../lib/student-profile-options.ts");
  assert.equal(profileOptionLabel(PROFILE_YEARS_TRADING, "1_to_3"), "1–3 years");
  assert.equal(profileOptionLabel(PROFILE_YEARS_TRADING, "nope"), null);
});

test("custom domains never send anyone to the platform address", async () => {
  const middleware = await readFile(path.join(root, "middleware.ts"), "utf8");
  const block = middleware.slice(
    middleware.indexOf('(path.startsWith("/admin") || path.startsWith("/onboarding"))'),
    middleware.indexOf('(path === "/student" || path.startsWith("/student/"))'),
  );
  assert.doesNotMatch(block, /NEXT_PUBLIC_SITE_URL/);
  assert.match(block, /destination\.pathname = "\/dashboard"/);
  assert.match(middleware, /!customDomain && profile\?\.role === "super_admin" \? "\/admin" : "\/dashboard"/);
});

test("students can type a reply to a request for more information", async () => {
  const route = await readFile(
    path.join(root, "app/api/student/verification-reply/route.ts"),
    "utf8",
  );
  assert.match(route, /\.eq\("student_user_id", user\.id\)/);
  assert.match(route, /\.eq\("trader_id", application\.trader_id\)/);
  assert.match(route, /application\.status !== "needs_more_information"/);
  assert.match(route, /status_reason: STUDENT_REPLIED_REASON/);
  assert.match(route, /info_request: application\.status_reason/);
  const migration = await readFile(
    path.join(root, "supabase/migrations/20261209140000_student_verification_reply.sql"),
    "utf8",
  );
  assert.match(migration, /student_reply text/);
  assert.match(migration, /char_length\(student_reply\) <= 1000/);
  const page = await readFile(path.join(root, "app/dashboard/students/page.tsx"), "utf8");
  const replyQuery = page.slice(page.indexOf("student_reply,student_reply_at"), page.indexOf("student_reply,student_reply_at") + 200);
  assert.match(replyQuery, /\.eq\("trader_id", traderId\)/);
  const { hasStudentReplyToReview } = await import("../lib/students.ts");
  assert.equal(hasStudentReplyToReview({ status: "pending", statusReason: "STUDENT_REPLIED" }), true);
  assert.equal(hasStudentReplyToReview({ status: "verified", statusReason: "STUDENT_REPLIED" }), false);
  const { mentorNoteForStudent } = await import("../lib/broker-verify-copy.ts");
  assert.equal(mentorNoteForStudent("STUDENT_REPLIED"), null);
});

test("student card says the picture is with the mentor", async () => {
  const page = await readFile(path.join(root, "app/student/page.tsx"), "utf8");
  assert.match(page, /Your mentor is checking your picture\./);
  assert.match(page, /Your reply is with your mentor\./);
  assert.match(page, /<VerificationReplyForm applicationId=\{application\.id\} \/>/);
});
