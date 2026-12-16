import { DashboardShell } from "@/components/dashboard-shell";
import { requirePlatformAdmin } from "@/lib/admin-access";
import { formatRand } from "@/lib/billing-period";
import { DEFAULT_PLATFORM_FEE_PERCENT } from "@/lib/payout-split";
import { createAdminClient } from "@/lib/supabase/admin";
import styles from "../platform-tables.module.css";
import { setAcademyPlatformFee } from "./actions";

interface PortalRow {
  trader_id: string;
  portal_name: string;
  slug: string;
}

interface PayoutRow {
  trader_id: string;
  mode: "platform" | "subaccount";
  subaccount_code: string | null;
  bank_name: string | null;
  account_last4: string | null;
  account_name: string | null;
  account_type: string | null;
  verification_status: string;
  verification_method: string | null;
  bank_letter_path: string | null;
  platform_fee_percent: number | string;
}

interface PaymentRow {
  trader_id: string;
  amount_cents: number;
  platform_fee_cents: number;
}

export const dynamic = "force-dynamic";

export default async function AdminPayoutsPage() {
  const { userLabel } = await requirePlatformAdmin();
  const admin = createAdminClient();
  const [{ data: portals }, { data: payouts }, { data: payments }] = admin
    ? await Promise.all([
        admin.from("portals").select("trader_id,portal_name,slug").order("portal_name"),
        admin.from("academy_payout_accounts").select("trader_id,mode,subaccount_code,bank_name,account_last4,account_name,account_type,verification_status,verification_method,bank_letter_path,platform_fee_percent"),
        admin.from("subscription_payments").select("trader_id,amount_cents,platform_fee_cents").eq("status", "success"),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];

  const payoutBy = new Map(((payouts ?? []) as PayoutRow[]).map((row) => [row.trader_id, row]));
  const totals = new Map<string, { sales: number; fees: number }>();
  for (const payment of (payments ?? []) as PaymentRow[]) {
    const total = totals.get(payment.trader_id) ?? { sales: 0, fees: 0 };
    total.sales += payment.amount_cents;
    total.fees += payment.platform_fee_cents;
    totals.set(payment.trader_id, total);
  }
  const allFees = [...totals.values()].reduce((sum, item) => sum + item.fees, 0);


  return (
    <DashboardShell
      activePath="/admin/payouts"
      description="Where each academy's student card payments go, and the KaiMentors fee."
      mode="admin"
      title="Payouts"
      userLabel={userLabel}
    >
      <section className={styles.panel}>
        <div className={styles.panelHeader}>
          <div>
            <p className="eyebrow">Paystack</p>
            <h2>Academy payouts</h2>
            <p>
              Fees earned from paid plans so far: <strong>{formatRand(allFees)}</strong>. New academies pay{" "}
              {DEFAULT_PLATFORM_FEE_PERCENT}%, and the mentor pays Paystack&apos;s card fee.
            </p>
          </div>
        </div>
        <div className={styles.tableWrap}>
          <table>
            <thead>
              <tr>
                <th>Academy</th>
                <th>Card payments</th>
                <th>Sales</th>
                <th>KaiMentors fees</th>
                <th>Fee %</th>
              </tr>
            </thead>
            <tbody>
              {((portals ?? []) as PortalRow[]).map((portal) => {
                const payout = payoutBy.get(portal.trader_id);
                const total = totals.get(portal.trader_id);
                const status =
                  payout?.mode === "platform"
                    ? "To KaiMentors (own academy)"
                    : payout?.subaccount_code
                      ? `${payout.bank_name ?? "Bank"} •••• ${payout.account_last4 ?? ""} · ${
                          payout.verification_status === "verified"
                            ? "verified"
                            : "not verified"
                        }`
                      : "Off: no bank account";
                return (
                  <tr key={portal.trader_id}>
                    <td>
                      <strong>{portal.portal_name}</strong>
                      <span>{portal.slug}</span>
                    </td>
                    <td>{status}</td>
                    <td>{formatRand(total?.sales ?? 0)}</td>
                    <td>{formatRand(total?.fees ?? 0)}</td>
                    <td>
                      {payout?.mode === "platform" ? (
                        "None"
                      ) : (
                        <form action={setAcademyPlatformFee} style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                          <input name="traderId" type="hidden" value={portal.trader_id} />
                          <input
                            aria-label={`Fee for ${portal.portal_name}`}
                            defaultValue={Number(payout?.platform_fee_percent ?? DEFAULT_PLATFORM_FEE_PERCENT)}
                            max={50}
                            min={0}
                            name="percent"
                            step={0.5}
                            style={{ width: "4.5rem" }}
                            type="number"
                          />
                          <button type="submit">Save</button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </DashboardShell>
  );
}
