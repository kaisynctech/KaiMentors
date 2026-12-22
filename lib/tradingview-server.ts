import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  TRADINGVIEW_MAX_POSTS_PER_HOUR,
  alertDedupeKey,
  alertHeadline,
  alertMessageBody,
  type TradingViewAlert,
} from "@/lib/tradingview-alert";
import { sendWebPushToTraderStudents } from "@/lib/web-push";

export function hashTradingViewSecret(secret: string) {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

export function newTradingViewSecret() {
  return `tv_${randomBytes(24).toString("base64url")}`;
}

export type AlertOutcome =
  | { status: "unauthorized" }
  | { status: "posted" | "logged" | "duplicate" | "rate_limited" | "failed"; alertId: string | null };

/** Stores one alert for the academy that owns the secret, and posts it to students when that is switched on. */
export async function receiveTradingViewAlert(alert: TradingViewAlert): Promise<AlertOutcome> {
  const admin = createAdminClient();
  if (!admin) return { status: "failed", alertId: null };

  const { data: hook } = await admin
    .from("tradingview_webhooks")
    .select("trader_id,post_to_students")
    .eq("secret_hash", hashTradingViewSecret(alert.secret))
    .maybeSingle();
  if (!hook) return { status: "unauthorized" };
  const traderId = hook.trader_id as string;

  let status: "posted" | "logged" | "rate_limited" = alert.test || !hook.post_to_students ? "logged" : "posted";
  if (status === "posted") {
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    const { count } = await admin
      .from("tradingview_alerts")
      .select("id", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .eq("status", "posted")
      .gte("received_at", since);
    if ((count ?? 0) >= TRADINGVIEW_MAX_POSTS_PER_HOUR) status = "rate_limited";
  }

  const { data: row, error } = await admin
    .from("tradingview_alerts")
    .insert({
      trader_id: traderId,
      symbol: alert.symbol,
      timeframe: alert.timeframe,
      direction: alert.direction,
      price: alert.price,
      stop: alert.stop,
      target: alert.target,
      indicator: alert.indicator,
      note: alert.note,
      alert_time: alert.time,
      is_test: alert.test,
      status,
      dedupe_key: alertDedupeKey(alert),
    })
    .select("id")
    .single();

  await admin
    .from("tradingview_webhooks")
    .update({ last_alert_at: new Date().toISOString() })
    .eq("trader_id", traderId);

  if (error) {
    // 23505: the same bar and side came in already.
    return { status: error.code === "23505" ? "duplicate" : "failed", alertId: null };
  }
  const alertId = row.id as string;
  if (status !== "posted") return { status, alertId };

  const { data: posted, error: postError } = await admin.rpc("post_tradingview_alert", {
    target_trader_id: traderId,
    target_body: alertMessageBody(alert),
  });
  const result = Array.isArray(posted) ? posted[0] : posted;
  if (postError || !result?.message_id) {
    console.error("TradingView alert could not be posted:", postError);
    await admin.from("tradingview_alerts").update({ status: "failed" }).eq("id", alertId);
    return { status: "failed", alertId };
  }

  await admin
    .from("tradingview_alerts")
    .update({ message_id: result.message_id, conversation_id: result.conversation_id })
    .eq("id", alertId);

  try {
    const { data: portal } = await admin
      .from("portals")
      .select("portal_name,slug")
      .eq("trader_id", traderId)
      .maybeSingle();
    const slug = typeof portal?.slug === "string" ? portal.slug : null;
    const conversationId = result.conversation_id as string;
    await sendWebPushToTraderStudents({
      traderId,
      portalSlug: slug,
      iconUrl: `/api/pwa/icon/192${slug ? `?portal=${encodeURIComponent(slug)}` : ""}`,
      payload: {
        title: portal?.portal_name ?? "Academy",
        body: `Signal: ${alertHeadline(alert)}`,
        url: `/student/messages?${slug ? `portal=${encodeURIComponent(slug)}&` : ""}conversation=${encodeURIComponent(conversationId)}`,
        tag: `tradingview-${alertId}`,
      },
    });
  } catch (pushError) {
    console.error("TradingView alert push failed:", pushError);
  }

  return { status: "posted", alertId };
}
