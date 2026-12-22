import { NextResponse } from "next/server";
import { isSuperAdminUser } from "@/lib/entitlements";
import { initializeTransaction, paystackConfigured } from "@/lib/paystack";
import { platformBillingState, platformFeeLive } from "@/lib/platform-billing";
import { platformReference } from "@/lib/platform-billing-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

/** Starts the card payment for this academy's KaiMentors monthly fee. */
export async function POST(request: Request) {
  if (!platformFeeLive()) {
    return NextResponse.json({ error: "Card payments are not available right now." }, { status: 503 });
  }
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (workspace.role !== "owner" && !(await isSuperAdminUser())) {
    return NextResponse.json({ error: "Only the academy owner can pay." }, { status: 403 });
  }
  const email = workspace.user.email?.trim();
  if (!paystackConfigured() || !email) {
    return NextResponse.json({ error: "Card payments are not available right now." }, { status: 503 });
  }
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Service not available." }, { status: 503 });

  const [{ data: sub }, { data: trader }] = await Promise.all([
    admin
      .from("subscriptions")
      .select("status,billing_exempt,trial_ends_at,current_period_ends_at,monthly_amount_cents")
      .eq("trader_id", workspace.traderId)
      .maybeSingle(),
    admin.from("traders").select("environment").eq("id", workspace.traderId).maybeSingle(),
  ]);
  if (!sub) return NextResponse.json({ error: "Billing isn't set up for this academy." }, { status: 404 });
  const state = platformBillingState({
    environment: trader?.environment ?? null,
    status: sub.status as string,
    billingExempt: Boolean(sub.billing_exempt),
    trialEndsAt: sub.trial_ends_at as string | null,
    currentPeriodEndsAt: sub.current_period_ends_at as string | null,
  });
  if (state.phase === "free") {
    return NextResponse.json({ error: "This academy doesn't pay a KaiMentors fee." }, { status: 400 });
  }
  if (sub.status === "past_due" || sub.status === "cancelled") {
    return NextResponse.json({ error: "This academy is suspended. Please contact KaiMentors." }, { status: 409 });
  }

  const now = new Date();
  const reference = platformReference("first", workspace.traderId, now);
  const amountCents = sub.monthly_amount_cents as number;
  const { error } = await admin.from("platform_billing_payments").insert({
    trader_id: workspace.traderId,
    reference,
    kind: "first",
    amount_cents: amountCents,
  });
  if (error) return NextResponse.json({ error: "Could not start the payment." }, { status: 500 });

  const origin = new URL(request.url).origin;
  const result = await initializeTransaction({
    email,
    amountCents,
    reference,
    callbackUrl: `${origin}/api/billing/callback`,
    metadata: { kind: "platform_fee", trader_id: workspace.traderId },
  });
  if (!result.ok || !result.data?.authorization_url) {
    await admin.from("platform_billing_payments").update({ status: "failed", failure_reason: "initialize_failed" }).eq("reference", reference);
    return NextResponse.json({ error: "Paystack could not start the payment. Please try again." }, { status: 502 });
  }
  return NextResponse.json({ authorizationUrl: result.data.authorization_url });
}
