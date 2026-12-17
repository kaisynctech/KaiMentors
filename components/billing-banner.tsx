"use client";

import Link from "next/link";
import { createContext, useContext } from "react";
import type { SubscriptionSummary } from "@/lib/billing-utils";
import { formatRandCents } from "@/lib/platform-billing";

const BillingNoticeContext = createContext<SubscriptionSummary | null>(null);

export function BillingNoticeProvider({ summary, children }: { summary: SubscriptionSummary | null; children: React.ReactNode }) {
  return <BillingNoticeContext.Provider value={summary}>{children}</BillingNoticeContext.Provider>;
}

const DAY = 24 * 60 * 60 * 1000;

function saDate(iso: string | null) {
  if (!iso) return "";
  return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", timeZone: "Africa/Johannesburg" }).format(new Date(iso));
}

/** A strip above the dashboard when the KaiMentors fee is due soon or overdue. */
export function DashboardBillingBanner() {
  const summary = useContext(BillingNoticeContext);
  if (!summary) return null;
  const amount = formatRandCents(summary.monthlyAmountCents);
  let text: string | null = null;
  let urgent = false;
  if (summary.phase === "grace") {
    text = `Your KaiMentors payment of ${amount} is overdue. Pay by ${saDate(summary.lockAt)} to keep your dashboard open.`;
    urgent = true;
  } else if (
    summary.phase === "paid" &&
    !summary.cardLabel &&
    summary.dueAt &&
    new Date(summary.dueAt).getTime() - Date.now() <= 14 * DAY
  ) {
    text = `KaiMentors is ${amount}/month. Your next payment is due on ${saDate(summary.dueAt)}. Pay by card so it renews automatically.`;
  }
  if (!text) return null;
  return (
    <div
      role="status"
      style={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        gap: "0.75rem",
        margin: "0 0 1rem",
        padding: "0.75rem 1rem",
        borderRadius: "0.75rem",
        border: `1px solid ${urgent ? "#fca5a5" : "var(--border)"}`,
        background: urgent ? "#fef2f2" : "var(--surface-hover, #f8fafc)",
        fontSize: "0.88rem",
      }}
    >
      <span>{text}</span>
      <Link href="/dashboard/settings?tab=billing" style={{ fontWeight: 700 }}>
        Open Billing →
      </Link>
    </div>
  );
}

