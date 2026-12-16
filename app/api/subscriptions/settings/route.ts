import { NextResponse } from "next/server";
import { z } from "zod";
import { isSuperAdminUser } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";

const schema = z.object({ offerSubscriptions: z.boolean() });

/** XM academies: let students who aren't XM-verified subscribe to a plan instead. */
export async function PATCH(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ ok: false, error: "Please sign in again." }, { status: 401 });
  const superAdmin = await isSuperAdminUser();
  if (workspace.role !== "owner" && !superAdmin) {
    return NextResponse.json({ ok: false, error: "Only the academy owner can change this." }, { status: 403 });
  }
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ ok: false, error: "Service not available." }, { status: 503 });

  const { error } = await admin
    .from("portals")
    .update({ offer_subscriptions: parsed.data.offerSubscriptions })
    .eq("id", workspace.portal.id)
    .eq("trader_id", workspace.traderId);
  if (error) return NextResponse.json({ ok: false, error: "Could not save. Try again." }, { status: 500 });

  await admin.from("audit_logs").insert({
    trader_id: workspace.traderId,
    actor_user_id: workspace.user.id,
    actor_role: superAdmin ? "super_admin" : "trader",
    action: parsed.data.offerSubscriptions ? "subscriptions.offer.enabled" : "subscriptions.offer.disabled",
    entity_type: "portals",
    entity_id: workspace.portal.id,
    metadata: {},
  });
  return NextResponse.json({ ok: true });
}
