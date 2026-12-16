import assert from "node:assert/strict";
import test from "node:test";
import { buildSubscriptionReport, startOfMonthIn, estimatePaystackFeeCents } from "../lib/subscription-report.ts";
import { planPriceLabel, planSlug } from "../lib/academy-plans.ts";

const now = new Date("2026-12-16T12:00:00Z");
const monthStart = new Date("2026-11-30T22:00:00Z");

test("report: one row per student, money after fees, this month's total", () => {
  const { rows, totals } = buildSubscriptionReport({
    now,
    monthStart,
    feePercent: 7,
    subscriptions: [
      { id: "a1", studentUserId: "s1", planId: "pro", status: "active", provider: "paystack", amountCents: 10000, interval: "month", periodEnd: "2027-01-05T00:00:00Z", createdAt: "2026-11-05T00:00:00Z" },
      { id: "b1", studentUserId: "s2", planId: "basic", status: "active", provider: "manual", amountCents: 5000, interval: "month", periodEnd: "2026-12-01T00:00:00Z", createdAt: "2026-11-01T00:00:00Z" },
      { id: "c1", studentUserId: "s3", planId: "pro", status: "cancelled", provider: "paystack", amountCents: 120000, interval: "year", periodEnd: "2027-06-01T00:00:00Z", createdAt: "2026-06-01T00:00:00Z" },
      { id: "p1", studentUserId: "s4", planId: "pro", status: "pending", provider: "paystack", amountCents: 10000, interval: "month", periodEnd: null, createdAt: "2026-12-10T00:00:00Z" },
    ],
    payments: [
      { subscriptionId: "a1", amountCents: 10000, platformFeeCents: 700, providerFeeCents: 448, paidAt: "2026-11-05T00:00:00Z" },
      { subscriptionId: "a1", amountCents: 10000, platformFeeCents: 700, providerFeeCents: 448, paidAt: "2026-12-05T00:00:00Z" },
    ],
  });
  assert.equal(rows.length, 3);
  const s1 = rows.find((row) => row.studentUserId === "s1");
  assert.equal(s1.state, "renews");
  assert.equal(s1.paymentsCount, 2);
  assert.equal(s1.totalReceivedCents, 2 * 8852);
  assert.equal(rows.find((row) => row.studentUserId === "s2").state, "ended");
  assert.equal(rows.find((row) => row.studentUserId === "s3").state, "cancelled");
  assert.equal(totals.activeSubscribers, 2);
  assert.equal(totals.receivedThisMonthCents, 8852);
  assert.equal(totals.paymentsThisMonth, 1);
  assert.equal(totals.dueNext30DaysCount, 1);
  assert.equal(totals.dueNext30DaysCents, 10000 - 700 - estimatePaystackFeeCents(10000));
  assert.equal(totals.monthlyRecurringCents, 10000);
});

test("month start in Johannesburg is the 1st at 00:00 SA time", () => {
  assert.equal(startOfMonthIn("Africa/Johannesburg", now).toISOString(), "2026-11-30T22:00:00.000Z");
  assert.equal(startOfMonthIn("UTC", now).toISOString(), "2026-12-01T00:00:00.000Z");
});

test("plan price labels and slugs", () => {
  assert.equal(planPriceLabel({ amountCents: 9900, interval: "month" }), "R99/month");
  assert.equal(planPriceLabel({ amountCents: 99000, interval: "year" }), "R990/year");
  assert.equal(planSlug("Gold Plan!", []), "gold-plan");
  assert.equal(planSlug("Gold Plan", ["gold-plan"]), "gold-plan-2");
});

test("a free trial shows as a trial, with no money and no renewal due", () => {
  const { rows, totals } = buildSubscriptionReport({
    now,
    monthStart,
    feePercent: 7,
    subscriptions: [
      { id: "t1", studentUserId: "s9", planId: "pro", status: "active", provider: "trial", amountCents: 29900, interval: "month", periodEnd: "2026-12-20T00:00:00Z", createdAt: "2026-12-13T00:00:00Z" },
    ],
    payments: [],
  });
  assert.equal(rows[0].state, "trial");
  assert.equal(rows[0].totalPaidCents, 0);
  assert.equal(totals.activeSubscribers, 1);
  assert.equal(totals.receivedThisMonthCents, 0);
  assert.equal(totals.dueNext30DaysCount, 0);
  assert.equal(totals.monthlyRecurringCents, 0);
});

test("verification copy names the academy's broker, never assumes XM", async () => {
  const { brokerLabel } = await import("../lib/broker-label.ts");
  assert.equal(brokerLabel(["XM Global"]), "XM Global");
  assert.equal(brokerLabel(["Apex Markets", "Apex Markets"]), "Apex Markets");
  assert.equal(brokerLabel(["XM Global", "Exness"]), "your broker");
  assert.equal(brokerLabel([]), null);
});
