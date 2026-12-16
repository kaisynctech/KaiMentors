"use server";

import { revalidatePath } from "next/cache";
import { getPayoutAccount } from "@/lib/academy-payouts-server";
import { isSuperAdminUser } from "@/lib/entitlements";
import { createSubaccount, listSouthAfricanBanks, paystackConfigured, updateSubaccount } from "@/lib/paystack";
import { DEFAULT_PLATFORM_FEE_PERCENT, normalizeAccountNumber } from "@/lib/payout-split";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

export type PayoutSaveResult = { ok: true } | { ok: false; error: string };

/**
 * Saves the academy's bank account as a Paystack subaccount. Only the
 * academy owner (or a platform admin) can change where the money goes.
 */
export async function savePayoutAccount(input: {
  businessName: string;
  bankCode: string;
  accountNumber: string;
}): Promise<PayoutSaveResult> {
  const workspace = await getMentorWorkspace();
  if (!workspace) return { ok: false, error: "Please sign in again." };
  const superAdmin = await isSuperAdminUser();
  if (workspace.role !== "owner" && !superAdmin) {
    return { ok: false, error: "Only the academy owner can change the payout bank account." };
  }
  if (!paystackConfigured()) return { ok: false, error: "Card payments are not switched on yet." };

  const businessName = String(input.businessName ?? "").trim().replace(/\s+/g, " ");
  if (businessName.length < 2 || businessName.length > 120) {
    return { ok: false, error: "Enter the account holder or business name." };
  }
  const accountNumber = normalizeAccountNumber(String(input.accountNumber ?? ""));
  if (!accountNumber) return { ok: false, error: "Enter a valid bank account number (digits only)." };

  const banks = await listSouthAfricanBanks();
  const bank = banks.find((item) => item.code === input.bankCode);
  if (!bank) return { ok: false, error: "Choose your bank from the list." };

  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "Service not available." };

  const existing = await getPayoutAccount(admin, workspace.traderId);
  if (existing?.mode === "platform") {
    return { ok: false, error: "This academy's payments already go to the KaiMentors account." };
  }
  const feePercent = existing ? Number(existing.platform_fee_percent) : DEFAULT_PLATFORM_FEE_PERCENT;

  const result = existing?.subaccount_code
    ? await updateSubaccount(existing.subaccount_code, {
        businessName,
        bankCode: bank.code,
        accountNumber,
        percentageCharge: feePercent,
      })
    : await createSubaccount({
        businessName,
        bankCode: bank.code,
        accountNumber,
        percentageCharge: feePercent,
        contactEmail: workspace.user.email ?? null,
        metadata: { trader_id: workspace.traderId, portal: workspace.portal.slug },
      });
  if (!result.ok || !result.data?.subaccount_code) {
    return { ok: false, error: `Paystack couldn't save this account: ${result.message}` };
  }

  const now = new Date().toISOString();
  const { error } = await admin.from("academy_payout_accounts").upsert({
    trader_id: workspace.traderId,
    mode: "subaccount",
    subaccount_code: result.data.subaccount_code,
    business_name: businessName,
    bank_code: bank.code,
    bank_name: bank.name,
    account_last4: accountNumber.slice(-4),
    account_name: result.data.account_name?.trim() || null,
    platform_fee_percent: feePercent,
    updated_by: workspace.user.id,
    updated_at: now,
  });
  if (error) return { ok: false, error: "Saved at Paystack, but not here. Please try again." };

  await admin.from("audit_logs").insert({
    trader_id: workspace.traderId,
    actor_user_id: workspace.user.id,
    actor_role: superAdmin ? "super_admin" : "trader",
    action: existing?.subaccount_code ? "payouts.bank_account.updated" : "payouts.bank_account.added",
    entity_type: "academy_payout_accounts",
    entity_id: workspace.traderId,
    metadata: { bank: bank.name, account_last4: accountNumber.slice(-4) },
  });

  revalidatePath("/dashboard/settings");
  return { ok: true };
}
