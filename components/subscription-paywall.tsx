"use client";

import { CheckCircle2, Loader2, Upload } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { getPlanById, SUBSCRIPTION_PLANS, type PlanId } from "@/lib/subscription-plans";
import styles from "./subscription-paywall.module.css";

interface SubscriptionPaywallProps {
  portalSlug: string;
  /** Needed for sending proof of payment. */
  portalId?: string;
  /** Proof of payment the mentor has not acted on yet. */
  paymentProofWaiting?: { planId: string | null; sentAt: string } | null;
  justSubscribed?: boolean;
  justCancelled?: boolean;
}

const POLL_INTERVAL_MS = 5000;
const POLL_TIMEOUT_MS = 60000;

export function SubscriptionPaywall({
  portalSlug,
  portalId,
  paymentProofWaiting = null,
  justSubscribed = false,
  justCancelled = false,
}: SubscriptionPaywallProps) {
  const [loadingPlan, setLoadingPlan] = useState<PlanId | null>(null);
  const [error, setError] = useState("");
  const [polling, setPolling] = useState(justSubscribed);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [formFields, setFormFields] = useState<Record<string, string>>({});
  const [actionUrl, setActionUrl] = useState("");
  const [pendingSubmit, setPendingSubmit] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const [proofPlan, setProofPlan] = useState<PlanId>(
    (SUBSCRIPTION_PLANS.find((plan) => plan.id === paymentProofWaiting?.planId)?.id ??
      "library") as PlanId,
  );
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [proofSending, setProofSending] = useState(false);
  const [proofError, setProofError] = useState("");
  const [proofWaiting, setProofWaiting] = useState(paymentProofWaiting);

  async function sendProof(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!portalId || !proofFile) {
      setProofError("Choose the file with your proof of payment.");
      return;
    }
    setProofSending(true);
    setProofError("");
    const body = new FormData();
    body.set("planId", proofPlan);
    body.set("portalId", portalId);
    body.set("file", proofFile);
    const response = await fetch("/api/student/payment-proof", { method: "POST", body }).catch(
      () => null,
    );
    const data = response ? await response.json().catch(() => ({})) : {};
    setProofSending(false);
    if (!response?.ok) {
      setProofError(data.error ?? "The proof could not be sent. Try again.");
      return;
    }
    setProofFile(null);
    setProofWaiting({ planId: proofPlan, sentAt: new Date().toISOString() });
  }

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

  // Submitting the hidden form must wait until the fields it needs have actually
  // committed to the DOM (a following useEffect run), not fire in the same tick as the
  // setState calls that populate them.
  useEffect(() => {
    if (pendingSubmit && actionUrl && Object.keys(formFields).length > 0) {
      formRef.current?.submit();
      setPendingSubmit(false);
    }
  }, [pendingSubmit, actionUrl, formFields]);

  async function handleSubscribe(planId: PlanId) {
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
      setFormFields(data.fields);
      setActionUrl(data.actionUrl);
      setPendingSubmit(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start checkout.");
      setLoadingPlan(null);
    }
  }

  return (
    <div className={styles.wrap}>
      {polling ? (
        <div className={styles.banner} role="status">
          <Loader2 className={styles.spin} size={18} />
          <span>
            Payment received — your access is being activated. This can take up to a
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
      {error ? <p className={styles.error}>{error}</p> : null}

      <div className={styles.grid}>
        {SUBSCRIPTION_PLANS.map((plan) => (
          <div
            className={`${styles.card} ${plan.popular ? styles.popular : ""}`}
            key={plan.id}
          >
            {plan.popular ? <span className={styles.badge}>Most Popular</span> : null}
            <div className={styles.planName}>{plan.label}</div>
            <div className={styles.price}>
              R{plan.amountZAR}
              <span>/month</span>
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
            <button
              className={styles.subscribeBtn}
              disabled={loadingPlan !== null}
              onClick={() => handleSubscribe(plan.id)}
              type="button"
            >
              {loadingPlan === plan.id ? <Loader2 className={styles.spin} size={16} /> : null}
              Subscribe – {plan.label}
            </button>
          </div>
        ))}
      </div>

      {portalId ? (
        <div className={styles.proofCard}>
          <strong>Paid by EFT or bank deposit?</strong>
          {proofWaiting ? (
            <p className={styles.proofWaiting} role="status">
              Your mentor is checking your proof of payment for the{" "}
              {getPlanById(proofWaiting.planId ?? "")?.label ?? "chosen"} plan. Your
              access opens as soon as they confirm it. You can send a new file below if
              you need to.
            </p>
          ) : (
            <p>
              Send your proof of payment here. Your mentor checks it and switches your
              plan on.
            </p>
          )}
          <form className={styles.proofForm} onSubmit={sendProof}>
            <select
              aria-label="Plan you paid for"
              onChange={(event) => setProofPlan(event.target.value as PlanId)}
              value={proofPlan}
            >
              {SUBSCRIPTION_PLANS.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.label} – R{plan.amountZAR}/month
                </option>
              ))}
            </select>
            <input
              accept="image/png,image/jpeg,image/webp,application/pdf"
              aria-label="Proof of payment file"
              onChange={(event) => setProofFile(event.target.files?.[0] ?? null)}
              type="file"
            />
            <button disabled={proofSending || !proofFile} type="submit">
              {proofSending ? <Loader2 className={styles.spin} size={16} /> : <Upload size={16} />}
              Send proof of payment
            </button>
          </form>
          {proofError ? <p className={styles.error}>{proofError}</p> : null}
        </div>
      ) : null}

      <form action={actionUrl} method="POST" ref={formRef} style={{ display: "none" }}>
        {Object.entries(formFields).map(([key, value]) => (
          <input key={key} name={key} type="hidden" value={value} />
        ))}
      </form>
    </div>
  );
}
