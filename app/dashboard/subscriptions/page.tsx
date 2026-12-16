import { CalendarClock, Repeat, Users, Wallet } from "lucide-react";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MetricCard } from "@/components/metric-card";
import { SubscriptionsDashboard, type PaymentLine, type SubscriberLine } from "@/components/subscriptions-dashboard";
import { PayoutSettings } from "@/components/payout-settings";
import { bankCheckBalance, getPayoutAccount } from "@/lib/academy-payouts-server";
import { listSouthAfricanBanks, paystackConfigured } from "@/lib/paystack";
import { PLAN_COLUMNS, toAcademyPlan, type PlanRow } from "@/lib/academy-plans-server";
import { formatPlanAmount } from "@/lib/academy-plans";
import { isSuperAdminUser } from "@/lib/entitlements";
import { DEFAULT_PLATFORM_FEE_PERCENT, FREE_BANK_CHECKS } from "@/lib/payout-split";
import { buildSubscriptionReport, receivedCents, startOfMonthIn } from "@/lib/subscription-report";
import { createAdminClient } from "@/lib/supabase/admin";
import { getMentorWorkspace } from "@/lib/workspace";
import { brokerLabel } from "@/lib/broker-label";
import styles from "./subscriptions.module.css";

export const dynamic = "force-dynamic";

interface SubscriptionRow {
  id: string;
  student_user_id: string;
  student_application_id: string | null;
  plan_id: string;
  status: string;
  provider: string | null;
  amount_cents: number | null;
  billing_interval: string | null;
  current_period_end: string | null;
  created_at: string;
}

interface PaymentRow {
  subscription_id: string;
  kind: string;
  amount_cents: number;
  platform_fee_cents: number | null;
  provider_fee_cents: number | null;
  paid_at: string | null;
}

export default async function SubscriptionsPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; check_fee?: string }>;
}) {
  const params = await searchParams;
  const workspace = await getMentorWorkspace();
  if (!workspace) redirect("/login");
  const { traderId, displayName, portal } = workspace;
  const admin = createAdminClient();
  if (!admin) redirect("/dashboard");

  const now = new Date();
  const monthStart = startOfMonthIn(workspace.timezone || "Africa/Johannesburg", now);

  const { data: portalSettings } = await admin
    .from("portals")
    .select("offer_subscriptions")
    .eq("id", portal.id)
    .maybeSingle();
  const offerSubscriptions = Boolean(portalSettings?.offer_subscriptions);
  const { data: brokerRows } = await admin
    .from("trader_broker_accounts")
    .select("broker:brokers(name)")
    .eq("trader_id", traderId)
    .eq("is_active", true);
  const verifiedWith = brokerLabel(
    (brokerRows ?? []).map((row) => {
      const broker = Array.isArray(row.broker) ? row.broker[0] : row.broker;
      return (broker as { name?: string } | null)?.name;
    }),
  );

  const [planResult, subscriptionResult, paymentResult, payoutAccount, superAdmin] = await Promise.all([
    admin
      .from("student_subscription_plans")
      .select(PLAN_COLUMNS)
      .eq("trader_id", traderId)
      .eq("portal_id", portal.id)
      .order("sort_order")
      .order("created_at"),
    admin
      .from("student_subscriptions")
      .select(
        "id,student_user_id,student_application_id,plan_id,status,provider,amount_cents,billing_interval,current_period_end,created_at",
      )
      .eq("trader_id", traderId)
      .eq("portal_id", portal.id)
      .neq("status", "pending")
      .order("created_at", { ascending: false })
      .limit(5000),
    admin
      .from("subscription_payments")
      .select("subscription_id,kind,amount_cents,platform_fee_cents,provider_fee_cents,paid_at")
      .eq("trader_id", traderId)
      .eq("portal_id", portal.id)
      .eq("status", "success")
      .order("paid_at", { ascending: false })
      .limit(10000),
    getPayoutAccount(admin, traderId),
    isSuperAdminUser(),
  ]);

  const planRows = (planResult.data ?? []) as PlanRow[];
  const plans = planRows.map((row) => ({ ...toAcademyPlan(row), rowId: row.id }));
  const subscriptions = (subscriptionResult.data ?? []) as SubscriptionRow[];
  const payments = (paymentResult.data ?? []) as PaymentRow[];

  const ownAcademyAccount = payoutAccount?.mode === "platform";
  const feePercent = ownAcademyAccount
    ? 0
    : Number(payoutAccount?.platform_fee_percent ?? DEFAULT_PLATFORM_FEE_PERCENT);
  const cardPaymentsOn = ownAcademyAccount || payoutAccount?.verification_status === "verified";
  const canEdit = workspace.role === "owner" || superAdmin;

  // Payouts live here too, so plans, subscribers and the bank account are in one place.
  const paystackReady = paystackConfigured();
  const [banks, checks] = await Promise.all([
    paystackReady && !ownAcademyAccount ? listSouthAfricanBanks() : Promise.resolve([]),
    bankCheckBalance(admin, traderId),
  ]);
  const checkFee = params?.check_fee;
  const payouts = (
    <PayoutSettings
      account={
        payoutAccount
          ? {
              holderName: payoutAccount.account_name || payoutAccount.business_name,
              bankName: payoutAccount.bank_name,
              bankCode: payoutAccount.bank_code,
              accountLast4: payoutAccount.account_last4,
              accountType: payoutAccount.account_type,
              status: payoutAccount.verification_status,
              method: payoutAccount.verification_method,
              verifiedAt: payoutAccount.verified_at,
              reviewNote: payoutAccount.review_note,
            }
          : null
      }
      banks={banks}
      canEdit={canEdit}
      checkFeeResult={checkFee === "paid" || checkFee === "failed" || checkFee === "pending" ? checkFee : null}
      checksLeft={checks.left}
      feePercent={payoutAccount ? Number(payoutAccount.platform_fee_percent) : DEFAULT_PLATFORM_FEE_PERCENT}
      freeChecksUsed={Math.min(checks.used, FREE_BANK_CHECKS)}
      mode={payoutAccount?.mode ?? null}
      paystackReady={paystackReady}
    />
  );
  // Until the bank account is verified, open straight on Payouts.
  const initialView =
    params?.view === "payouts" || params?.view === "plans" || params?.view === "subscribers" || params?.view === "payments"
      ? params.view
      : !cardPaymentsOn
        ? "payouts"
        : undefined;

  const report = buildSubscriptionReport({
    now,
    monthStart,
    feePercent,
    subscriptions: subscriptions.map((sub) => ({
      id: sub.id,
      studentUserId: sub.student_user_id,
      planId: sub.plan_id,
      status: sub.status,
      provider: sub.provider ?? "manual",
      amountCents: sub.amount_cents ?? 0,
      interval: sub.billing_interval === "year" ? "year" : "month",
      periodEnd: sub.current_period_end,
      createdAt: sub.created_at,
    })),
    payments: payments.map((payment) => ({
      subscriptionId: payment.subscription_id,
      amountCents: payment.amount_cents,
      platformFeeCents: payment.platform_fee_cents ?? 0,
      providerFeeCents: payment.provider_fee_cents,
      paidAt: payment.paid_at,
    })),
  });

  // Who the students are: their name on the application, their sign-in email.
  const studentIds = [...new Set(subscriptions.map((sub) => sub.student_user_id))];
  const applicationIds = [...new Set(subscriptions.map((sub) => sub.student_application_id).filter(Boolean))] as string[];
  const [applicationResult, profileResult, cardResult] = await Promise.all([
    applicationIds.length
      ? admin.from("student_applications").select("id,student_user_id,full_name").eq("trader_id", traderId).in("id", applicationIds)
      : Promise.resolve({ data: [] as Array<{ id: string; student_user_id: string; full_name: string | null }> }),
    studentIds.length
      ? admin.from("profiles").select("id,full_name,email").in("id", studentIds)
      : Promise.resolve({ data: [] as Array<{ id: string; full_name: string | null; email: string | null }> }),
    report.rows.length
      ? admin
          .from("subscription_payment_methods")
          .select("subscription_id,card_label")
          .in("subscription_id", report.rows.map((row) => row.subscriptionId))
      : Promise.resolve({ data: [] as Array<{ subscription_id: string; card_label: string | null }> }),
  ]);
  const nameByStudent = new Map<string, string>();
  for (const application of applicationResult.data ?? []) {
    if (application.full_name?.trim()) nameByStudent.set(application.student_user_id, application.full_name.trim());
  }
  const emailByStudent = new Map<string, string>();
  for (const profile of profileResult.data ?? []) {
    if (!nameByStudent.has(profile.id) && profile.full_name?.trim()) nameByStudent.set(profile.id, profile.full_name.trim());
    if (profile.email) emailByStudent.set(profile.id, profile.email);
  }
  const cardBySubscription = new Map((cardResult.data ?? []).map((card) => [card.subscription_id, card.card_label]));
  const studentOfSubscription = new Map(subscriptions.map((sub) => [sub.id, sub]));

  const subscribers: SubscriberLine[] = report.rows.map((row) => ({
    ...row,
    name: nameByStudent.get(row.studentUserId) ?? emailByStudent.get(row.studentUserId) ?? "Student",
    email: emailByStudent.get(row.studentUserId) ?? null,
    cardLabel: cardBySubscription.get(row.subscriptionId) ?? null,
  }));

  const paymentLines: PaymentLine[] = [
    ...payments
      .filter((payment) => payment.paid_at && new Date(payment.paid_at) >= monthStart)
      .map((payment) => {
        const sub = studentOfSubscription.get(payment.subscription_id);
        return {
          at: payment.paid_at as string,
          studentName: sub ? nameByStudent.get(sub.student_user_id) ?? emailByStudent.get(sub.student_user_id) ?? "Student" : "Student",
          planId: sub?.plan_id ?? "",
          method: payment.kind === "renewal" ? "Card renewal" : "Card",
          amountCents: payment.amount_cents,
          receivedCents: receivedCents({
            subscriptionId: payment.subscription_id,
            amountCents: payment.amount_cents,
            platformFeeCents: payment.platform_fee_cents ?? 0,
            providerFeeCents: payment.provider_fee_cents,
            paidAt: payment.paid_at,
          }),
        };
      }),
    ...subscriptions
      .filter((sub) => (sub.provider ?? "manual") !== "paystack" && new Date(sub.created_at) >= monthStart)
      .map((sub) => ({
        at: sub.created_at,
        studentName: nameByStudent.get(sub.student_user_id) ?? emailByStudent.get(sub.student_user_id) ?? "Student",
        planId: sub.plan_id,
        method: "EFT, switched on by you",
        amountCents: sub.amount_cents ?? 0,
        receivedCents: sub.amount_cents ?? 0,
      })),
  ].sort((a, b) => b.at.localeCompare(a.at));

  const monthName = new Intl.DateTimeFormat("en-ZA", {
    month: "long",
    timeZone: workspace.timezone || "Africa/Johannesburg",
  }).format(now);
  const { totals } = report;

  return (
    <DashboardShell
      activePath="/dashboard/subscriptions"
      description="Your plans, who is subscribed, and what you're earning."
      title="Subscriptions"
      userLabel={displayName}
      traderId={traderId}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      <section className={styles.metrics}>
        <MetricCard
          icon={Users}
          label="Subscribers"
          note="Students with access right now"
          value={totals.activeSubscribers}
        />
        <MetricCard
          icon={Wallet}
          label={`You received in ${monthName}`}
          note={`${totals.paymentsThisMonth} payment${totals.paymentsThisMonth === 1 ? "" : "s"}, after all fees`}
          value={formatPlanAmount(totals.receivedThisMonthCents)}
        />
        <MetricCard
          icon={CalendarClock}
          label="Due in the next 30 days"
          note={`${totals.dueNext30DaysCount} renewal${totals.dueNext30DaysCount === 1 ? "" : "s"}, about, after fees`}
          value={formatPlanAmount(totals.dueNext30DaysCents)}
        />
        <MetricCard
          icon={Repeat}
          label="Monthly recurring"
          note="Running plans per month, yearly plans ÷ 12"
          value={formatPlanAmount(totals.monthlyRecurringCents)}
        />
      </section>
      <SubscriptionsDashboard
        canEdit={canEdit}
        cardPaymentsOn={cardPaymentsOn}
        initialView={initialView}
        payments={paymentLines}
        payouts={payouts}
        plans={plans}
        offerSubscriptions={offerSubscriptions}
        verifiedWith={verifiedWith}
        subscriptionAcademy={workspace.accessModel === "subscription"}
        subscribers={subscribers}
      />
    </DashboardShell>
  );
}
