"use client";

import { Loader2, Upload } from "lucide-react";
import { type FormEvent, useState } from "react";
import { getPlanById, SUBSCRIPTION_PLANS, type PlanId } from "@/lib/subscription-plans";
import styles from "./subscription-paywall.module.css";

interface PaymentProofFormProps {
  portalId: string;
  /** Proof of payment the mentor has not acted on yet. */
  paymentProofWaiting?: { planId: string | null; sentAt: string } | null;
  /** Plan to preselect, e.g. the next plan up when upgrading. */
  defaultPlanId?: string | null;
  title?: string;
  intro?: string;
}

/**
 * Subscription academies: send proof of an EFT or bank deposit for a plan.
 * The mentor sees it on the student in the Students tab and switches the plan on.
 */
export function PaymentProofForm({
  portalId,
  paymentProofWaiting = null,
  defaultPlanId = null,
  title = "Paid by EFT or bank deposit?",
  intro = "Send your proof of payment here. Your mentor checks it and switches your plan on.",
}: PaymentProofFormProps) {
  const initialPlan =
    SUBSCRIPTION_PLANS.find(
      (plan) => plan.id === (paymentProofWaiting?.planId ?? defaultPlanId),
    )?.id ?? "library";
  const [proofPlan, setProofPlan] = useState<PlanId>(initialPlan);
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [waiting, setWaiting] = useState(paymentProofWaiting);

  async function sendProof(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!proofFile) {
      setError("Choose the file with your proof of payment.");
      return;
    }
    setSending(true);
    setError("");
    const body = new FormData();
    body.set("planId", proofPlan);
    body.set("portalId", portalId);
    body.set("file", proofFile);
    const response = await fetch("/api/student/payment-proof", { method: "POST", body }).catch(
      () => null,
    );
    const data = response ? await response.json().catch(() => ({})) : {};
    setSending(false);
    if (!response?.ok) {
      setError(data.error ?? "The proof could not be sent. Try again.");
      return;
    }
    setProofFile(null);
    setWaiting({ planId: proofPlan, sentAt: new Date().toISOString() });
  }

  return (
    <div className={styles.proofCard}>
      <strong>{title}</strong>
      {waiting ? (
        <p className={styles.proofWaiting} role="status">
          Your mentor is checking your proof of payment for the{" "}
          {getPlanById(waiting.planId ?? "")?.label ?? "chosen"} plan. It switches on as
          soon as they confirm it. You can send a new file below if you need to.
        </p>
      ) : (
        <p>{intro}</p>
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
        <button disabled={sending || !proofFile} type="submit">
          {sending ? <Loader2 className={styles.spin} size={16} /> : <Upload size={16} />}
          Send proof of payment
        </button>
      </form>
      {error ? <p className={styles.error}>{error}</p> : null}
    </div>
  );
}
