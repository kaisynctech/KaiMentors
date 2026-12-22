import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  PLATFORM_BILLING_START,
  PLATFORM_MONTHLY_CENTS,
  addOneMonth,
  platformBillingState,
  platformPeriodFor,
} from "../lib/platform-billing.ts";
import { platformDueSoonEmail, platformOverdueEmail, formatEmailDate } from "../lib/platform-billing-emails.ts";

const base = { environment: "production", status: "active", billingExempt: false, trialEndsAt: null };
const jan1 = PLATFORM_BILLING_START; // 1 Jan 2027 00:00 SA time

test("R450 a month, first due 1 January 2027 in SA time", () => {
  assert.equal(PLATFORM_MONTHLY_CENTS, 45000);
  assert.equal(formatEmailDate(jan1, "Africa/Johannesburg"), "1 January 2027");
});

test("KSI, KaiTrades and test academies are always free", () => {
  assert.deepEqual(
    platformBillingState({ ...base, billingExempt: true, currentPeriodEndsAt: "2020-01-01T00:00:00Z" }).phase,
    "free",
  );
  assert.equal(platformBillingState({ ...base, environment: "acceptance_test", currentPeriodEndsAt: null }).active, true);
});

test("unpaid academies get 7 days of grace, then the dashboard locks", () => {
  const facts = { ...base, currentPeriodEndsAt: jan1 };
  assert.equal(platformBillingState(facts, new Date("2026-12-20T10:00:00Z")).phase, "paid");
  const grace = platformBillingState(facts, new Date("2027-01-03T10:00:00Z"));
  assert.equal(grace.phase, "grace");
  assert.equal(grace.active, true);
  assert.equal(formatEmailDate(grace.lockAt, "Africa/Johannesburg"), "8 January 2027");
  const locked = platformBillingState(facts, new Date("2027-01-08T10:00:00Z"));
  assert.equal(locked.phase, "locked");
  assert.equal(locked.active, false);
  assert.equal(platformBillingState({ ...base, status: "past_due", currentPeriodEndsAt: null }).active, false);
});

test("paying early covers the month from the due date; paying late starts today", () => {
  const early = platformPeriodFor(jan1, new Date("2026-12-20T10:00:00Z"));
  assert.equal(early.start.toISOString(), jan1);
  assert.equal(formatEmailDate(early.end.toISOString(), "Africa/Johannesburg"), "1 February 2027");
  const late = platformPeriodFor(jan1, new Date("2027-01-05T09:00:00Z"));
  assert.equal(late.start.toISOString(), "2027-01-05T09:00:00.000Z");
  assert.equal(addOneMonth(new Date("2027-01-31T10:00:00Z")).toISOString(), "2027-02-28T10:00:00.000Z");
});

test("owner emails say the amount, the dates and that students keep access", () => {
  const facts = {
    academyName: "Milkers FX",
    ownerName: "Sam",
    amountCents: 45000,
    dueAt: jan1,
    lockAt: "2027-01-07T22:00:00.000Z",
    cardLabel: null,
    billingUrl: "https://kaimentors.vercel.app/dashboard/settings?tab=billing",
    timeZone: "Africa/Johannesburg",
  };
  assert.match(platformDueSoonEmail(facts).subject, /R450 for Milkers FX is due on 1 January 2027/);
  assert.match(platformOverdueEmail(facts).html, /8 January 2027/);
  assert.match(platformOverdueEmail(facts).html, /students keep their access/);
});

test("students are never locked out by an unpaid KaiMentors fee", () => {
  const shell = readFileSync(new URL("../components/student-shell.tsx", import.meta.url), "utf8");
  assert.match(shell, /isAcademySuspended/);
  assert.doesNotMatch(shell, /isAcademyActive/);
  const migration = readFileSync(new URL("../supabase/migrations/20261217130000_platform_billing_paystack.sql", import.meta.url), "utf8");
  assert.match(migration, /f5184d50-5d96-42b6-91ca-4ccfa0c91afa/); // KSI free
  assert.match(migration, /cf6c1fc0-fe69-41cd-bb38-ad06fa098dfc/); // KaiTrades free
  assert.match(migration, /interval '7 days'/);
});

test("the fee stays off until NEXT_PUBLIC_PLATFORM_FEE_LIVE is true", async () => {
  const { platformFeeLive } = await import("../lib/platform-billing.ts");
  const before = process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE;
  delete process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE;
  assert.equal(platformFeeLive(), false);
  process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE = "true";
  assert.equal(platformFeeLive(), true);
  if (before === undefined) delete process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE;
  else process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE = before;
});
