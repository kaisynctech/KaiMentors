import Link from "next/link";
import { DashboardShell } from "@/components/dashboard-shell";
import { requirePlatformAdmin } from "@/lib/admin-access";
import { formatRandCents, platformBillingState, platformFeeLive } from "@/lib/platform-billing";
import { createAdminClient } from "@/lib/supabase/admin";
import styles from "../platform-tables.module.css";

interface SubscriptionRow {
  id: string;
  trader_id: string;
  status: string;
  monthly_amount_cents: number;
  trial_ends_at: string | null;
  current_period_ends_at: string | null;
  billing_exempt: boolean;
  billing_provider: string;
  trader:
    | { id: string; display_name: string; legal_name: string; environment: string | null }
    | { id: string; display_name: string; legal_name: string; environment: string | null }[]
    | null;
}

const PHASE_LABEL = {
  free: "Free",
  paid: "Paid / not due",
  trial: "Trial",
  grace: "Overdue",
  locked: "Locked",
} as const;

function saDate(iso: string | null) {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" }).format(new Date(iso));
}

export default async function AdminSubscriptionsPage() {
  const { supabase, userLabel } = await requirePlatformAdmin();
  const { data } = await supabase
    .from("subscriptions")
    .select(
      "id,trader_id,status,monthly_amount_cents,trial_ends_at,current_period_ends_at,billing_exempt,billing_provider,trader:traders(id,display_name,legal_name,environment)",
    )
    .order("created_at", { ascending: false });

  // Cards and payments are server-only tables.
  const admin = createAdminClient();
  const [{ data: cards }, { data: payments }] = admin
    ? await Promise.all([
        admin.from("platform_billing_cards").select("trader_id,card_label,reusable"),
        admin
          .from("platform_billing_payments")
          .select("trader_id,amount_cents,paid_at")
          .eq("status", "success")
          .order("paid_at", { ascending: false }),
      ])
    : [{ data: [] }, { data: [] }];
  const cardByTrader = new Map((cards ?? []).map((card) => [card.trader_id as string, card]));
  const lastPaid = new Map<string, { amount_cents: number; paid_at: string }>();
  for (const payment of payments ?? []) {
    if (!lastPaid.has(payment.trader_id as string)) {
      lastPaid.set(payment.trader_id as string, payment as { amount_cents: number; paid_at: string });
    }
  }

  const rows = ((data ?? []) as SubscriptionRow[]).map((row) => {
    const trader = Array.isArray(row.trader) ? row.trader[0] ?? null : row.trader;
    const state = platformBillingState({
      environment: trader?.environment ?? null,
      status: row.status,
      billingExempt: row.billing_exempt,
      trialEndsAt: row.trial_ends_at,
      currentPeriodEndsAt: row.current_period_ends_at,
    });
    const card = cardByTrader.get(row.trader_id);
    return { row, trader, state, card: card?.reusable ? (card.card_label as string | null) ?? "Saved card" : null, paid: lastPaid.get(row.trader_id) };
  });

  return (
    <DashboardShell
      activePath="/admin/subscriptions"
      description="Who pays KaiMentors, who has paid and who is overdue."
      mode="admin"
      title="Subscriptions"
      userLabel={userLabel}
    >
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <p className="eyebrow">KaiMentors billing</p>
            <h2>Academy subscriptions</h2>
            <p>
              Each academy pays its monthly fee by card on Settings → Billing. Overdue academies keep working for 7
              days, then the mentor dashboard locks (students keep access).
            </p>
            {platformFeeLive() ? null : (
              <p style={{ fontWeight: 700 }}>
                Switched off for now: mentors don&apos;t see the fee, nothing is charged or emailed, and no academy locks
                for not paying. It turns on when Paystack goes live.
              </p>
            )}
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Academy</th>
                <th>Status</th>
                <th>Price</th>
                <th>Paid until / due</th>
                <th>Locks on</th>
                <th>Card</th>
                <th>Last payment</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {rows.length ? rows.map(({ row, trader, state, card, paid }) => (
                <tr key={row.id}>
                  <td>
                    <strong>{trader?.display_name ?? "Unknown academy"}</strong>
                    <span>{trader?.legal_name ?? ""}</span>
                  </td>
                  <td><span className={styles.badge}>{PHASE_LABEL[state.phase]}</span></td>
                  <td>{state.phase === "free" ? "—" : `${formatRandCents(row.monthly_amount_cents)}/mo`}</td>
                  <td>{state.phase === "free" ? "—" : saDate(state.dueAt)}</td>
                  <td>{state.phase === "free" ? "—" : saDate(state.lockAt)}</td>
                  <td>{state.phase === "free" ? "—" : card ?? "None"}</td>
                  <td>{paid ? `${formatRandCents(paid.amount_cents)} · ${saDate(paid.paid_at)}` : "—"}</td>
                  <td>
                    {trader?.id ? <Link href={`/admin/traders/${trader.id}/billing`}>Manage</Link> : null}
                  </td>
                </tr>
              )) : (
                <tr><td className={styles.empty} colSpan={8}>No subscriptions yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardShell>
  );
}
