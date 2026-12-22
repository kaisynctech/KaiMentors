import { NextResponse } from "next/server";
import { MAX_RENEWAL_ATTEMPTS, paystackReference } from "@/lib/billing-period";
import { chargeRoutingFor } from "@/lib/academy-payouts-server";
import { chargeAuthorization, paystackConfigured, verifyTransaction } from "@/lib/paystack";
import { applyPaystackTransaction, endLapsedSubscriptionAccess } from "@/lib/subscription-billing";
import { notifyPaymentFailed, sendUpcomingReminders } from "@/lib/subscription-emails";
import { platformFeeLive } from "@/lib/platform-billing";
import { runPlatformRenewals, sendPlatformBillingEmails } from "@/lib/platform-billing-server";
import { createAdminClient } from "@/lib/supabase/admin";

export const maxDuration = 300;

interface DueSubscription {
  id: string;
  trader_id: string;
  portal_id: string;
  student_user_id: string;
  amount_cents: number;
  status: string;
  renewal_attempts: number;
}

/**
 * Daily job (vercel.json): charges the saved card of each Paystack plan whose
 * period ends within the next day. Vercel sends CRON_SECRET as a bearer token.
 */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!paystackConfigured()) return NextResponse.json({ skipped: "paystack not set up" });

  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const now = new Date();
  const dueBy = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const retryAfter = new Date(now.getTime() - 20 * 60 * 60 * 1000).toISOString();

  const { data: due } = await admin
    .from("student_subscriptions")
    .select("id,trader_id,portal_id,student_user_id,amount_cents,status,renewal_attempts")
    .eq("provider", "paystack")
    .in("status", ["active", "payment_failed"])
    .lte("current_period_end", dueBy)
    .lt("renewal_attempts", MAX_RENEWAL_ATTEMPTS)
    .or(`last_renewal_attempt_at.is.null,last_renewal_attempt_at.lt.${retryAfter}`)
    .order("current_period_end", { ascending: true })
    .limit(100)
    .returns<DueSubscription[]>();

  const summary = { due: due?.length ?? 0, renewed: 0, failed: 0, noCard: 0, pending: 0 };

  for (const subscription of due ?? []) {
    // Claim this subscription for today's attempt before charging.
    const { data: claimed } = await admin
      .from("student_subscriptions")
      .update({
        last_renewal_attempt_at: now.toISOString(),
        renewal_attempts: subscription.renewal_attempts + 1,
      })
      .eq("id", subscription.id)
      .eq("renewal_attempts", subscription.renewal_attempts)
      .select("id");
    if (!claimed || claimed.length === 0) continue;

    const { data: card } = await admin
      .from("subscription_payment_methods")
      .select("authorization_code,email,reusable")
      .eq("subscription_id", subscription.id)
      .maybeSingle();
    if (!card?.reusable) {
      summary.noCard += 1;
      await admin.from("student_subscriptions").update({ status: "payment_failed" }).eq("id", subscription.id);
      await notifyPaymentFailed(admin, subscription.id, subscription.renewal_attempts + 1);
      continue;
    }

    const { routing, split } = await chargeRoutingFor(admin, subscription.trader_id, subscription.amount_cents);
    if (routing.kind === "not_set_up") {
      // The academy removed its payout account: don't charge into the wrong place.
      summary.failed += 1;
      await admin.from("student_subscriptions").update({ status: "payment_failed" }).eq("id", subscription.id);
      await notifyPaymentFailed(admin, subscription.id, subscription.renewal_attempts + 1);
      continue;
    }

    const reference = paystackReference("renewal", subscription.id, now);
    await admin.from("subscription_payments").insert({
      subscription_id: subscription.id,
      trader_id: subscription.trader_id,
      portal_id: subscription.portal_id,
      student_user_id: subscription.student_user_id,
      reference,
      kind: "renewal",
      amount_cents: subscription.amount_cents,
      platform_fee_cents: routing.feeCents,
      subaccount_code: split?.subaccount ?? null,
    });

    try {
      const charge = await chargeAuthorization({
        authorizationCode: card.authorization_code,
        email: card.email,
        amountCents: subscription.amount_cents,
        reference,
        metadata: { subscription_id: subscription.id, kind: "renewal" },
        split,
      });
      // Always confirm with the verify API before recording anything.
      const verified = await verifyTransaction(reference);
      const tx = verified.ok && verified.data ? verified.data : charge.data;
      const result = tx ? await applyPaystackTransaction(admin, tx, now) : { outcome: "not_final" as const };
      if (result.outcome === "renewed" || result.outcome === "already_done") {
        summary.renewed += 1;
      } else if (result.outcome === "failed" || !charge.ok) {
        summary.failed += 1;
        if (!charge.ok) {
          await admin
            .from("subscription_payments")
            .update({ status: "failed", failure_reason: charge.message.slice(0, 300) })
            .eq("reference", reference)
            .eq("status", "pending");
        }
        await admin.from("student_subscriptions").update({ status: "payment_failed" }).eq("id", subscription.id).neq("status", "cancelled");
        await notifyPaymentFailed(admin, subscription.id, subscription.renewal_attempts + 1);
      } else {
        // Still processing: the webhook will record it.
        summary.pending += 1;
      }
    } catch (error) {
      summary.failed += 1;
      console.warn("[paystack] renewal error", { subscriptionId: subscription.id, error: error instanceof Error ? error.message : error });
    }
  }

  // XM academies: students whose paid plan or free trial has run out lose access.
  const accessEnded = await endLapsedSubscriptionAccess(admin, new Date()).catch((error) => {
    console.warn("[subscriptions] lapse check failed", error instanceof Error ? error.message : error);
    return 0;
  });

  // Emails: renewal reminders 3 days ahead, and "trial ends soon" 2 days ahead.
  const reminders = await sendUpcomingReminders(admin, new Date()).catch((error) => {
    console.warn("[subscriptions] reminders failed", error instanceof Error ? error.message : error);
    return { renewalReminders: 0, trialReminders: 0 };
  });

  // KaiMentors' own monthly fee for each academy: renew saved cards, then email owners.
  // Skipped entirely until the fee is switched on: no charges, no emails.
  const feeLive = platformFeeLive();
  const platform = !feeLive
    ? "off"
    : await runPlatformRenewals(admin, new Date()).catch((error) => {
        console.warn("[platform-billing] renewals failed", error instanceof Error ? error.message : error);
        return null;
      });
  const platformEmails = !feeLive
    ? "off"
    : await sendPlatformBillingEmails(admin, new Date()).catch((error) => {
        console.warn("[platform-billing] emails failed", error instanceof Error ? error.message : error);
        return null;
      });

  return NextResponse.json({ ...summary, accessEnded, ...reminders, platform, platformEmails });
}
