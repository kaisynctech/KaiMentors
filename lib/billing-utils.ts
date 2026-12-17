export type FeatureEntitlementState =
  | "hidden"
  | "preview"
  | "trialing"
  | "active"
  | "expired";

export type SubscriptionSummary = {
  traderId: string;
  planKey: string;
  status: string;
  currency: string;
  monthlyAmountCents: number;
  goLiveAt: string | null;
  trialEndsAt: string | null;
  currentPeriodEndsAt: string | null;
  billingProvider: string;
  daysLeft: number | null;
  isActive: boolean;
  isGrandfathered: boolean;
  /** free, paid, trial, grace (overdue, not locked yet) or locked. */
  phase: "free" | "paid" | "trial" | "grace" | "locked";
  dueAt: string | null;
  lockAt: string | null;
  /** The saved card for monthly renewals, if any. */
  cardLabel: string | null;
  payments: {
    reference: string;
    amountCents: number;
    paidAt: string;
    periodStart: string | null;
    periodEnd: string | null;
  }[];
};

export function formatZarAmount(cents: number): string {
  return `R${(cents / 100).toFixed(0)}`;
}
