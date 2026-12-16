/** Platform fee every mentor pays on each sale, unless an academy has its own rate. */
export const DEFAULT_PLATFORM_FEE_PERCENT = 7;

/** Platform share of a charge, in cents, rounded to the nearest cent. */
export function platformFeeCents(amountCents: number, percent: number): number {
  if (!Number.isFinite(amountCents) || amountCents <= 0) return 0;
  if (!Number.isFinite(percent) || percent <= 0) return 0;
  return Math.round((amountCents * Math.min(percent, 100)) / 100);
}

export interface PayoutAccountLike {
  mode: "platform" | "subaccount";
  subaccount_code: string | null;
  platform_fee_percent: number | string;
}

export type CheckoutRouting =
  | { kind: "platform"; feeCents: 0 }
  | { kind: "split"; subaccount: string; feeCents: number }
  | { kind: "not_set_up" };

/**
 * Where a charge goes. No payout account means the academy can't take card
 * payments yet, so the money can never land in the wrong bank account.
 */
export function routeCharge(account: PayoutAccountLike | null, amountCents: number): CheckoutRouting {
  if (!account) return { kind: "not_set_up" };
  if (account.mode === "platform") return { kind: "platform", feeCents: 0 };
  if (!account.subaccount_code) return { kind: "not_set_up" };
  return {
    kind: "split",
    subaccount: account.subaccount_code,
    feeCents: platformFeeCents(amountCents, Number(account.platform_fee_percent)),
  };
}

/** SA bank account numbers: digits only, 6 to 16 long. */
export function normalizeAccountNumber(value: string): string | null {
  const digits = value.replace(/[\s-]/g, "");
  return /^[0-9]{6,16}$/.test(digits) ? digits : null;
}
