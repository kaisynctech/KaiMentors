import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { SplitOptions } from "@/lib/paystack";
import { bankChecksLeft, routeCharge, type CheckoutRouting, type PayoutAccountLike } from "@/lib/payout-split";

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

/** How many bank checks this academy has used, paid for, and has left. */
export async function bankCheckBalance(admin: SupabaseClient, traderId: string) {
  const [{ count: used }, { count: paid }] = await Promise.all([
    admin.from("payout_verification_attempts").select("id", { count: "exact", head: true }).eq("trader_id", traderId),
    admin.from("payout_check_credits").select("id", { count: "exact", head: true }).eq("trader_id", traderId).eq("status", "paid"),
  ]);
  return { used: used ?? 0, paid: paid ?? 0, left: bankChecksLeft(used ?? 0, paid ?? 0) };
}

/** Records a paid R10 bank-check fee once Paystack's verify API confirms it. */
export async function applyCheckFeeTransaction(
  admin: SupabaseClient,
  tx: { reference: string; status: string; amount: number; currency: string; paid_at?: string | null },
): Promise<"paid" | "failed" | "not_ours" | "already_done" | "not_final"> {
  const { data: credit } = await admin
    .from("payout_check_credits")
    .select("id,amount_cents,status")
    .eq("reference", tx.reference)
    .maybeSingle();
  if (!credit) return "not_ours";
  if (credit.status === "paid") return "already_done";
  if (tx.status !== "success") {
    if (tx.status === "failed" || tx.status === "abandoned" || tx.status === "reversed") {
      await admin.from("payout_check_credits").update({ status: "failed" }).eq("id", credit.id).eq("status", "pending");
      return "failed";
    }
    return "not_final";
  }
  if (tx.amount !== credit.amount_cents || tx.currency !== "ZAR") return "failed";
  const { data } = await admin
    .from("payout_check_credits")
    .update({ status: "paid", paid_at: tx.paid_at ?? new Date().toISOString() })
    .eq("id", credit.id)
    .neq("status", "paid")
    .select("id");
  return data?.length ? "paid" : "already_done";
}
