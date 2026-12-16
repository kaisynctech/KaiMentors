import type { BillingInterval } from "./billing-period";

/** A plan an academy sells, as students and mentors see it. `id` is the plan's slug. */
export interface AcademyPlan {
  id: string;
  label: string;
  amountCents: number;
  interval: BillingInterval;
  description: string;
  features: string[];
  popular: boolean;
  active: boolean;
  /** Free days before the first payment; 0 for none. */
  trialDays: number;
}

export function formatPlanAmount(cents: number): string {
  const rand = cents / 100;
  return `R${Number.isInteger(rand) ? rand.toLocaleString("en-ZA") : rand.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function planPeriodWord(interval: BillingInterval): string {
  return interval === "year" ? "year" : "month";
}

/** "R99/month" or "R990/year". */
export function planPriceLabel(plan: Pick<AcademyPlan, "amountCents" | "interval">): string {
  return `${formatPlanAmount(plan.amountCents)}/${planPeriodWord(plan.interval)}`;
}

export function findPlan<T extends { id: string }>(plans: readonly T[], id: string | null | undefined): T | null {
  if (!id) return null;
  return plans.find((plan) => plan.id === id) ?? null;
}

/** A url-safe slug for a new plan name, unique among `taken`. */
export function planSlug(name: string, taken: readonly string[]): string {
  const base =
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "plan";
  let slug = base;
  for (let n = 2; taken.includes(slug); n += 1) slug = `${base}-${n}`;
  return slug;
}

/** What one payment of a plan is worth per month, for monthly totals. */
export function monthlyValueCents(amountCents: number, interval: BillingInterval): number {
  return interval === "year" ? Math.round(amountCents / 12) : amountCents;
}

export const MIN_PLAN_CENTS = 1000;
export const MAX_PLAN_CENTS = 10_000_000;
export const MAX_ACTIVE_PLANS = 10;
export const MAX_TRIAL_DAYS = 30;
