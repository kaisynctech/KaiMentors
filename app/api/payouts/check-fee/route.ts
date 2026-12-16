import { NextResponse } from "next/server";
import { isSuperAdminUser } from "@/lib/entitlements";
import { initializeTransaction, paystackConfigured } from "@/lib/paystack";
import { EXTRA_BANK_CHECK_CENTS } from "@/lib/payout-split";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

/** Starts the R10 card payment for one extra bank check. */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (workspace.role !== "owner" && !(await isSuperAdminUser())) {
    return NextResponse.json({ error: "Only the academy owner can do this." }, { status: 403 });
  }
  const email = workspace.user.email?.trim();
  if (!paystackConfigured() || !email) {
    return NextResponse.json({ error: "Card payments are not available." }, { status: 503 });
  }
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Service not available." }, { status: 503 });

  const short = workspace.traderId.replace(/-/g, "").slice(0, 12);
  const reference = `km-v-${short}-${Date.now().toString(36)}`;
  const { error } = await admin.from("payout_check_credits").insert({
    trader_id: workspace.traderId,
    reference,
    amount_cents: EXTRA_BANK_CHECK_CENTS,
    created_by: workspace.user.id,
  });
  if (error) return NextResponse.json({ error: "Could not start the payment." }, { status: 500 });

  const origin = new URL(request.url).origin;
  const result = await initializeTransaction({
    email,
    amountCents: EXTRA_BANK_CHECK_CENTS,
    reference,
    callbackUrl: `${origin}/api/payouts/check-fee/callback`,
    metadata: { kind: "bank_check_fee", trader_id: workspace.traderId },
  });
  if (!result.ok || !result.data?.authorization_url) {
    await admin.from("payout_check_credits").update({ status: "failed" }).eq("reference", reference);
    return NextResponse.json({ error: "Paystack could not start the payment. Please try again." }, { status: 502 });
  }
  return NextResponse.json({ authorizationUrl: result.data.authorization_url });
}
