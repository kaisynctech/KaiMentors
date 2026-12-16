"use client";

import { CheckCircle2, Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { formatPlanAmount, planPeriodWord, type AcademyPlan } from "@/lib/academy-plans";
import { PaymentProofForm } from "./payment-proof-form";
import styles from "./subscription-paywall.module.css";

interface SubscriptionPaywallProps {
  portalSlug: string;
  /** Needed for sending proof of payment. */
  portalId?: string;
  /** Proof of payment the mentor has not acted on yet. */
  paymentProofWaiting?: { planId: string | null; sentAt: string } | null;
  justSubscribed?: boolean;
  justCancelled?: boolean;
  /** Paystack declined the card. */
  paymentFailed?: boolean;
  /** The academy's plans; archived ones are left out of the cards. */
  plans: AcademyPlan[];
  /** The student has never had a plan or trial here, so plans with a trial offer one. */
  trialAvailable?: boolean;
  /** Verification academies: a heading and line above the plans. */
  title?: string;
  intro?: string;
}

const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 60000;

export function SubscriptionPaywall({
  portalSlug,
  portalId,
  paymentProofWaiting = null,
  justSubscribed = false,
  justCancelled = false,
  paymentFailed = false,
  plans,
  trialAvailable = false,
  title,
  intro,
}: SubscriptionPaywallProps) {
  const choices = plans.filter((plan) => plan.active);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [polling, setPolling] = useState(justSubscribed);
  const [pollTimedOut, setPollTimedOut] = useState(false);

  useEffect(() => {
    if (!polling) return;
    let elapsed = 0;
    const interval = setInterval(async () => {
      elapsed += POLL_INTERVAL_MS;
      try {
        const res = await fetch(
          `/api/student/subscription-status?portal=${encodeURIComponent(portalSlug)}`,
          { signal: AbortSignal.timeout(20000) },
        );
        const data = await res.json();
        if (data.status === "active") {
          clearInterval(interval);
          window.location.reload();
          return;
        }
      } catch {
        // transient error — keep polling until the timeout below
      }
      if (elapsed >= POLL_TIMEOUT_MS) {
        clearInterval(interval);
        setPolling(false);
        setPollTimedOut(true);
      }
    }, POLL_INTERVAL_MS);
    return () => clearInterval(interval);
  }, [polling, portalSlug]);

  async function handleTrial(planId: string) {
    setLoadingPlan(`trial:${planId}`);
    setError("");
    try {
      const response = await fetch("/api/student/start-trial", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, portalSlug }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error ?? "Could not start the free trial.");
      window.location.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start the free trial.");
      setLoadingPlan(null);
    }
  }

  async function handleSubscribe(planId: string) {
    setLoadingPlan(planId);
    setError("");
    try {
      const response = await fetch("/api/student/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, portalSlug }),
        signal: AbortSignal.timeout(20000),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error ?? "Could not start checkout.");
      // Paystack's own secure checkout page.
      window.location.assign(data.authorizationUrl);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start checkout.");
      setLoadingPlan(null);
    }
  }

  return (
    <div className={styles.wrap}>
      {title ? <h2 className={styles.title}>{title}</h2> : null}
      {intro ? <p className={styles.intro}>{intro}</p> : null}
      {polling ? (
        <div className={styles.banner} role="status">
          <Loader2 className={styles.spin} size={18} />
          <span>
            Payment received. Your access is being switched on, which can take up to a
            minute…
          </span>
        </div>
      ) : null}
      {pollTimedOut ? (
        <div className={styles.bannerNeutral} role="status">
          <span>
            Still confirming your payment. If this doesn&apos;t update in a few minutes,
            refresh the page or contact support.
          </span>
        </div>
      ) : null}
      {justCancelled && !justSubscribed ? (
        <div className={styles.bannerNeutral} role="status">
          <span>Checkout was cancelled. No charge was made — pick a plan below whenever you&apos;re ready.</span>
        </div>
      ) : null}
      {paymentFailed ? (
        <div className={styles.bannerNeutral} role="status">
          <span>The payment didn&apos;t go through and you weren&apos;t charged. Try again, or use another card.</span>
        </div>
      ) : null}
      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.grid}>
        {choices.length === 0 ? (
          <p className={styles.desc}>This academy hasn&apos;t published its plans yet. Please check back soon.</p>
        ) : null}
        {choices.map((plan) => (
          <div
            className={`${styles.card} ${plan.popular ? styles.popular : ""}`}
            key={plan.id}
          >
            {plan.popular ? <span className={styles.badge}>Most Popular</span> : null}
            <div className={styles.planName}>{plan.label}</div>
            <div className={styles.price}>
              {formatPlanAmount(plan.amountCents)}
              <span>/{planPeriodWord(plan.interval)}</span>
            </div>
            <p className={styles.desc}>{plan.description}</p>
            <ul className={styles.features}>
              {plan.features.map((feature) => (
                <li key={feature}>
                  <CheckCircle2 size={15} />
                  {feature}
                </li>
              ))}
            </ul>
            {trialAvailable && plan.trialDays > 0 ? (
              <button
                className={styles.subscribeBtn}
                disabled={loadingPlan !== null}
                onClick={() => handleTrial(plan.id)}
                type="button"
              >
                {loadingPlan === `trial:${plan.id}` ? <Loader2 className={styles.spin} size={16} /> : null}
                Start {plan.trialDays}-day free trial
              </button>
            ) : null}
            <button
              className={trialAvailable && plan.trialDays > 0 ? styles.secondaryBtn : styles.subscribeBtn}
              disabled={loadingPlan !== null}
              onClick={() => handleSubscribe(plan.id)}
              type="button"
            >
              {loadingPlan === plan.id ? <Loader2 className={styles.spin} size={16} /> : null}
              {trialAvailable && plan.trialDays > 0 ? "Or pay now" : `Subscribe – ${plan.label}`}
            </button>
          </div>
        ))}
      </div>

      {portalId ? (
        <PaymentProofForm paymentProofWaiting={paymentProofWaiting} plans={plans} portalId={portalId} />
      ) : null}
    </div>
  );
}
