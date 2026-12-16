import type { BillingInterval } from "./billing-period";

/** Paystack's South African local card fee, 2.9% + R1 plus 15% VAT. For estimates only. */
export function estimatePaystackFeeCents(amountCents: number): number {
  return Math.round((amountCents * 0.029 + 100) * 1.15);
}

export interface ReportSubscription {
  id: string;
  studentUserId: string;
  planId: string;
  status: string;
  provider: string;
  amountCents: number;
  interval: BillingInterval;
  periodEnd: string | null;
  createdAt: string;
}

export interface ReportPayment {
  subscriptionId: string;
  amountCents: number;
  platformFeeCents: number;
  providerFeeCents: number | null;
  paidAt: string | null;
}

export type SubscriberState = "trial" | "active" | "renews" | "cancelled" | "payment_failed" | "ended";

export interface SubscriberRow {
  studentUserId: string;
  subscriptionId: string;
  planId: string;
  provider: string;
  amountCents: number;
  interval: BillingInterval;
  state: SubscriberState;
  periodEnd: string | null;
  /** First time this student subscribed to the academy. */
  since: string;
  /** Successful payments by this student, and what reached the academy after fees. */
  paymentsCount: number;
  totalPaidCents: number;
  totalReceivedCents: number;
}

export interface SubscriptionTotals {
  activeSubscribers: number;
  /** What the academy received this month, after every fee. */
  receivedThisMonthCents: number;
  paymentsThisMonth: number;
  /** Renewals due in the next 30 days that will charge or be due, after fees (estimate). */
  dueNext30DaysCents: number;
  dueNext30DaysCount: number;
  /** Every running subscription expressed per month (yearly ÷ 12), before fees. */
  monthlyRecurringCents: number;
}

const DAY = 24 * 60 * 60 * 1000;

/** Money that reached the academy from one payment. */
export function receivedCents(payment: ReportPayment): number {
  return Math.max(0, payment.amountCents - payment.platformFeeCents - (payment.providerFeeCents ?? 0));
}

/** Estimated money the academy gets from the next charge of a subscription. */
export function expectedReceiptCents(
  subscription: Pick<ReportSubscription, "amountCents" | "provider">,
  feePercent: number,
): number {
  if (subscription.provider !== "paystack") return subscription.amountCents;
  const platform = Math.round((subscription.amountCents * feePercent) / 100);
  return Math.max(0, subscription.amountCents - platform - estimatePaystackFeeCents(subscription.amountCents));
}

function stateOf(subscription: ReportSubscription, now: number): SubscriberState {
  const end = subscription.periodEnd ? new Date(subscription.periodEnd).getTime() : 0;
  if (end <= now) return "ended";
  if (subscription.provider === "trial") return "trial";
  if (subscription.status === "cancelled") return "cancelled";
  if (subscription.status === "payment_failed") return "payment_failed";
  return subscription.provider === "paystack" ? "renews" : "active";
}

/**
 * One row per student (their latest subscription) plus the academy's totals.
 * EFT plans the mentor switched on count as received in the month they were
 * switched on, with no fees, since that money went straight to the mentor.
 */
export function buildSubscriptionReport(input: {
  subscriptions: ReportSubscription[];
  payments: ReportPayment[];
  now: Date;
  monthStart: Date;
  feePercent: number;
}): { rows: SubscriberRow[]; totals: SubscriptionTotals } {
  const now = input.now.getTime();
  const monthStart = input.monthStart.getTime();
  const live = input.subscriptions.filter((sub) => sub.status !== "pending");
  const studentOf = new Map(live.map((sub) => [sub.id, sub.studentUserId]));

  const paidByStudent = new Map<string, { count: number; paid: number; received: number }>();
  let receivedThisMonthCents = 0;
  let paymentsThisMonth = 0;
  const add = (student: string, paid: number, received: number) => {
    const entry = paidByStudent.get(student) ?? { count: 0, paid: 0, received: 0 };
    entry.count += 1;
    entry.paid += paid;
    entry.received += received;
    paidByStudent.set(student, entry);
  };
  for (const payment of input.payments) {
    const student = studentOf.get(payment.subscriptionId);
    if (!student) continue;
    const received = receivedCents(payment);
    add(student, payment.amountCents, received);
    const at = payment.paidAt ? new Date(payment.paidAt).getTime() : 0;
    if (at >= monthStart && at <= now) {
      receivedThisMonthCents += received;
      paymentsThisMonth += 1;
    }
  }
  for (const sub of live) {
    if (sub.provider === "paystack" || sub.provider === "trial") continue;
    add(sub.studentUserId, sub.amountCents, sub.amountCents);
    const at = new Date(sub.createdAt).getTime();
    if (at >= monthStart && at <= now) {
      receivedThisMonthCents += sub.amountCents;
      paymentsThisMonth += 1;
    }
  }

  const byStudent = new Map<string, ReportSubscription[]>();
  for (const sub of live) {
    const list = byStudent.get(sub.studentUserId) ?? [];
    list.push(sub);
    byStudent.set(sub.studentUserId, list);
  }

  const rows: SubscriberRow[] = [];
  let dueNext30DaysCents = 0;
  let dueNext30DaysCount = 0;
  let monthlyRecurringCents = 0;
  for (const [student, subs] of byStudent) {
    const latest = [...subs].sort(
      (a, b) =>
        (b.periodEnd ? new Date(b.periodEnd).getTime() : 0) - (a.periodEnd ? new Date(a.periodEnd).getTime() : 0) ||
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    )[0];
    const since = subs.reduce((first, sub) => (sub.createdAt < first ? sub.createdAt : first), latest.createdAt);
    const state = stateOf(latest, now);
    const money = paidByStudent.get(student) ?? { count: 0, paid: 0, received: 0 };
    rows.push({
      studentUserId: student,
      subscriptionId: latest.id,
      planId: latest.planId,
      provider: latest.provider,
      amountCents: latest.amountCents,
      interval: latest.interval,
      state,
      periodEnd: latest.periodEnd,
      since,
      paymentsCount: money.count,
      totalPaidCents: money.paid,
      totalReceivedCents: money.received,
    });
    if (state === "renews" || state === "active") {
      monthlyRecurringCents += latest.interval === "year" ? Math.round(latest.amountCents / 12) : latest.amountCents;
      const end = latest.periodEnd ? new Date(latest.periodEnd).getTime() : 0;
      if (end - now <= 30 * DAY) {
        dueNext30DaysCount += 1;
        dueNext30DaysCents += expectedReceiptCents(latest, input.feePercent);
      }
    }
  }

  const order: Record<SubscriberState, number> = { payment_failed: 0, trial: 1, renews: 1, active: 1, cancelled: 2, ended: 3 };
  rows.sort(
    (a, b) =>
      order[a.state] - order[b.state] ||
      (a.periodEnd ?? "").localeCompare(b.periodEnd ?? ""),
  );

  return {
    rows,
    totals: {
      activeSubscribers: rows.filter((row) => row.state !== "ended").length,
      receivedThisMonthCents,
      paymentsThisMonth,
      dueNext30DaysCents,
      dueNext30DaysCount,
      monthlyRecurringCents,
    },
  };
}

/** The first moment of the current month in a time zone, as a UTC Date. */
export function startOfMonthIn(timeZone: string, now: Date): Date {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  // How far the zone is ahead of UTC right now.
  const zoneNowAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  const offset = zoneNowAsUtc - Math.floor(now.getTime() / 1000) * 1000;
  return new Date(Date.UTC(get("year"), get("month") - 1, 1) - offset);
}
