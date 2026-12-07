import { Activity, BadgeCheck, Users, Wallet } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MetricCard } from "@/components/metric-card";
import { XmReportUpload } from "@/components/xm-report-upload";
import { getMentorWorkspace } from "@/lib/workspace";
import {
  matchXmActivity,
  type ExtraAccountState,
  type XmReportRow,
  type XmReportType,
} from "@/lib/xm-reports";
import styles from "../students.module.css";

export const dynamic = "force-dynamic";

const PAGE = 1000;

interface ImportRecord {
  id: string;
  report_type: XmReportType;
  file_name: string;
  row_count: number;
  matched_student_count: number;
  created_at: string;
}

interface DbRow {
  client_id: string;
  account_id: string;
  partner_code: string | null;
  campaign: string | null;
  account_type: string | null;
  currency: string | null;
  country: string | null;
  xm_verified: boolean | null;
  signup_at: string | null;
  activated_at: string | null;
  balance: number | string | null;
  lots: number | string | null;
  commission: number | string | null;
}

function num(value: number | string | null): number | null {
  if (value === null) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function toRow(r: DbRow): XmReportRow {
  return {
    clientId: r.client_id,
    accountId: r.account_id,
    partnerCode: r.partner_code,
    campaign: r.campaign,
    accountType: r.account_type,
    currency: r.currency,
    country: r.country,
    xmVerified: r.xm_verified,
    signupAt: r.signup_at,
    activatedAt: r.activated_at,
    balance: num(r.balance),
    lots: num(r.lots),
    commission: num(r.commission),
  };
}

function money(currency: string, amount: number) {
  const symbol = currency === "ZAR" ? "R" : currency === "USD" ? "$" : currency === "EUR" ? "€" : currency === "GBP" ? "£" : `${currency} `;
  return `${amount < 0 ? "-" : ""}${symbol}${Math.abs(amount).toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function when(iso: string, timezone: string) {
  return new Date(iso).toLocaleString("en-ZA", {
    timeZone: timezone,
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const EXTRA_LABEL: Record<ExtraAccountState, string> = {
  linked: "linked",
  other_profile: "different XM profile, not counted",
  not_in_reports: "not in the latest reports",
};

export default async function XmActivityPage() {
  const workspace = await getMentorWorkspace();
  if (!workspace) redirect("/login");
  const { supabase, traderId, displayName, portal, timezone } = workspace;

  const [{ data: importData }, { data: applicationData }, { data: extraData }] = await Promise.all([
    supabase
      .from("xm_report_imports")
      .select("id,report_type,file_name,row_count,matched_student_count,created_at")
      .eq("trader_id", traderId)
      .order("created_at", { ascending: false })
      .limit(20),
    supabase
      .from("student_applications")
      .select(
        "student_user_id,full_name,broker_account_identifier,trading_account_number,profile:profiles!student_user_id(full_name,email)",
      )
      .eq("trader_id", traderId)
      .or("status.eq.verified,broker_verified.eq.true"),
    supabase
      .from("student_xm_accounts")
      .select("student_user_id,account_id")
      .eq("trader_id", traderId),
  ]);

  const imports = (importData ?? []) as ImportRecord[];
  const latest = {
    trader_list: imports.find((i) => i.report_type === "trader_list") ?? null,
    lot_rebate: imports.find((i) => i.report_type === "lot_rebate") ?? null,
  };

  async function loadRows(importId: string | undefined) {
    if (!importId) return [] as XmReportRow[];
    const out: XmReportRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("xm_report_rows")
        .select(
          "client_id,account_id,partner_code,campaign,account_type,currency,country,xm_verified,signup_at,activated_at,balance,lots,commission",
        )
        .eq("trader_id", traderId)
        .eq("import_id", importId)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error || !data) break;
      out.push(...(data as DbRow[]).map(toRow));
      if (data.length < PAGE) break;
    }
    return out;
  }

  const [traderList, lotRebate] = await Promise.all([
    loadRows(latest.trader_list?.id),
    loadRows(latest.lot_rebate?.id),
  ]);

  const applications = (applicationData ?? []).map((a) => {
    const profile = Array.isArray(a.profile) ? a.profile[0] ?? null : a.profile;
    return {
      studentUserId: a.student_user_id as string,
      name: (a.full_name as string | null)?.trim() || profile?.full_name?.trim() || profile?.email || "Student",
      email: (profile?.email as string | null) ?? null,
      verificationIds: [a.broker_account_identifier, a.trading_account_number].filter(
        (v): v is string => typeof v === "string" && v.trim() !== "",
      ),
    };
  });
  const extraByStudent = new Map<string, string[]>();
  for (const e of extraData ?? []) {
    const list = extraByStudent.get(e.student_user_id) ?? [];
    list.push(e.account_id);
    extraByStudent.set(e.student_user_id, list);
  }

  const { students: activity, unclaimedClientIds } = matchXmActivity(
    applications.map((a) => ({
      studentUserId: a.studentUserId,
      verificationIds: a.verificationIds,
      extraAccountIds: extraByStudent.get(a.studentUserId) ?? [],
    })),
    traderList,
    lotRebate,
  );
  const hasReports = Boolean(latest.trader_list || latest.lot_rebate);

  const rows = applications
    .map((a, i) => ({ ...a, activity: activity[i] }))
    .sort((x, y) => {
      if (Boolean(x.activity.clientId) !== Boolean(y.activity.clientId)) return x.activity.clientId ? -1 : 1;
      return x.name.localeCompare(y.name);
    });

  const found = rows.filter((r) => r.activity.clientId).length;
  const traded = rows.filter((r) => r.activity.traded).length;
  const funded = rows.filter((r) => r.activity.funded === true).length;

  const cell: React.CSSProperties = { padding: "10px 12px", borderTop: "1px solid var(--border)", verticalAlign: "top" };
  const head: React.CSSProperties = { padding: "8px 12px", textAlign: "left", fontSize: "0.8rem", color: "var(--muted)", fontWeight: 600 };

  return (
    <DashboardShell
      activePath="/dashboard/students"
      description="Balances and trading activity of your verified students, from your XM partner reports."
      title="XM activity"
      userLabel={displayName}
      traderId={traderId}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      <p style={{ margin: "0 0 16px" }}>
        <Link href="/dashboard/students">← Students</Link>
      </p>

      <XmReportUpload />

      <section className="card" style={{ padding: "16px 22px", marginBottom: 20 }}>
        <h2 style={{ margin: "0 0 8px", fontSize: "1rem" }}>Latest reports</h2>
        {(["trader_list", "lot_rebate"] as const).map((type) => {
          const item = latest[type];
          return (
            <p key={type} style={{ margin: "4px 0" }}>
              <strong>{type === "trader_list" ? "Trader list" : "Lot rebate report"}:</strong>{" "}
              {item
                ? `${when(item.created_at, timezone)} · ${item.row_count.toLocaleString("en-ZA")} accounts · ${item.file_name}`
                : "not uploaded yet"}
            </p>
          );
        })}
        <p style={{ margin: "8px 0 0", color: "var(--muted)", fontSize: "0.9rem" }}>
          Lots and commission cover the dates chosen when the lot rebate report was exported. Balances
          are as XM showed them at export, not money deposited. Nothing on this page changes a
          student&apos;s access yet.
        </p>
      </section>

      <section className={styles.metrics}>
        <MetricCard icon={Users} label="Verified students" note="In this academy" value={rows.length} />
        <MetricCard icon={BadgeCheck} label="Found in reports" note="Matched by XM number" value={hasReports ? found : "–"} />
        <MetricCard icon={Wallet} label="Funded" note="Activated, balance or trades" value={hasReports ? funded : "–"} />
        <MetricCard icon={Activity} label="Traded" note="Lots in the rebate report" value={latest.lot_rebate ? traded : "–"} />
      </section>

      {hasReports && unclaimedClientIds.length > 0 ? (
        <p style={{ margin: "0 0 16px" }}>
          {unclaimedClientIds.length.toLocaleString("en-ZA")} XM clients in these reports don&apos;t
          match any verified student in your portal.
        </p>
      ) : null}

      <section className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.92rem" }}>
          <thead>
            <tr>
              <th style={head}>Student</th>
              <th style={head}>XM client ID</th>
              <th style={head}>Accounts</th>
              <th style={head}>Balance</th>
              <th style={head}>Lots</th>
              <th style={head}>Funded</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} style={cell}>No verified students yet.</td>
              </tr>
            ) : (
              rows.map((r) => {
                const a = r.activity;
                const balances = Object.entries(a.balanceByCurrency);
                return (
                  <tr key={r.studentUserId}>
                    <td style={cell}>
                      <strong>{r.name}</strong>
                      {r.email ? <div style={{ color: "var(--muted)" }}>{r.email}</div> : null}
                    </td>
                    <td style={cell}>
                      {a.clientId ?? (
                        <span style={{ color: "var(--muted)" }}>
                          {hasReports ? `Not in the latest reports (${r.verificationIds.join(", ") || "no ID"})` : "–"}
                        </span>
                      )}
                    </td>
                    <td style={cell}>
                      {a.accounts.map((acc) => (
                        <div key={acc.accountId}>
                          {acc.accountId}
                          <span style={{ color: "var(--muted)" }}>
                            {acc.accountType ? ` · ${acc.accountType}` : ""}
                            {acc.xmVerified === false ? " · XM ID check not done" : ""}
                          </span>
                        </div>
                      ))}
                      {a.extraAccounts
                        .filter((e) => e.state !== "linked")
                        .map((e) => (
                          <div key={e.accountId} style={{ color: "var(--muted)" }}>
                            {e.accountId} · {EXTRA_LABEL[e.state]}
                          </div>
                        ))}
                    </td>
                    <td style={cell}>
                      {balances.length > 0
                        ? balances.map(([currency, amount]) => <div key={currency}>{money(currency, amount)}</div>)
                        : <span style={{ color: "var(--muted)" }}>{latest.trader_list && a.clientId ? "not in trader list" : "–"}</span>}
                    </td>
                    <td style={cell}>{a.clientId && latest.lot_rebate ? a.totalLots.toLocaleString("en-ZA", { maximumFractionDigits: 2 }) : "–"}</td>
                    <td style={cell}>{a.funded === null ? "–" : a.funded ? "Yes" : "No"}</td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>
    </DashboardShell>
  );
}
