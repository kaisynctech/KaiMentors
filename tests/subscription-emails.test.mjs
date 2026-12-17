import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  cancelledEmail,
  escapeHtml,
  formatEmailDate,
  mentorNewSubscriberEmail,
  paymentFailedEmail,
  receiptEmail,
  renewalReminderEmail,
  trialEndingEmail,
} from "../lib/subscription-email-templates.ts";

const facts = {
  academyName: "KaiSync <Institution>",
  studentName: "Thandi",
  planLabel: "Library",
  amountCents: 9900,
  interval: "month",
  periodEnd: "2027-01-17T10:00:00.000Z",
  cardLabel: "Visa •••• 4081",
  timeZone: "Africa/Johannesburg",
  academyUrl: "https://kaimentors.vercel.app/student?portal=ksi",
  mentorUrl: "https://kaimentors.vercel.app/dashboard/subscriptions",
};

test("receipt shows amount, card, next payment and no-refunds note, with names escaped", () => {
  const email = receiptEmail(facts, { amountCents: 9900, reference: "ksi-ren-1", paidAt: "2026-12-17T06:20:00Z", renewal: true });
  assert.match(email.subject, /payment received – R99/);
  assert.match(email.html, /Your plan has renewed/);
  assert.match(email.html, /Visa •••• 4081/);
  assert.match(email.html, /17 January 2027/);
  assert.match(email.html, /ksi-ren-1/);
  assert.match(email.html, /not refundable/);
  assert.match(email.html, /KaiSync &lt;Institution&gt;/);
  assert.doesNotMatch(email.html, /<Institution>/);
});

test("reminders and failures tell the student what happens next", () => {
  assert.match(renewalReminderEmail(facts).html, /We&#39;ll charge R99 to your Visa •••• 4081/);
  assert.match(paymentFailedEmail(facts, { attemptsLeft: 2 }).html, /try your card again tomorrow \(2 more tries\)/);
  assert.match(paymentFailedEmail(facts, { attemptsLeft: 0 }).html, /won&#39;t try your card again/);
  assert.match(trialEndingEmail(facts).subject, /free trial ends on 17 January 2027/);
  assert.match(cancelledEmail(facts).html, /keep full access until 17 January 2027/);
  assert.match(mentorNewSubscriberEmail(facts).subject, /New subscriber: Thandi – Library/);
});

test("dates use the academy's time zone", () => {
  assert.equal(formatEmailDate("2026-12-31T23:30:00Z", "Africa/Johannesburg"), "1 January 2027");
  assert.equal(formatEmailDate(null, "Africa/Johannesburg"), "—");
  assert.equal(escapeHtml(`"a"&'b'`), "&quot;a&quot;&amp;&#39;b&#39;");
});

test("emails are wired into payments, trials, cancels and the daily job", () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  assert.match(read("lib/subscription-billing.ts"), /notifyPaymentReceived\(admin, subscription\.id/);
  assert.match(read("app/api/student/start-trial/route.ts"), /notifyTrialStarted\(admin, trial\.id\)/);
  assert.match(read("app/api/student/cancel-subscription/route.ts"), /notifyCancelled\(admin, subscription\.id\)/);
  const cron = read("app/api/cron/subscription-renewals/route.ts");
  assert.equal(cron.match(/notifyPaymentFailed\(/g)?.length, 3);
  assert.match(cron, /sendUpcomingReminders\(admin/);
  // Each email is sent at most once (claimed in subscription_emails first).
  assert.match(read("lib/subscription-emails.ts"), /from\("subscription_emails"\)\s*\.insert/);
});
