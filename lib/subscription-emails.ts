import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { findPlan } from "@/lib/academy-plans";
import { getAcademyPlans } from "@/lib/academy-plans-server";
import { MAX_RENEWAL_ATTEMPTS, type BillingInterval } from "@/lib/billing-period";
import { activeCustomDomainForPortalSlug } from "@/lib/domains/portal-domain";
import { emailConfigured, sendHtmlEmail } from "@/lib/email";
import { createNotification } from "@/lib/notifications";
import {
  cancelledEmail,
  formatEmailDate,
  manualActivationEmail,
  mentorCancelledEmail,
  mentorNewSubscriberEmail,
  mentorPaymentFailedEmail,
  mentorTrialStartedEmail,
  paymentFailedEmail,
  receiptEmail,
  renewalReminderEmail,
  trialEndingEmail,
  trialStartedEmail,
  type EmailContent,
  type SubscriptionEmailFacts,
} from "@/lib/subscription-email-templates";

type EmailKind =
  | "receipt"
  | "manual_activation"
  | "trial_started"
  | "trial_ending"
  | "renewal_reminder"
  | "payment_failed"
  | "cancelled"
  | "mentor_new_subscriber"
  | "mentor_trial_started"
  | "mentor_cancelled"
  | "mentor_payment_failed";

interface SubscriptionRecord {
  id: string;
  trader_id: string;
  portal_id: string;
  student_user_id: string;
  student_application_id: string;
  plan_id: string;
  amount_cents: number;
  billing_interval: BillingInterval;
  current_period_end: string | null;
}

interface EmailContext {
  subscription: SubscriptionRecord;
  facts: SubscriptionEmailFacts;
  studentEmail: string | null;
  mentorEmail: string | null;
  mentorUserId: string | null;
}

const SUBSCRIPTION_COLUMNS =
  "id,trader_id,portal_id,student_user_id,student_application_id,plan_id,amount_cents,billing_interval,current_period_end";

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://mentors.kaisyncgroup.com").replace(/\/$/, "");
}

/** Everything an email about this subscription needs, from this academy only. */
async function loadContext(admin: SupabaseClient, subscriptionId: string): Promise<EmailContext | null> {
  const { data: subscription } = await admin
    .from("student_subscriptions")
    .select(SUBSCRIPTION_COLUMNS)
    .eq("id", subscriptionId)
    .maybeSingle<SubscriptionRecord>();
  if (!subscription) return null;

  const [{ data: portal }, { data: trader }, { data: application }, { data: student }, { data: card }, plans] =
    await Promise.all([
      admin.from("portals").select("portal_name,slug,trader_id").eq("id", subscription.portal_id).maybeSingle(),
      admin.from("traders").select("owner_user_id,timezone").eq("id", subscription.trader_id).maybeSingle(),
      admin
        .from("student_applications")
        .select("full_name")
        .eq("id", subscription.student_application_id)
        .eq("trader_id", subscription.trader_id)
        .maybeSingle(),
      admin.from("profiles").select("email,full_name").eq("id", subscription.student_user_id).maybeSingle(),
      admin.from("subscription_payment_methods").select("card_label").eq("subscription_id", subscription.id).maybeSingle(),
      getAcademyPlans(admin, subscription.portal_id, { includeArchived: true }),
    ]);
  // Never mix academies: the portal must belong to the subscription's academy.
  if (!portal || portal.trader_id !== subscription.trader_id) return null;

  const { data: mentor } = trader?.owner_user_id
    ? await admin.from("profiles").select("email").eq("id", trader.owner_user_id).maybeSingle()
    : { data: null };

  const hostname = await activeCustomDomainForPortalSlug(portal.slug).catch(() => null);
  const academyUrl = hostname
    ? `https://${hostname}/academy`
    : `${siteUrl()}/student?portal=${encodeURIComponent(portal.slug)}`;
  const mentorUrl = `${siteUrl()}/api/workspace/goto?traderId=${encodeURIComponent(subscription.trader_id)}&next=${encodeURIComponent("/dashboard/subscriptions")}`;
  const plan = findPlan(plans, subscription.plan_id);
  const studentName =
    application?.full_name?.trim() || student?.full_name?.trim() || student?.email?.split("@")[0] || "there";

  return {
    subscription,
    studentEmail: student?.email ?? null,
    mentorEmail: mentor?.email ?? null,
    mentorUserId: trader?.owner_user_id ?? null,
    facts: {
      academyName: portal.portal_name ?? "Your academy",
      studentName,
      planLabel: plan?.label ?? subscription.plan_id,
      amountCents: subscription.amount_cents,
      interval: subscription.billing_interval,
      periodEnd: subscription.current_period_end,
      cardLabel: card?.card_label ?? null,
      timeZone: trader?.timezone || "Africa/Johannesburg",
      academyUrl,
      mentorUrl,
    },
  };
}

/**
 * Sends one email at most once per (subscription, kind, key). The row is
 * claimed first so parallel callers (callback, webhook, daily job) can't both
 * send; if sending fails the claim is released so a later run can retry.
 */
async function sendOnce(
  admin: SupabaseClient,
  subscriptionId: string,
  kind: EmailKind,
  key: string,
  to: string | null,
  content: EmailContent,
): Promise<boolean> {
  if (!to || !emailConfigured()) return false;
  const { data: claimed, error } = await admin
    .from("subscription_emails")
    .insert({ subscription_id: subscriptionId, kind, dedupe_key: key })
    .select("id")
    .maybeSingle();
  if (error || !claimed) return false;
  try {
    await sendHtmlEmail({ to, ...content });
    return true;
  } catch (sendError) {
    await admin.from("subscription_emails").delete().eq("id", claimed.id);
    console.warn("[subscription-emails] send failed", {
      subscriptionId,
      kind,
      error: sendError instanceof Error ? sendError.message : sendError,
    });
    return false;
  }
}

/** Email failures must never break a payment, a cancel or the daily job. */
async function safely(label: string, work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    console.warn(`[subscription-emails] ${label} failed`, error instanceof Error ? error.message : error);
  }
}

async function bell(context: EmailContext, type: string, title: string, body: string) {
  if (!context.mentorUserId) return;
  await createNotification({
    userId: context.mentorUserId,
    traderId: context.subscription.trader_id,
    type,
    title,
    body,
    metadata: { subscriptionId: context.subscription.id },
  });
}

/** A card payment went through: receipt to the student; on a first payment, tell the mentor. */
export async function notifyPaymentReceived(
  admin: SupabaseClient,
  subscriptionId: string,
  payment: { reference: string; amountCents: number; paidAt: string; renewal: boolean },
) {
  await safely("payment received", async () => {
    const context = await loadContext(admin, subscriptionId);
    if (!context) return;
    await sendOnce(admin, subscriptionId, "receipt", payment.reference, context.studentEmail, receiptEmail(context.facts, payment));
    if (!payment.renewal) {
      await sendOnce(
        admin,
        subscriptionId,
        "mentor_new_subscriber",
        "",
        context.mentorEmail,
        mentorNewSubscriberEmail(context.facts),
      );
      await bell(context, "subscription_new", `New subscriber: ${context.facts.studentName}`, `${context.facts.planLabel} plan`);
    }
  });
}

/** The mentor switched a plan on by hand. */
export async function notifyManualActivation(admin: SupabaseClient, subscriptionId: string) {
  await safely("manual activation", async () => {
    const context = await loadContext(admin, subscriptionId);
    if (!context) return;
    await sendOnce(admin, subscriptionId, "manual_activation", "", context.studentEmail, manualActivationEmail(context.facts));
  });
}

/** A card-less free trial started. */
export async function notifyTrialStarted(admin: SupabaseClient, subscriptionId: string) {
  await safely("trial started", async () => {
    const context = await loadContext(admin, subscriptionId);
    if (!context) return;
    await sendOnce(admin, subscriptionId, "trial_started", "", context.studentEmail, trialStartedEmail(context.facts));
    await sendOnce(admin, subscriptionId, "mentor_trial_started", "", context.mentorEmail, mentorTrialStartedEmail(context.facts));
    await bell(
      context,
      "subscription_trial",
      `Free trial started: ${context.facts.studentName}`,
      `Ends ${formatEmailDate(context.facts.periodEnd, context.facts.timeZone)}`,
    );
  });
}

/** The student cancelled their card plan. */
export async function notifyCancelled(admin: SupabaseClient, subscriptionId: string) {
  await safely("cancelled", async () => {
    const context = await loadContext(admin, subscriptionId);
    if (!context) return;
    const key = new Date().toISOString().slice(0, 10);
    await sendOnce(admin, subscriptionId, "cancelled", key, context.studentEmail, cancelledEmail(context.facts));
    await sendOnce(admin, subscriptionId, "mentor_cancelled", key, context.mentorEmail, mentorCancelledEmail(context.facts));
    await bell(context, "subscription_cancelled", `Cancelled: ${context.facts.studentName}`, `${context.facts.planLabel} plan`);
  });
}

/** A renewal charge failed. The student hears every time; the mentor after the last try. */
export async function notifyPaymentFailed(admin: SupabaseClient, subscriptionId: string, attempt: number) {
  await safely("payment failed", async () => {
    const context = await loadContext(admin, subscriptionId);
    if (!context) return;
    const period = context.subscription.current_period_end ?? "";
    const attemptsLeft = Math.max(0, MAX_RENEWAL_ATTEMPTS - attempt);
    await sendOnce(
      admin,
      subscriptionId,
      "payment_failed",
      `${period}#${attempt}`,
      context.studentEmail,
      paymentFailedEmail(context.facts, { attemptsLeft }),
    );
    if (attemptsLeft === 0) {
      await sendOnce(admin, subscriptionId, "mentor_payment_failed", period, context.mentorEmail, mentorPaymentFailedEmail(context.facts));
      await bell(context, "subscription_failed", `Payment failed: ${context.facts.studentName}`, `${context.facts.planLabel} plan`);
    }
  });
}

const DAY = 24 * 60 * 60 * 1000;

/**
 * Daily: a reminder 3 days before each card renewal, and 2 days before a free
 * trial ends (only for students who haven't subscribed yet).
 */
export async function sendUpcomingReminders(admin: SupabaseClient, now: Date) {
  const summary = { renewalReminders: 0, trialReminders: 0 };
  if (!emailConfigured()) return summary;

  const { data: renewing } = await admin
    .from("student_subscriptions")
    .select("id,current_period_end")
    .eq("provider", "paystack")
    .eq("status", "active")
    .gt("current_period_end", new Date(now.getTime() + 2 * DAY).toISOString())
    .lte("current_period_end", new Date(now.getTime() + 4 * DAY).toISOString())
    .limit(500);
  for (const row of renewing ?? []) {
    await safely("renewal reminder", async () => {
      const context = await loadContext(admin, row.id);
      if (!context) return;
      const sent = await sendOnce(
        admin,
        row.id,
        "renewal_reminder",
        row.current_period_end ?? "",
        context.studentEmail,
        renewalReminderEmail(context.facts),
      );
      if (sent) summary.renewalReminders += 1;
    });
  }

  const { data: trials } = await admin
    .from("student_subscriptions")
    .select("id,student_user_id,portal_id,current_period_end")
    .eq("provider", "trial")
    .eq("status", "active")
    .gt("current_period_end", now.toISOString())
    .lte("current_period_end", new Date(now.getTime() + 2 * DAY).toISOString())
    .limit(500);
  for (const row of trials ?? []) {
    await safely("trial reminder", async () => {
      const { count } = await admin
        .from("student_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("student_user_id", row.student_user_id)
        .eq("portal_id", row.portal_id)
        .eq("provider", "paystack")
        .eq("status", "active");
      if ((count ?? 0) > 0) return;
      const context = await loadContext(admin, row.id);
      if (!context) return;
      const sent = await sendOnce(admin, row.id, "trial_ending", "", context.studentEmail, trialEndingEmail(context.facts));
      if (sent) summary.trialReminders += 1;
    });
  }
  return summary;
}
