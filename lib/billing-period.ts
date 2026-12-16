export type BillingInterval = "month" | "year";

/** Adds one billing period. 31 Jan + 1 month is the last day of February, not 3 March. */
export function addBillingPeriod(start: Date, interval: BillingInterval): Date {
  const next = new Date(start);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  if (interval === "year") {
    next.setUTCFullYear(next.getUTCFullYear() + 1);
  } else {
    next.setUTCMonth(next.getUTCMonth() + 1);
  }
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

/**
 * Where a paid period starts. A renewal paid early or on time continues from
 * the end of the current period, so no paid day is lost. If the period has
 * already run out (a late retry), it starts now.
 */
export function nextPeriodStart(currentEnd: Date | null, now: Date): Date {
  if (currentEnd && currentEnd.getTime() > now.getTime()) return currentEnd;
  return now;
}

/** Daily renewal job: retry a failed renewal at most this many times. */
export const MAX_RENEWAL_ATTEMPTS = 3;

/** Paystack references: letters, digits, '-', '.', '=' only. */
export function paystackReference(kind: "first" | "renewal", subscriptionId: string, now: Date): string {
  const short = subscriptionId.replace(/-/g, "").slice(0, 12);
  return `km-${kind === "first" ? "f" : "r"}-${short}-${now.getTime().toString(36)}`;
}

/** Cents to a rand label: 9900 → R99, 10450 → R104.50. */
export function formatRand(cents: number): string {
  return `R${(cents / 100).toFixed(cents % 100 === 0 ? 0 : 2)}`;
}
