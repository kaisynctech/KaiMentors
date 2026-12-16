import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SplitOptions } from "@/lib/paystack";
import { routeCharge, type CheckoutRouting, type PayoutAccountLike } from "@/lib/payout-split";

export interface PayoutAccount extends PayoutAccountLike {
  trader_id: string;
  business_name: string | null;
  bank_code: string | null;
  bank_name: string | null;
  account_last4: string | null;
  account_name: string | null;
  account_type: "personal" | "business" | null;
  verification_status: "unverified" | "verified" | "pending_review" | "rejected";
  verification_method: "paystack" | "bank_letter" | "platform" | null;
  verified_at: string | null;
  bank_letter_path: string | null;
  review_note: string | null;
  updated_at: string;
}

export const PAYOUT_ACCOUNT_COLUMNS =
  "trader_id,mode,subaccount_code,business_name,bank_code,bank_name,account_last4,account_name,account_type,verification_status,verification_method,verified_at,bank_letter_path,review_note,platform_fee_percent,updated_at";

export async function getPayoutAccount(admin: SupabaseClient, traderId: string): Promise<PayoutAccount | null> {
  const { data } = await admin
    .from("academy_payout_accounts")
    .select(PAYOUT_ACCOUNT_COLUMNS)
    .eq("trader_id", traderId)
    .maybeSingle<PayoutAccount>();
  return data ?? null;
}

/** Routing for one charge, plus the Paystack split to send with it. */
export async function chargeRoutingFor(
  admin: SupabaseClient,
  traderId: string,
  amountCents: number,
): Promise<{ routing: CheckoutRouting; split: SplitOptions | null }> {
  const routing = routeCharge(await getPayoutAccount(admin, traderId), amountCents);
  if (routing.kind !== "split") return { routing, split: null };
  return {
    routing,
    split: {
      subaccount: routing.subaccount,
      // A fixed amount to KaiMentors; the mentor's subaccount pays Paystack's fee.
      transactionChargeCents: routing.feeCents,
      bearer: "subaccount",
    },
  };
}
