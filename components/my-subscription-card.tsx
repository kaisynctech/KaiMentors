"use client";

import { Loader2 } from "lucide-react";
import { useState } from "react";
import { planPriceLabel } from "@/lib/academy-plans";
import type { BillingInterval } from "@/lib/billing-period";
import styles from "./my-subscription-card.module.css";

interface MySubscriptionCardProps {
  planId: string;
  /** The plan's name, or null when the academy has deleted it. */
  planLabel: string | null;
  /** What this student pays, which stays the same if the mentor changes the plan's price later. */
  amountCents: number;
  interval: BillingInterval;
  currentPeriodEnd: string | null;
  portalSlug: string;
  /** paystack = card that renews itself; manual = paid by EFT, switched on by the mentor. */
  provider: string;
  status: string;
}

function longDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { dateStyle: "long" }) : null;
}

export function MySubscriptionCard({
  planId,
  planLabel,
  amountCents,
  interval,
  currentPeriodEnd,
  portalSlug,
  provider,
  status,
}: MySubscriptionCardProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [cancelledUntil, setCancelledUntil] = useState<string | null>(null);

  const endDate = longDate(currentPeriodEnd);
  const renewsByCard = provider === "paystack";

  async function handleCancel() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/student/cancel-subscription", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ portalSlug }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not cancel the subscription.");
      setCancelledUntil(data.currentPeriodEnd ?? currentPeriodEnd);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel the subscription.");
    } finally {
      setLoading(false);
      setConfirming(false);
    }
  }

  if (cancelledUntil || (renewsByCard && status === "cancelled")) {
    return (
      <div className={styles.card}>
        <div>
          <p className={styles.eyebrow}>My subscription</p>
          <p className={styles.planName}>{planLabel ?? planId}</p>
          <p className={styles.body}>Cancelled. You keep access until {longDate(cancelledUntil ?? currentPeriodEnd)}, and your card won&apos;t be charged again.</p>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.card}>
      <div>
        <p className={styles.eyebrow}>My subscription</p>
        <p className={styles.planName}>{planLabel ?? planId}</p>
        {amountCents > 0 ? <p className={styles.price}>{planPriceLabel({ amountCents, interval })}</p> : null}
        {renewsByCard && status === "payment_failed" ? (
          <p className={styles.error}>
            Your last card payment didn&apos;t go through. We&apos;ll try again tomorrow. Access runs until {endDate}.
          </p>
        ) : renewsByCard && endDate ? (
          <p className={styles.body}>Renews on {endDate}. Your card is charged automatically.</p>
        ) : endDate ? (
          <p className={styles.body}>Paid until {endDate}.</p>
        ) : null}
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
      {renewsByCard ? (
        confirming ? (
          <div>
            <p className={styles.body}>Stop renewing? You keep access until {endDate}.</p>
            <button className={styles.cancelBtn} disabled={loading} onClick={handleCancel} type="button">
              {loading ? <Loader2 className={styles.spin} size={14} /> : null}
              Yes, cancel
            </button>{" "}
            <button className={styles.cancelBtn} disabled={loading} onClick={() => setConfirming(false)} type="button">
              Keep it
            </button>
          </div>
        ) : (
          <button className={styles.cancelBtn} onClick={() => setConfirming(true)} type="button">
            Cancel subscription
          </button>
        )
      ) : null}
    </div>
  );
}
