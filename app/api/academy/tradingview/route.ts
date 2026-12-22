import { NextResponse } from "next/server";
import { z } from "zod";
import { isSuperAdminUser } from "@/lib/entitlements";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashTradingViewSecret, newTradingViewSecret } from "@/lib/tradingview-server";
import { getMentorWorkspace } from "@/lib/workspace";

const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("new_secret") }),
  z.object({ action: z.literal("posting"), enabled: z.boolean() }),
]);

/** Owner settings for this academy's TradingView alerts: a new secret, or posting on/off. */
export async function POST(request: Request) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
  if (workspace.role !== "owner" && !(await isSuperAdminUser())) {
    return NextResponse.json({ error: "Only the academy owner can change this." }, { status: 403 });
  }
  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "That request is not valid." }, { status: 400 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "Service not available." }, { status: 503 });
  const traderId = workspace.traderId;
  const now = new Date().toISOString();

  if (parsed.data.action === "new_secret") {
    const secret = newTradingViewSecret();
    const { error } = await admin.from("tradingview_webhooks").upsert(
      {
        trader_id: traderId,
        secret_hash: hashTradingViewSecret(secret),
        secret_hint: secret.slice(-4),
        created_by: workspace.user.id,
        updated_at: now,
      },
      { onConflict: "trader_id" },
    );
    if (error) return NextResponse.json({ error: "Could not make a new secret." }, { status: 500 });
    await admin.from("audit_logs").insert({
      trader_id: traderId,
      actor_user_id: workspace.user.id,
      action: "tradingview.secret_created",
      entity_type: "tradingview_webhook",
      entity_id: traderId,
    });
    // Shown once. Only its hash is kept.
    return NextResponse.json({ ok: true, secret });
  }

  const { data, error } = await admin
    .from("tradingview_webhooks")
    .update({ post_to_students: parsed.data.enabled, updated_at: now })
    .eq("trader_id", traderId)
    .select("trader_id")
    .maybeSingle();
  if (error) return NextResponse.json({ error: "Could not save that." }, { status: 500 });
  if (!data) return NextResponse.json({ error: "Make a secret first." }, { status: 409 });
  await admin.from("audit_logs").insert({
    trader_id: traderId,
    actor_user_id: workspace.user.id,
    action: parsed.data.enabled ? "tradingview.posting_on" : "tradingview.posting_off",
    entity_type: "tradingview_webhook",
    entity_id: traderId,
  });
  return NextResponse.json({ ok: true, enabled: parsed.data.enabled });
}
