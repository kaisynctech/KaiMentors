import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActiveTraderId } from "@/lib/active-workspace";
import { getActivePlan } from "@/lib/academy-plans-server";
import { addBillingPeriod } from "@/lib/billing-period";
import { notifyManualActivation } from "@/lib/subscription-emails";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const paramsSchema = z.object({ applicationId: z.string().uuid() });
const bodySchema = z.object({ planId: z.string().trim().min(1).max(60) });

/**
 * Subscription academies: after checking a student's proof of payment, the
 * mentor switches their plan on for one period (a month or a year). A month already paid for is
 * not lost: the new month starts when the current one ends.
 */
export async function POST(
  request: Request,
  context: { params: Promise<{ applicationId: string }> },
) {
  const params = paramsSchema.safeParse(await context.params);
  const body = bodySchema.safeParse(await request.json().catch(() => null));
  if (!params.success || !body.success) {
    return NextResponse.json({ error: "Choose a plan." }, { status: 400 });
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) {
    return NextResponse.json({ error: "Subscriptions are not configured." }, { status: 503 });
  }
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  }
  const traderId = await resolveActiveTraderId(supabase, user.id);
  if (!traderId) {
    return NextResponse.json({ error: "Workspace not found." }, { status: 403 });
  }

  // The student must belong to the academy being worked in, on a
  // subscription portal of that same academy.
  const { data: application } = await supabase
    .from("student_applications")
    .select(
      "id,trader_id,portal_id,student_user_id,payment_proof_path,portal:portals!inner(trader_id,access_model)",
    )
    .eq("id", params.data.applicationId)
    .eq("trader_id", traderId)
    .maybeSingle();
  const portal = Array.isArray(application?.portal)
    ? application?.portal[0]
    : application?.portal;
  if (
    !application ||
    !application.student_user_id ||
    portal?.access_model !== "subscription" ||
    portal.trader_id !== traderId
  ) {
    return NextResponse.json({ error: "Student not found in this academy." }, { status: 404 });
  }

  const plan = await getActivePlan(admin, application.portal_id, body.data.planId);
  if (!plan) {
    return NextResponse.json({ error: "That plan isn't available any more." }, { status: 400 });
  }

  const now = new Date();
  const { data: current } = await admin
    .from("student_subscriptions")
    .select("current_period_end")
    .eq("trader_id", traderId)
    .eq("portal_id", application.portal_id)
    .eq("student_user_id", application.student_user_id)
    .in("status", ["active", "cancelled", "payment_failed"])
    .gt("current_period_end", now.toISOString())
    .order("current_period_end", { ascending: false })
    .limit(1)
    .maybeSingle();
  const start = current?.current_period_end ? new Date(current.current_period_end) : now;
  const end = addBillingPeriod(start, plan.interval);

  const { data: subscription, error } = await admin
    .from("student_subscriptions")
    .insert({
      student_application_id: application.id,
      student_user_id: application.student_user_id,
      trader_id: traderId,
      portal_id: application.portal_id,
      plan_id: plan.id,
      status: "active",
      amount_cents: plan.amountCents,
      billing_interval: plan.interval,
      current_period_start: start.toISOString(),
      current_period_end: end.toISOString(),
    })
    .select("id")
    .single();
  if (error || !subscription) {
    return NextResponse.json({ error: "The plan could not be switched on." }, { status: 500 });
  }

  // Same as a card payment: a paying student counts as an approved member,
  // so they join All Students, groups and chats.
  await admin
    .from("student_applications")
    .update({ status: "verified" })
    .eq("id", application.id)
    .eq("trader_id", traderId)
    .neq("status", "verified");

  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: user.id,
    actor_role: "trader",
    action: "student.subscription.activated_manually",
    entity_type: "student_subscriptions",
    entity_id: subscription.id,
    metadata: {
      application_id: application.id,
      plan_id: plan.id,
      period_end: end.toISOString(),
      payment_proof_path: application.payment_proof_path ?? null,
    },
  });

  await notifyManualActivation(admin, subscription.id);

  return NextResponse.json({
    ok: true,
    subscription: { planId: plan.id, status: "active", periodEnd: end.toISOString() },
  });
}
