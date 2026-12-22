import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { emailConfigured, sendHtmlEmail } from "@/lib/email";
import { cardLabel, chargeAuthorization, verifyTransaction, type PaystackTransaction } from "@/lib/paystack";
import {
  PLATFORM_MAX_RENEWAL_ATTEMPTS,
  platformBillingState,
  platformPeriodFor,
} from "@/lib/platform-billing";
import {
  platformChargeSoonEmail,
  platformDueSoonEmail,
  platformLockedEmail,
  platformOverdueEmail,
  platformPaymentFailedEmail,
  platformReceiptEmail,
  type PlatformEmailFacts,
} from "@/lib/platform-billing-emails";
import type { EmailContent } from "@/lib/subscription-email-templates";

const DAY = 24 * 60 * 60 * 1000;

/** Reference prefixes for KaiMentors' own fee (never a student payment). */
export function platformReference(kind: "first" | "renewal", traderId: string, now: Date) {
  const short = traderId.replace(/-/g, "").slice(0, 12);
  return `km-${kind === "first" ? "pf" : "pr"}-${short}-${now.getTime().toString(36)}`;
}

interface PlatformSubscriptionRow {
  trader_id: string;
  status: string;
  billing_exempt: boolean;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
  monthly_amount_cents: number;
  renewal_attempts: number;
}

const SUB_COLUMNS =
  "trader_id,status,billing_exempt,trial_ends_at,current_period_ends_at,monthly_amount_cents,renewal_attempts";

export type PlatformApplyResult =
  | { outcome: "paid" | "already_done" }
  | { outcome: "failed"; reason: string }
  | { outcome: "not_ours" | "not_final" };

/**
 * Records a KaiMentors fee payment we've confirmed with Paystack's verify API.
 * Safe to call more than once (callback, webhook, renewal job): only the
 * first call that flips the payment to success extends the academy's period.
 */
export async function applyPlatformTransaction(
  admin: SupabaseClient,
  tx: PaystackTransaction,
  now = new Date(),
): Promise<PlatformApplyResult> {
  const { data: payment } = await admin
    .from("platform_billing_payments")
    .select("id,trader_id,kind,amount_cents,currency,status")
    .eq("reference", tx.reference)
    .maybeSingle();
  if (!payment) return { outcome: "not_ours" };
  if (payment.status === "success") return { outcome: "already_done" };

  if (tx.status !== "success") {
    if (tx.status === "failed" || tx.status === "reversed" || tx.status === "abandoned") {
      await admin
        .from("platform_billing_payments")
        .update({ status: "failed", failure_reason: (tx.gateway_response || tx.status).slice(0, 300) })
        .eq("id", payment.id)
        .eq("status", "pending");
      return { outcome: "failed", reason: tx.gateway_response || tx.status };
    }
    return { outcome: "not_final" };
  }
  if (tx.amount !== payment.amount_cents || tx.currency !== payment.currency) {
    await admin
      .from("platform_billing_payments")
      .update({ status: "failed", failure_reason: `amount_mismatch ${tx.amount} ${tx.currency}` })
      .eq("id", payment.id)
      .eq("status", "pending");
    return { outcome: "failed", reason: "amount_mismatch" };
  }

  const { data: sub } = await admin
    .from("subscriptions")
    .select(SUB_COLUMNS)
    .eq("trader_id", payment.trader_id)
    .maybeSingle<PlatformSubscriptionRow>();
  if (!sub) return { outcome: "failed", reason: "subscription_missing" };
  const period = platformPeriodFor(sub.current_period_ends_at, now);

  const { data: claimed } = await admin
    .from("platform_billing_payments")
    .update({
      status: "success",
      paid_at: tx.paid_at ?? now.toISOString(),
      provider_fee_cents: typeof tx.fees === "number" ? tx.fees : null,
      failure_reason: null,
      period_start: period.start.toISOString(),
      period_end: period.end.toISOString(),
    })
    .eq("id", payment.id)
    .neq("status", "success")
    .select("id");
  if (!claimed || claimed.length === 0) return { outcome: "already_done" };

  await admin
    .from("subscriptions")
    .update({
      status: "active",
      current_period_ends_at: period.end.toISOString(),
      billing_provider: "paystack",
      renewal_attempts: 0,
      updated_at: now.toISOString(),
    })
    .eq("trader_id", payment.trader_id);

  const auth = tx.authorization;
  if (auth?.authorization_code && auth.reusable && tx.customer?.email) {
    await admin.from("platform_billing_cards").upsert({
      trader_id: payment.trader_id,
      authorization_code: auth.authorization_code,
      email: tx.customer.email,
      card_label: cardLabel(auth),
      reusable: true,
      updated_at: now.toISOString(),
    });
  }

  await admin.from("audit_logs").insert({
    trader_id: payment.trader_id,
    actor_role: "system",
    action: "platform_billing.paid",
    entity_type: "platform_billing_payments",
    entity_id: payment.id,
    metadata: { reference: tx.reference, amount_cents: tx.amount, period_end: period.end.toISOString() },
  });

  await safely("receipt", async () => {
    const facts = await loadFacts(admin, payment.trader_id);
    if (!facts) return;
    await sendOnce(admin, payment.trader_id, "receipt", tx.reference, facts.email, platformReceiptEmail(facts.facts, {
      amountCents: tx.amount,
      reference: tx.reference,
      paidAt: tx.paid_at ?? now.toISOString(),
      periodStart: period.start.toISOString(),
      periodEnd: period.end.toISOString(),
    }));
  });

  return { outcome: "paid" };
}

/** Daily: charge saved cards whose month ends within a day. */
export async function runPlatformRenewals(admin: SupabaseClient, now = new Date()) {
  const summary = { due: 0, renewed: 0, failed: 0, pending: 0 };
  const dueBy = new Date(now.getTime() + DAY).toISOString();
  const retryAfter = new Date(now.getTime() - 20 * 60 * 60 * 1000).toISOString();

  const { data: due } = await admin
    .from("subscriptions")
    .select(`${SUB_COLUMNS},last_renewal_attempt_at`)
    .eq("billing_exempt", false)
    .eq("status", "active")
    .eq("billing_provider", "paystack")
    .not("current_period_ends_at", "is", null)
    .lte("current_period_ends_at", dueBy)
    .lt("renewal_attempts", PLATFORM_MAX_RENEWAL_ATTEMPTS)
    .or(`last_renewal_attempt_at.is.null,last_renewal_attempt_at.lt.${retryAfter}`)
    .limit(100)
    .returns<(PlatformSubscriptionRow & { last_renewal_attempt_at: string | null })[]>();
  summary.due = due?.length ?? 0;

  for (const sub of due ?? []) {
    const { data: claimed } = await admin
      .from("subscriptions")
      .update({ last_renewal_attempt_at: now.toISOString(), renewal_attempts: sub.renewal_attempts + 1 })
      .eq("trader_id", sub.trader_id)
      .eq("renewal_attempts", sub.renewal_attempts)
      .select("trader_id");
    if (!claimed || claimed.length === 0) continue;
    const attempt = sub.renewal_attempts + 1;

    const { data: card } = await admin
      .from("platform_billing_cards")
      .select("authorization_code,email,reusable")
      .eq("trader_id", sub.trader_id)
      .maybeSingle();
    if (!card?.reusable) {
      summary.failed += 1;
      await notifyFailed(admin, sub.trader_id, attempt);
      continue;
    }

    const reference = platformReference("renewal", sub.trader_id, now);
    await admin.from("platform_billing_payments").insert({
      trader_id: sub.trader_id,
      reference,
      kind: "renewal",
      amount_cents: sub.monthly_amount_cents,
    });
    try {
      const charge = await chargeAuthorization({
        authorizationCode: card.authorization_code,
        email: card.email,
        amountCents: sub.monthly_amount_cents,
        reference,
        metadata: { kind: "platform_fee", trader_id: sub.trader_id },
      });
      const verified = await verifyTransaction(reference);
      const tx = verified.ok && verified.data ? verified.data : charge.data;
      const result = tx ? await applyPlatformTransaction(admin, tx, now) : { outcome: "not_final" as const };
      if (result.outcome === "paid" || result.outcome === "already_done") {
        summary.renewed += 1;
      } else if (result.outcome === "failed" || !charge.ok) {
        summary.failed += 1;
        if (!charge.ok) {
          await admin
            .from("platform_billing_payments")
            .update({ status: "failed", failure_reason: charge.message.slice(0, 300) })
            .eq("reference", reference)
            .eq("status", "pending");
        }
        await notifyFailed(admin, sub.trader_id, attempt);
      } else {
        summary.pending += 1;
      }
    } catch (error) {
      summary.failed += 1;
      console.warn("[platform-billing] renewal error", {
        traderId: sub.trader_id,
        error: error instanceof Error ? error.message : error,
      });
    }
  }
  return summary;
}

/**
 * Daily emails to academy owners: "due soon" (7 days and 1 day before) when
 * no card is saved, "we'll charge" 3 days before when one is, "overdue" once
 * the period ends unpaid, and "locked" when the grace days run out.
 */
export async function sendPlatformBillingEmails(admin: SupabaseClient, now = new Date()) {
  const summary = { dueSoon: 0, chargeSoon: 0, overdue: 0, locked: 0 };
  if (!emailConfigured()) return summary;

  const { data: subs } = await admin
    .from("subscriptions")
    .select(SUB_COLUMNS)
    .eq("billing_exempt", false)
    .eq("status", "active")
    .not("current_period_ends_at", "is", null)
    .lte("current_period_ends_at", new Date(now.getTime() + 8 * DAY).toISOString())
    .gt("current_period_ends_at", new Date(now.getTime() - 9 * DAY).toISOString())
    .limit(500)
    .returns<PlatformSubscriptionRow[]>();

  for (const sub of subs ?? []) {
    await safely("billing email", async () => {
      const { data: trader } = await admin.from("traders").select("environment").eq("id", sub.trader_id).maybeSingle();
      const state = platformBillingState(
        {
          environment: trader?.environment ?? null,
          status: sub.status,
          billingExempt: sub.billing_exempt,
          trialEndsAt: sub.trial_ends_at,
          currentPeriodEndsAt: sub.current_period_ends_at,
        },
        now,
      );
      if (state.phase === "free" || !state.dueAt) return;
      const dueMs = new Date(state.dueAt).getTime() - now.getTime();
      const key = state.dueAt;
      const loaded = await loadFacts(admin, sub.trader_id);
      if (!loaded) return;
      const { facts, email } = loaded;

      if (state.phase === "paid") {
        if (facts.cardLabel) {
          if (dueMs <= 3 * DAY && (await sendOnce(admin, sub.trader_id, "charge_soon", key, email, platformChargeSoonEmail(facts)))) {
            summary.chargeSoon += 1;
          }
        } else if (dueMs <= 1 * DAY) {
          if (await sendOnce(admin, sub.trader_id, "due_soon_1", key, email, platformDueSoonEmail(facts))) summary.dueSoon += 1;
        } else if (dueMs <= 7 * DAY) {
          if (await sendOnce(admin, sub.trader_id, "due_soon_7", key, email, platformDueSoonEmail(facts))) summary.dueSoon += 1;
        }
      } else if (state.phase === "grace") {
        if (await sendOnce(admin, sub.trader_id, "overdue", key, email, platformOverdueEmail(facts))) summary.overdue += 1;
      } else if (state.phase === "locked") {
        if (await sendOnce(admin, sub.trader_id, "locked", key, email, platformLockedEmail(facts))) summary.locked += 1;
      }
    });
  }
  return summary;
}

async function notifyFailed(admin: SupabaseClient, traderId: string, attempt: number) {
  await safely("payment failed", async () => {
    const loaded = await loadFacts(admin, traderId);
    if (!loaded) return;
    await sendOnce(
      admin,
      traderId,
      "payment_failed",
      `${loaded.facts.dueAt ?? ""}#${attempt}`,
      loaded.email,
      platformPaymentFailedEmail(loaded.facts, Math.max(0, PLATFORM_MAX_RENEWAL_ATTEMPTS - attempt)),
    );
  });
}

function siteUrl() {
  return (process.env.NEXT_PUBLIC_SITE_URL ?? "https://mentors.kaisyncgroup.com").replace(/\/$/, "");
}

async function loadFacts(
  admin: SupabaseClient,
  traderId: string,
): Promise<{ facts: PlatformEmailFacts; email: string | null } | null> {
  const [{ data: trader }, { data: sub }, { data: card }, { data: portal }] = await Promise.all([
    admin.from("traders").select("display_name,owner_user_id,environment").eq("id", traderId).maybeSingle(),
    admin.from("subscriptions").select(SUB_COLUMNS).eq("trader_id", traderId).maybeSingle<PlatformSubscriptionRow>(),
    admin.from("platform_billing_cards").select("card_label,reusable").eq("trader_id", traderId).maybeSingle(),
    admin.from("portals").select("portal_name").eq("trader_id", traderId).order("created_at", { ascending: true }).limit(1).maybeSingle(),
  ]);
  if (!trader || !sub) return null;
  const { data: owner } = trader.owner_user_id
    ? await admin.from("profiles").select("email,full_name").eq("id", trader.owner_user_id).maybeSingle()
    : { data: null };
  const state = platformBillingState({
    environment: trader.environment ?? null,
    status: sub.status,
    billingExempt: sub.billing_exempt,
    trialEndsAt: sub.trial_ends_at,
    currentPeriodEndsAt: sub.current_period_ends_at,
  });
  const billingPath = "/dashboard/settings?tab=billing";
  return {
    email: owner?.email ?? null,
    facts: {
      academyName: portal?.portal_name || trader.display_name || "your academy",
      ownerName: owner?.full_name?.trim().split(/\s+/)[0] || "there",
      amountCents: sub.monthly_amount_cents,
      dueAt: state.dueAt,
      lockAt: state.lockAt,
      cardLabel: card?.reusable ? (card.card_label ?? "saved card") : null,
      billingUrl: `${siteUrl()}/api/workspace/goto?traderId=${encodeURIComponent(traderId)}&next=${encodeURIComponent(billingPath)}`,
      // Billing is in rand from a South African company: always SA dates.
      timeZone: "Africa/Johannesburg",
    },
  };
}

async function sendOnce(
  admin: SupabaseClient,
  traderId: string,
  kind: string,
  key: string,
  to: string | null,
  content: EmailContent,
): Promise<boolean> {
  if (!to || !emailConfigured()) return false;
  const { data: claimed, error } = await admin
    .from("platform_billing_emails")
    .insert({ trader_id: traderId, kind, dedupe_key: key })
    .select("id")
    .maybeSingle();
  if (error || !claimed) return false;
  try {
    await sendHtmlEmail({ to, ...content });
    return true;
  } catch (sendError) {
    await admin.from("platform_billing_emails").delete().eq("id", claimed.id);
    console.warn("[platform-billing] email failed", { traderId, kind, error: sendError instanceof Error ? sendError.message : sendError });
    return false;
  }
}

async function safely(label: string, work: () => Promise<unknown>) {
  try {
    await work();
  } catch (error) {
    console.warn(`[platform-billing] ${label} failed`, error instanceof Error ? error.message : error);
  }
}
