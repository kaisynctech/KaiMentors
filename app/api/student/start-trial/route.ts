import { NextResponse } from "next/server";
import { notifyTrialStarted } from "@/lib/subscription-emails";
import { z } from "zod";
import { chargeRoutingFor } from "@/lib/academy-payouts-server";
import { getActivePlan } from "@/lib/academy-plans-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const schema = z.object({
  planId: z.string().trim().min(1).max(60),
  portalSlug: z.string().min(1),
});

const DAY = 24 * 60 * 60 * 1000;

/**
 * Starts a plan's free trial: full access for the trial days, no card needed.
 * One trial per student per academy, and only before they have ever paid.
 * When it ends they subscribe by card to keep access.
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const admin = createAdminClient();
  if (!supabase || !admin) return NextResponse.json({ error: "Service not available." }, { status: 503 });
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Please sign in." }, { status: 401 });

  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request." }, { status: 400 });

  const { data: application } = await admin
    .from("student_applications")
    .select("id,trader_id,portal_id,status,portal:portals!inner(id,slug,access_model,offer_subscriptions)")
    .eq("student_user_id", user.id)
    .eq("portal.slug", parsed.data.portalSlug)
    .order("submitted_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const portal = (Array.isArray(application?.portal) ? application?.portal[0] : application?.portal) as
    | { id: string; access_model: string; offer_subscriptions: boolean | null }
    | null
    | undefined;
  if (!application || !portal) {
    return NextResponse.json({ error: "No application found for this academy." }, { status: 404 });
  }
  if (application.status === "rejected" || (portal.access_model !== "subscription" && portal.offer_subscriptions !== true)) {
    return NextResponse.json({ error: "This academy doesn't offer plans." }, { status: 400 });
  }

  const plan = await getActivePlan(admin, portal.id, parsed.data.planId);
  if (!plan || plan.trialDays <= 0) {
    return NextResponse.json({ error: "This plan has no free trial." }, { status: 400 });
  }
  // After the trial they pay by card, so card payments must be on.
  const { routing } = await chargeRoutingFor(admin, application.trader_id, plan.amountCents);
  if (routing.kind === "not_set_up") {
    return NextResponse.json({ error: "This academy hasn't set up card payments yet." }, { status: 409 });
  }

  const { count: earlier } = await admin
    .from("student_subscriptions")
    .select("id", { count: "exact", head: true })
    .eq("student_user_id", user.id)
    .eq("portal_id", portal.id)
    .neq("status", "pending");
  if ((earlier ?? 0) > 0) {
    return NextResponse.json({ error: "You've already had a free trial or a plan here. Subscribe to continue." }, { status: 400 });
  }

  const now = new Date();
  const end = new Date(now.getTime() + plan.trialDays * DAY);
  const { data: trial, error } = await admin
    .from("student_subscriptions")
    .insert({
      student_application_id: application.id,
      student_user_id: user.id,
      trader_id: application.trader_id,
      portal_id: portal.id,
      plan_id: plan.id,
      status: "active",
      provider: "trial",
      amount_cents: plan.amountCents,
      billing_interval: plan.interval,
      current_period_start: now.toISOString(),
      current_period_end: end.toISOString(),
    })
    .select("id")
    .single();
  if (error || !trial) return NextResponse.json({ error: "The trial could not start. Try again." }, { status: 500 });

  // Like a paying student: an approved member for as long as the trial runs.
  await admin
    .from("student_applications")
    .update({ status: "verified", subscription_verified: true })
    .eq("id", application.id)
    .neq("status", "verified");

  await notifyTrialStarted(admin, trial.id);

  await admin.from("audit_logs").insert({
    trader_id: application.trader_id,
    actor_user_id: user.id,
    actor_role: "student",
    action: "student.subscription.trial_started",
    entity_type: "student_subscriptions",
    entity_id: trial.id,
    metadata: { plan_id: plan.id, trial_days: plan.trialDays, ends_at: end.toISOString() },
  });

  return NextResponse.json({ ok: true, endsAt: end.toISOString() });
}
