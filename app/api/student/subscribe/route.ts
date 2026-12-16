import { NextResponse } from "next/server";
import { z } from "zod";
import { paystackReference } from "@/lib/billing-period";
import { chargeRoutingFor } from "@/lib/academy-payouts-server";
import { initializeTransaction, paystackConfigured } from "@/lib/paystack";
import { getActivePlan } from "@/lib/academy-plans-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const subscribeSchema = z.object({
  planId: z.string().trim().min(1).max(60),
  portalSlug: z.string().min(1),
});

interface PortalRow {
  id: string;
  slug: string;
  access_model: string;
  portal_name: string;
  offer_subscriptions: boolean | null;
}

export async function POST(request: Request) {
  const supabase = await createClient();
  if (!supabase) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }
  const parsed = subscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }
  const { planId, portalSlug } = parsed.data;

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Service not available." }, { status: 503 });
  }

  // Step 1 — load the student's application + portal, verify subscription access_model.
  const { data: application } = await admin
    .from("student_applications")
    .select(
      "id,trader_id,portal_id,status,portal:portals!inner(id,slug,access_model,portal_name,offer_subscriptions)",
    )
    .eq("student_user_id", user.id)
    .eq("portal.slug", portalSlug)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .abortSignal(AbortSignal.timeout(10000))
    .maybeSingle();

  if (!application) {
    return NextResponse.json(
      { error: "No application found for this academy." },
      { status: 404 },
    );
  }

  const portal = (
    Array.isArray(application.portal) ? application.portal[0] : application.portal
  ) as PortalRow | null;
  if (
    !portal ||
    application.status === "rejected" ||
    (portal.access_model !== "subscription" && portal.offer_subscriptions !== true)
  ) {
    return NextResponse.json(
      { error: "This academy doesn't offer plans." },
      { status: 400 },
    );
  }

  const plan = await getActivePlan(admin, portal.id, planId);
  if (!plan) {
    return NextResponse.json({ error: "This plan isn't available any more." }, { status: 400 });
  }

  // Step 2 — verify no existing active subscription.
  const { data: existingActive } = await admin
    .from("student_subscriptions")
    .select("id")
    .eq("student_user_id", user.id)
    .eq("portal_id", portal.id)
    .eq("status", "active")
    .neq("provider", "trial")
    .gt("current_period_end", new Date().toISOString())
    .limit(1)
    .abortSignal(AbortSignal.timeout(10000))
    .maybeSingle();
  if (existingActive) {
    return NextResponse.json(
      { error: "You already have an active subscription." },
      { status: 400 },
    );
  }

  if (!paystackConfigured()) {
    return NextResponse.json({ error: "Card payments are not set up yet. Please pay by EFT below." }, { status: 503 });
  }
  const email = user.email?.trim();
  if (!email) {
    return NextResponse.json({ error: "Your account needs an email address to pay by card." }, { status: 400 });
  }

  // Where the money goes: KaiMentors' own academy, or split with the mentor's bank account.
  const { routing, split } = await chargeRoutingFor(admin, application.trader_id, plan.amountCents);
  if (routing.kind === "not_set_up") {
    return NextResponse.json(
      { error: "This academy hasn't set up card payments yet. Please pay by EFT below or contact your mentor." },
      { status: 409 },
    );
  }

  // Step 3 — a pending subscription and its first payment.
  const { data: subscriptionRow, error: insertError } = await admin
    .from("student_subscriptions")
    .insert({
      student_application_id: application.id,
      student_user_id: user.id,
      trader_id: application.trader_id,
      portal_id: portal.id,
      plan_id: plan.id,
      status: "pending",
      amount_cents: plan.amountCents,
      provider: "paystack",
      billing_interval: plan.interval,
    })
    .select("id")
    .single();

  if (insertError || !subscriptionRow) {
    return NextResponse.json({ error: "Could not start checkout." }, { status: 500 });
  }

  const reference = paystackReference("first", subscriptionRow.id, new Date());
  const { error: paymentError } = await admin.from("subscription_payments").insert({
    subscription_id: subscriptionRow.id,
    trader_id: application.trader_id,
    portal_id: portal.id,
    student_user_id: user.id,
    reference,
    kind: "first",
    amount_cents: plan.amountCents,
    platform_fee_cents: routing.feeCents,
    subaccount_code: split?.subaccount ?? null,
  });
  if (paymentError) {
    return NextResponse.json({ error: "Could not start checkout." }, { status: 500 });
  }

  // Paystack sends the student back to the same site they paid from (the
  // platform or the academy's own domain); /api is served on both.
  const requestOrigin = new URL(request.url).origin;
  const callbackUrl = `${requestOrigin}/api/student/paystack/callback?portal=${encodeURIComponent(portal.slug)}`;

  const result = await initializeTransaction({
    email,
    amountCents: plan.amountCents,
    reference,
    callbackUrl,
    metadata: {
      subscription_id: subscriptionRow.id,
      portal: portal.slug,
      plan: plan.id,
      cancel_action: `${requestOrigin}/api/student/paystack/callback?portal=${encodeURIComponent(portal.slug)}&cancelled=1`,
    },
    split,
  });
  if (!result.ok || !result.data?.authorization_url) {
    console.warn("[paystack] initialize failed", { status: result.httpStatus, message: result.message });
    await admin.from("subscription_payments").update({ status: "failed", failure_reason: result.message.slice(0, 300) }).eq("reference", reference);
    return NextResponse.json({ error: "Paystack could not start the payment. Please try again." }, { status: 502 });
  }

  return NextResponse.json({ authorizationUrl: result.data.authorization_url });
}
