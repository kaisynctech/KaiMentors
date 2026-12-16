import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addBillingPeriod, nextPeriodStart, type BillingInterval } from "@/lib/billing-period";
import { cardLabel, type PaystackTransaction } from "@/lib/paystack";
import { recordReferralCommission } from "@/lib/referrals";
import { notifyPaymentReceived } from "@/lib/subscription-emails";

interface PaymentRow {
  id: string;
  subscription_id: string;
  kind: "first" | "renewal";
  amount_cents: number;
  currency: string;
  status: "pending" | "success" | "failed";
}

interface SubscriptionRow {
  id: string;
  student_application_id: string;
  student_user_id: string;
  portal_id: string;
  plan_id: string;
  amount_cents: number;
  status: string;
  billing_interval: BillingInterval;
  current_period_end: string | null;
}

export type ApplyResult =
  | { outcome: "activated" | "renewed"; subscriptionId: string }
  | { outcome: "already_done"; subscriptionId: string }
  | { outcome: "failed"; reason: string }
  | { outcome: "not_ours" }
  | { outcome: "not_final" };

/**
 * Records a Paystack charge we have just verified with Paystack's own API.
 * Safe to call more than once for the same reference (callback, webhook and
 * renewal job may all see it): only the first call changes anything.
 */
export async function applyPaystackTransaction(
  admin: SupabaseClient,
  tx: PaystackTransaction,
  now = new Date(),
): Promise<ApplyResult> {
  const { data: payment } = await admin
    .from("subscription_payments")
    .select("id,subscription_id,kind,amount_cents,currency,status")
    .eq("reference", tx.reference)
    .maybeSingle<PaymentRow>();
  if (!payment) return { outcome: "not_ours" };
  if (payment.status === "success") {
    return { outcome: "already_done", subscriptionId: payment.subscription_id };
  }

  if (tx.status !== "success") {
    if (tx.status === "failed" || tx.status === "reversed" || tx.status === "abandoned") {
      await admin
        .from("subscription_payments")
        .update({ status: "failed", failure_reason: (tx.gateway_response || tx.status).slice(0, 300) })
        .eq("id", payment.id)
        .eq("status", "pending");
      return { outcome: "failed", reason: tx.gateway_response || tx.status };
    }
    return { outcome: "not_final" };
  }

  if (tx.amount !== payment.amount_cents || tx.currency !== payment.currency) {
    await admin
      .from("subscription_payments")
      .update({ status: "failed", failure_reason: `amount_mismatch ${tx.amount} ${tx.currency}` })
      .eq("id", payment.id)
      .eq("status", "pending");
    console.warn("[paystack] amount mismatch", { reference: tx.reference, got: tx.amount, expected: payment.amount_cents });
    return { outcome: "failed", reason: "amount_mismatch" };
  }

  // Claim the payment. Whoever flips pending → success does the rest.
  const { data: claimed } = await admin
    .from("subscription_payments")
    .update({
      status: "success",
      paid_at: tx.paid_at ?? now.toISOString(),
      provider_fee_cents: typeof tx.fees === "number" ? tx.fees : null,
      failure_reason: null,
    })
    .eq("id", payment.id)
    .neq("status", "success")
    .select("id");
  if (!claimed || claimed.length === 0) {
    return { outcome: "already_done", subscriptionId: payment.subscription_id };
  }

  const { data: subscription } = await admin
    .from("student_subscriptions")
    .select("id,student_application_id,student_user_id,portal_id,plan_id,amount_cents,status,billing_interval,current_period_end")
    .eq("id", payment.subscription_id)
    .single<SubscriptionRow>();
  if (!subscription) return { outcome: "failed", reason: "subscription_missing" };

  const currentEnd = subscription.current_period_end ? new Date(subscription.current_period_end) : null;
  // Paying during a free trial keeps the trial days: the paid period starts when the trial ends.
  let start = payment.kind === "first" ? now : nextPeriodStart(currentEnd, now);
  if (payment.kind === "first") {
    const { data: trial } = await admin
      .from("student_subscriptions")
      .select("current_period_end")
      .eq("student_user_id", subscription.student_user_id)
      .eq("portal_id", subscription.portal_id)
      .eq("provider", "trial")
      .gt("current_period_end", now.toISOString())
      .order("current_period_end", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (trial?.current_period_end) start = new Date(trial.current_period_end);
  }
  const end = addBillingPeriod(start, subscription.billing_interval);

  await admin
    .from("student_subscriptions")
    .update({
      status: "active",
      current_period_start: start.toISOString(),
      current_period_end: end.toISOString(),
      renewal_attempts: 0,
      cancelled_at: null,
    })
    .eq("id", subscription.id);

  const auth = tx.authorization;
  if (auth?.authorization_code && auth.reusable && tx.customer?.email) {
    await admin.from("subscription_payment_methods").upsert({
      subscription_id: subscription.id,
      authorization_code: auth.authorization_code,
      customer_code: tx.customer.customer_code ?? null,
      email: tx.customer.email,
      card_label: cardLabel(auth),
      reusable: true,
      updated_at: now.toISOString(),
    });
  }

  if (payment.kind === "first") {
    // A paying student is an approved member (joins groups and chats). In XM
    // academies that lasts only while the plan does: see endLapsedSubscriptionAccess.
    await admin
      .from("student_applications")
      .update({ status: "verified", subscription_verified: true })
      .eq("id", subscription.student_application_id)
      .neq("status", "verified");

    // Only one plan renews at a time: stop renewing any older card plan in this academy.
    await admin
      .from("student_subscriptions")
      .update({ status: "cancelled", cancelled_at: now.toISOString() })
      .eq("student_user_id", subscription.student_user_id)
      .eq("portal_id", subscription.portal_id)
      .eq("provider", "paystack")
      .in("status", ["active", "payment_failed"])
      .neq("id", subscription.id);
  }

  await recordReferralCommission(admin, subscription, tx.reference);

  // Receipt to the student (and "new subscriber" to the mentor on a first payment).
  await notifyPaymentReceived(admin, subscription.id, {
    reference: tx.reference,
    amountCents: tx.amount,
    paidAt: tx.paid_at ?? now.toISOString(),
    renewal: payment.kind === "renewal",
  });

  return {
    outcome: payment.kind === "first" ? "activated" : "renewed",
    subscriptionId: subscription.id,
  };
}

/**
 * XM academies: a student who got access by paying (or by a free trial) goes
 * back to pending once no plan of theirs is running, so they leave groups and
 * chats and see the plans again. Students verified by XM or by the mentor are
 * never touched. Runs with the daily renewals.
 */
export async function endLapsedSubscriptionAccess(admin: SupabaseClient, now: Date) {
  const { data: candidates } = await admin
    .from("student_applications")
    .select("id,student_user_id,portal_id,broker_verified,portal:portals!inner(access_model)")
    .eq("subscription_verified", true)
    .eq("status", "verified")
    .eq("portal.access_model", "verification")
    .limit(500);
  let ended = 0;
  for (const application of candidates ?? []) {
    const { count } = await admin
      .from("student_subscriptions")
      .select("id", { count: "exact", head: true })
      .eq("student_user_id", application.student_user_id)
      .eq("portal_id", application.portal_id)
      .in("status", ["active", "cancelled", "payment_failed"])
      .gt("current_period_end", now.toISOString());
    if ((count ?? 0) > 0) continue;
    if (application.broker_verified) {
      // Verified with their broker since: keep their access, just stop tracking the plan.
      await admin.from("student_applications").update({ subscription_verified: false }).eq("id", application.id);
      continue;
    }
    const { error } = await admin
      .from("student_applications")
      .update({
        status: "pending",
        subscription_verified: false,
        status_reason: "Your plan has ended. Subscribe again or verify your trading account to get access back.",
      })
      .eq("id", application.id)
      .eq("subscription_verified", true);
    if (!error) ended += 1;
  }
  return ended;
}
