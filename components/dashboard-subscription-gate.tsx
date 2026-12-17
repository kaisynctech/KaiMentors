"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { SubscriptionRequired } from "@/components/subscription-required";
import type { SubscriptionSummary } from "@/lib/billing-utils";
import { BillingNoticeProvider } from "@/components/billing-banner";

interface DashboardSubscriptionGateProps {
  isActive: boolean;
  summary: SubscriptionSummary | null;
  children: React.ReactNode;
}

export function DashboardSubscriptionGate({
  isActive,
  summary,
  children,
}: DashboardSubscriptionGateProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const onBillingSettings =
    pathname === "/dashboard/settings" && searchParams.get("tab") === "billing";

  if (isActive) {
    return (
      <BillingNoticeProvider summary={onBillingSettings ? null : summary}>{children}</BillingNoticeProvider>
    );
  }

  if (onBillingSettings) return <>{children}</>;

  return <SubscriptionRequired summary={summary} />;
}
