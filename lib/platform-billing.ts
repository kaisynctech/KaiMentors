/**
 * KaiMentors' own monthly fee for each academy. Pure rules, shared by the
 * server, the dashboard and tests (no runtime imports).
 */

export const PLATFORM_MONTHLY_CENTS = 45000;
export const PLATFORM_GRACE_DAYS = 7;
export const PLATFORM_MAX_RENEWAL_ATTEMPTS = 3;
/** 1 January 2027, 00:00 South African time. */
export const PLATFORM_BILLING_START = "2026-12-31T22:00:00.000Z";

const DAY = 24 * 60 * 60 * 1000;

/**
 * The fee stays hidden from mentors, unbilled and unlocking until KaiMentors
 * takes live card payments. Set NEXT_PUBLIC_PLATFORM_FEE_LIVE=true (and
 * redeploy) to switch it on. Staff suspensions still apply either way.
 */
export function platformFeeLive(): boolean {
  return process.env.NEXT_PUBLIC_PLATFORM_FEE_LIVE === "true";
}

export interface PlatformSubscriptionFacts {
  environment: string | null;
  status: string;
  billingExempt: boolean;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
}

export type PlatformBillingPhase =
  /** KSI, KaiTrades and test academies: never billed. */
  | "free"
  /** Paid (or not yet due): fully active until the period ends. */
  | "paid"
  /** Trial set by KaiMentors staff. */
  | "trial"
  /** Period ended and not paid yet: still active, locks at lockAt. */
  | "grace"
  /** Not paid within the grace days, or suspended: mentor dashboard locked. */
  | "locked";

export interface PlatformBillingState {
  phase: PlatformBillingPhase;
  /** Mentor dashboard works (students are never locked by this). */
  active: boolean;
  /** When the current paid period (or trial) ends, if it does. */
  dueAt: string | null;
  /** When the dashboard locks if nothing is paid. */
  lockAt: string | null;
}

export function platformBillingState(facts: PlatformSubscriptionFacts, now = new Date()): PlatformBillingState {
  if (facts.environment === "acceptance_test" || facts.billingExempt) {
    return { phase: "free", active: true, dueAt: null, lockAt: null };
  }
  if (facts.status === "cancelled" || facts.status === "past_due") {
    return { phase: "locked", active: false, dueAt: facts.currentPeriodEndsAt, lockAt: null };
  }
  if (facts.status === "trialing") {
    const ends = facts.trialEndsAt ? new Date(facts.trialEndsAt) : null;
    if (ends && ends.getTime() <= now.getTime()) {
      return { phase: "locked", active: false, dueAt: facts.trialEndsAt, lockAt: facts.trialEndsAt };
    }
    return { phase: "trial", active: true, dueAt: facts.trialEndsAt, lockAt: facts.trialEndsAt };
  }
  if (facts.status === "active") {
    if (!facts.currentPeriodEndsAt) return { phase: "paid", active: true, dueAt: null, lockAt: null };
    const due = new Date(facts.currentPeriodEndsAt);
    const lock = new Date(due.getTime() + PLATFORM_GRACE_DAYS * DAY);
    if (due.getTime() > now.getTime()) {
      return { phase: "paid", active: true, dueAt: due.toISOString(), lockAt: lock.toISOString() };
    }
    if (lock.getTime() > now.getTime()) {
      return { phase: "grace", active: true, dueAt: due.toISOString(), lockAt: lock.toISOString() };
    }
    return { phase: "locked", active: false, dueAt: due.toISOString(), lockAt: lock.toISOString() };
  }
  return { phase: "locked", active: false, dueAt: null, lockAt: null };
}

/** One calendar month on, keeping the day (31 Jan → 28/29 Feb). */
export function addOneMonth(start: Date): Date {
  const next = new Date(start.getTime());
  const day = next.getUTCDate();
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * The month a payment covers. Paying before the due date (e.g. in December
 * for January) starts at the due date; paying late starts today.
 */
export function platformPeriodFor(currentPeriodEndsAt: string | null, now = new Date()): { start: Date; end: Date } {
  const due = currentPeriodEndsAt ? new Date(currentPeriodEndsAt) : null;
  const start = due && due.getTime() > now.getTime() ? due : now;
  return { start, end: addOneMonth(start) };
}

export function formatRandCents(cents: number): string {
  const rand = cents / 100;
  return `R${Number.isInteger(rand) ? rand.toLocaleString("en-ZA") : rand.toFixed(2)}`;
}
