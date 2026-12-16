"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/admin-access";
import { updateSubaccount } from "@/lib/paystack";
import { createAdminClient } from "@/lib/supabase/admin";

/** Platform admins set the KaiMentors fee for one academy. */
export async function setAcademyPlatformFee(formData: FormData) {
  const { user } = await requirePlatformAdmin();
  const traderId = String(formData.get("traderId") ?? "");
  const percent = Number(String(formData.get("percent") ?? "").replace(",", "."));
  if (!/^[0-9a-f-]{36}$/.test(traderId) || !Number.isFinite(percent) || percent < 0 || percent > 50) {
    throw new Error("Enter a fee between 0 and 50%.");
  }
  const rounded = Math.round(percent * 100) / 100;

  const admin = createAdminClient();
  if (!admin) throw new Error("Service not available.");
  const { data: account } = await admin
    .from("academy_payout_accounts")
    .select("mode,subaccount_code,business_name")
    .eq("trader_id", traderId)
    .maybeSingle();

  if (account?.subaccount_code && account.business_name) {
    const result = await updateSubaccount(account.subaccount_code, {
      businessName: account.business_name,
      percentageCharge: rounded,
    });
    if (!result.ok) throw new Error(`Paystack didn't accept the change: ${result.message}`);
  }

  if (account) {
    await admin
      .from("academy_payout_accounts")
      .update({ platform_fee_percent: rounded, updated_by: user.id, updated_at: new Date().toISOString() })
      .eq("trader_id", traderId);
  } else {
    // No bank account yet: store the rate for when the mentor adds one.
    await admin.from("academy_payout_accounts").insert({
      trader_id: traderId,
      mode: "subaccount",
      subaccount_code: null,
      platform_fee_percent: rounded,
      updated_by: user.id,
    });
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    actor_role: "super_admin",
    action: "payouts.platform_fee.changed",
    entity_type: "academy_payout_accounts",
    entity_id: traderId,
    metadata: { percent: rounded },
  });
  revalidatePath("/admin/payouts");
}

/** Platform admins approve or reject a bank letter for an academy's payout account. */
export async function reviewPayoutAccount(formData: FormData) {
  const { user } = await requirePlatformAdmin();
  const traderId = String(formData.get("traderId") ?? "");
  const decision = String(formData.get("decision") ?? "");
  const note = String(formData.get("note") ?? "").trim().slice(0, 500);
  if (!/^[0-9a-f-]{36}$/.test(traderId) || (decision !== "approve" && decision !== "reject")) {
    throw new Error("Invalid review.");
  }
  const admin = createAdminClient();
  if (!admin) throw new Error("Service not available.");
  const now = new Date().toISOString();
  const { data: updated } = await admin
    .from("academy_payout_accounts")
    .update(
      decision === "approve"
        ? { verification_status: "verified", verified_at: now, review_note: null, reviewed_by: user.id, reviewed_at: now }
        : { verification_status: "rejected", verified_at: null, review_note: note || null, reviewed_by: user.id, reviewed_at: now },
    )
    .eq("trader_id", traderId)
    .eq("verification_status", "pending_review")
    .select("trader_id");
  if (!updated?.length) throw new Error("This account is no longer waiting for review.");

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    actor_role: "super_admin",
    action: decision === "approve" ? "payouts.bank_letter.approved" : "payouts.bank_letter.rejected",
    entity_type: "academy_payout_accounts",
    entity_id: traderId,
    metadata: note ? { note } : {},
  });
  revalidatePath("/admin/payouts");
}
