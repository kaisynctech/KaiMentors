import { NextResponse } from "next/server";
import { z } from "zod";
import { notifyCancelled } from "@/lib/subscription-emails";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

const bodySchema = z.object({ portalSlug: z.string().min(1).max(120) });

/**
 * Stops a card plan from renewing. Access continues until the end of the
 * period already paid for. Nothing to tell Paystack: renewals are charged by
 * our own daily job, which skips cancelled plans.
 */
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

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Service not available." }, { status: 503 });
  }

  const { data: portal } = await admin
    .from("portals")
    .select("id")
    .eq("slug", parsed.data.portalSlug)
    .maybeSingle();
  if (!portal) {
    return NextResponse.json({ error: "Academy not found." }, { status: 404 });
  }

  const { data: subscription } = await admin
    .from("student_subscriptions")
    .select("id,current_period_end")
    .eq("student_user_id", user.id)
    .eq("portal_id", portal.id)
    .eq("provider", "paystack")
    .in("status", ["active", "payment_failed"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (!subscription) {
    return NextResponse.json({ error: "No card subscription to cancel." }, { status: 404 });
  }

  await admin
    .from("student_subscriptions")
    .update({ status: "cancelled", cancelled_at: new Date().toISOString() })
    .eq("id", subscription.id)
    .eq("student_user_id", user.id);
  await notifyCancelled(admin, subscription.id);

  return NextResponse.json({
    status: "cancelled",
    currentPeriodEnd: subscription.current_period_end,
  });
}
