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
  verification_status?: string | null;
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
  // Only pay out to a bank account that was checked.
  if (!account.subaccount_code || account.verification_status !== "verified") return { kind: "not_set_up" };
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

/** SA ID number: 13 digits with a valid Luhn check digit. */
export function isSouthAfricanIdNumber(value: string): boolean {
  if (!/^[0-9]{13}$/.test(value)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i += 1) {
    let digit = Number(value[12 - i]);
    if (i % 2 === 1) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** CIPC company registration number, e.g. 2015/123456/07. */
export function normalizeCompanyRegistration(value: string): string | null {
  const trimmed = value.trim().replace(/\s+/g, "");
  return /^[0-9]{4}\/[0-9]{6}\/[0-9]{2}$/.test(trimmed) ? trimmed : null;
}

/** Each Paystack bank check costs KaiMentors R3: two are free per academy. */
export const FREE_BANK_CHECKS = 2;
/** After the free checks, each extra check costs the mentor this, paid first. */
export const EXTRA_BANK_CHECK_CENTS = 1000;

/** Bank checks an academy can still run: free ones left plus paid ones not used. */
export function bankChecksLeft(used: number, paidExtra: number): number {
  return Math.max(0, FREE_BANK_CHECKS + Math.max(0, paidExtra) - Math.max(0, used));
}
