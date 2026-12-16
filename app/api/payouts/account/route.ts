import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { getPayoutAccount } from "@/lib/academy-payouts-server";
import { isSuperAdminUser } from "@/lib/entitlements";
import {
  createSubaccount,
  listSouthAfricanBanks,
  paystackConfigured,
  updateSubaccount,
  validateBankAccount,
} from "@/lib/paystack";
import {
  DEFAULT_PLATFORM_FEE_PERCENT,
  MAX_VERIFICATION_ATTEMPTS_PER_DAY,
  isSouthAfricanIdNumber,
  normalizeAccountNumber,
  normalizeCompanyRegistration,
} from "@/lib/payout-split";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

const LETTER_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};
const LETTER_MAX_BYTES = 4 * 1024 * 1024;

function fail(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

/**
 * Saves the academy's payout bank account. The account must pass Paystack's
 * bank check (name, ID, open, takes payments), or, for a bank Paystack can't
 * check, come with a bank letter that a platform admin approves. Card
 * payments only pay out once the account is verified.
 */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return fail("Please sign in again.", 401);
  const superAdmin = await isSuperAdminUser();
  if (workspace.role !== "owner" && !superAdmin) {
    return fail("Only the academy owner can change the payout bank account.", 403);
  }
  if (!paystackConfigured()) return fail("Card payments are not switched on yet.", 503);

  const form = await request.formData().catch(() => null);
  if (!form) return fail("Invalid form.");

  const holderName = String(form.get("holderName") ?? "").trim().replace(/\s+/g, " ");
  if (holderName.length < 2 || holderName.length > 120) {
    return fail("Enter the account holder's name exactly as the bank has it.");
  }
  const accountNumber = normalizeAccountNumber(String(form.get("accountNumber") ?? ""));
  if (!accountNumber) return fail("Enter a valid bank account number (digits only).");
  const accountType = String(form.get("accountType") ?? "");
  if (accountType !== "personal" && accountType !== "business") return fail("Choose personal or business account.");

  const banks = await listSouthAfricanBanks();
  const bank = banks.find((item) => item.code === String(form.get("bankCode") ?? ""));
  if (!bank) return fail("Choose your bank from the list.");

  const admin = createAdminClient();
  if (!admin) return fail("Service not available.", 503);
  const traderId = workspace.traderId;
  const existing = await getPayoutAccount(admin, traderId);
  if (existing?.mode === "platform") return fail("This academy's payments already go to the KaiMentors account.");

  const canCheck = bank.verifiable.includes(accountType);
  let verificationStatus: "verified" | "pending_review";
  let verificationMethod: "paystack" | "bank_letter";
  let letterPath: string | null = null;

  if (canCheck) {
    // Paystack's bank check (R3 per call): limit tries per academy per day.
    const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("payout_verification_attempts")
      .select("id", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .gte("created_at", since);
    if ((count ?? 0) >= MAX_VERIFICATION_ATTEMPTS_PER_DAY) {
      return fail("Too many bank checks today. Please try again tomorrow, or contact KaiMentors.", 429);
    }

    const rawDocument = String(form.get("documentNumber") ?? "").trim();
    let documentType: "identityNumber" | "passportNumber" | "businessRegistrationNumber";
    let documentNumber: string;
    if (accountType === "business") {
      const registration = normalizeCompanyRegistration(rawDocument);
      if (!registration) return fail("Enter the company registration number like 2015/123456/07.");
      documentType = "businessRegistrationNumber";
      documentNumber = registration;
    } else if (form.get("documentType") === "passportNumber") {
      if (!/^[A-Za-z0-9]{6,20}$/.test(rawDocument)) return fail("Enter a valid passport number.");
      documentType = "passportNumber";
      documentNumber = rawDocument.toUpperCase();
    } else {
      if (!isSouthAfricanIdNumber(rawDocument)) return fail("Enter a valid 13-digit SA ID number.");
      documentType = "identityNumber";
      documentNumber = rawDocument;
    }

    const check = await validateBankAccount({
      accountName: holderName,
      accountNumber,
      accountType,
      bankCode: bank.code,
      documentType,
      documentNumber,
    });
    const result = check.data;
    const passed =
      check.ok &&
      Boolean(result?.verified) &&
      result?.accountOpen !== false &&
      result?.accountAcceptsCredits !== false &&
      result?.accountHolderMatch !== false;
    await admin.from("payout_verification_attempts").insert({
      trader_id: traderId,
      actor_id: workspace.user.id,
      verified: passed,
      message: (result?.verificationMessage ?? check.message ?? "").slice(0, 300),
    });
    if (!passed) {
      const reason =
        result?.accountOpen === false
          ? "the bank says this account is closed"
          : result?.accountAcceptsCredits === false
            ? "this account can't receive payments"
            : result?.accountHolderMatch === false
              ? "the name or ID number doesn't match the account holder"
              : result?.verificationMessage || check.message || "the bank couldn't confirm this account";
      return fail(`We couldn't verify this account: ${reason}. Check the details and try again.`);
    }
    verificationStatus = "verified";
    verificationMethod = "paystack";
  } else {
    // Bank Paystack can't check: a bank confirmation letter, approved by KaiMentors.
    const letter = form.get("letter");
    if (!(letter instanceof File) || letter.size === 0) {
      return fail(`${bank.name} can't be checked automatically. Upload a bank confirmation letter (PDF or photo).`);
    }
    const ext = LETTER_TYPES[letter.type];
    if (!ext) return fail("The bank letter must be a PDF, PNG, JPG or WebP file.");
    if (letter.size > LETTER_MAX_BYTES) return fail("The bank letter must be 4 MB or smaller.");
    letterPath = `${traderId}/${randomUUID()}.${ext}`;
    const { error: uploadError } = await admin.storage
      .from("payout-documents")
      .upload(letterPath, Buffer.from(await letter.arrayBuffer()), { contentType: letter.type, upsert: false });
    if (uploadError) return fail("The bank letter couldn't be uploaded. Please try again.", 500);
    verificationStatus = "pending_review";
    verificationMethod = "bank_letter";
  }

  const feePercent = existing ? Number(existing.platform_fee_percent) : DEFAULT_PLATFORM_FEE_PERCENT;
  const saved = existing?.subaccount_code
    ? await updateSubaccount(existing.subaccount_code, {
        businessName: holderName,
        bankCode: bank.code,
        accountNumber,
        percentageCharge: feePercent,
      })
    : await createSubaccount({
        businessName: holderName,
        bankCode: bank.code,
        accountNumber,
        percentageCharge: feePercent,
        contactEmail: workspace.user.email ?? null,
        metadata: { trader_id: traderId, portal: workspace.portal.slug },
      });
  if (!saved.ok || !saved.data?.subaccount_code) {
    if (letterPath) await admin.storage.from("payout-documents").remove([letterPath]);
    return fail(`Paystack couldn't save this account: ${saved.message}`, 502);
  }

  const now = new Date().toISOString();
  const previousLetter = existing?.bank_letter_path ?? null;
  const { error } = await admin.from("academy_payout_accounts").upsert({
    trader_id: traderId,
    mode: "subaccount",
    subaccount_code: saved.data.subaccount_code,
    business_name: holderName,
    bank_code: bank.code,
    bank_name: bank.name,
    account_last4: accountNumber.slice(-4),
    account_name: saved.data.account_name?.trim() || holderName,
    account_type: accountType,
    platform_fee_percent: feePercent,
    verification_status: verificationStatus,
    verification_method: verificationMethod,
    verified_at: verificationStatus === "verified" ? now : null,
    bank_letter_path: letterPath,
    review_note: null,
    reviewed_by: null,
    reviewed_at: null,
    updated_by: workspace.user.id,
    updated_at: now,
  });
  if (error) return fail("Saved at Paystack, but not here. Please try again.", 500);
  if (previousLetter && previousLetter !== letterPath) {
    await admin.storage.from("payout-documents").remove([previousLetter]);
  }

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: workspace.user.id,
    actor_role: superAdmin ? "super_admin" : "trader",
    action: existing?.subaccount_code ? "payouts.bank_account.updated" : "payouts.bank_account.added",
    entity_type: "academy_payout_accounts",
    entity_id: traderId,
    metadata: { bank: bank.name, account_last4: accountNumber.slice(-4), verification: verificationMethod, status: verificationStatus },
  });

  return NextResponse.json({ ok: true, status: verificationStatus });
}
