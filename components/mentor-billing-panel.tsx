import { PlatformPayButton } from "@/components/platform-pay-button";
import type { SubscriptionSummary } from "@/lib/billing-utils";
import { formatRandCents } from "@/lib/platform-billing";

interface MentorBillingPanelProps {
  summary: SubscriptionSummary;
  eftInstructions: string | null;
  /** Only the academy owner (or KaiMentors staff) can pay. */
  canPay: boolean;
  /** paid | failed | pending | cancelled, after returning from Paystack. */
  paymentNotice: string | null;
  timeZone: string;
}

const box: React.CSSProperties = {
  display: "grid",
  gap: "0.75rem",
  padding: "1rem",
  borderRadius: "0.85rem",
  border: "1px solid var(--border)",
  marginBottom: "1.25rem",
};

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", gap: "1rem" }}>
      <span style={{ color: "var(--text-muted)", fontSize: "0.85rem" }}>{label}</span>
      <strong style={{ textAlign: "right" }}>{value}</strong>
    </div>
  );
}

const NOTICES: Record<string, { text: string; color: string }> = {
  paid: { text: "Thank you, your payment went through. A receipt is on its way to your email.", color: "#047857" },
  failed: { text: "The payment didn't go through. Please try again or use another card.", color: "#b91c1c" },
  pending: { text: "We're confirming your payment with Paystack. Refresh in a minute.", color: "#92400e" },
  cancelled: { text: "The payment was cancelled. Nothing was charged.", color: "var(--text-muted)" },
};

export function MentorBillingPanel({ summary, eftInstructions, canPay, paymentNotice, timeZone }: MentorBillingPanelProps) {
  const amount = formatRandCents(summary.monthlyAmountCents);
  const date = (iso: string | null) =>
    iso
      ? new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(iso))
      : "—";
  const notice = paymentNotice ? NOTICES[paymentNotice] : null;

  if (summary.phase === "free") {
    return (
      <section>
        <header style={{ marginBottom: "1.25rem" }}>
          <p className="eyebrow">Billing</p>
          <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>KaiMentors</h2>
        </header>
        <div style={box}>
          <Row label="Plan" value="Included free" />
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
            This academy doesn&apos;t pay a KaiMentors fee.
          </p>
        </div>
      </section>
    );
  }

  const statusText =
    summary.phase === "paid"
      ? summary.payments.length
        ? "Paid"
        : `Due ${date(summary.dueAt)}`
      : summary.phase === "grace"
        ? "Overdue"
        : summary.phase === "trial"
          ? "Free trial"
          : "Locked";
  const hasCard = Boolean(summary.cardLabel);
  // With a saved card, renewals are automatic; the button is only needed when overdue.
  const showPay = canPay && (!hasCard || summary.phase === "grace" || summary.phase === "locked");

  return (
    <section>
      <header style={{ marginBottom: "1.25rem" }}>
        <p className="eyebrow">Billing</p>
        <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800, letterSpacing: "-0.03em" }}>KaiMentors</h2>
        <p style={{ color: "var(--text-muted)", fontSize: "0.85rem", marginTop: "0.25rem" }}>
          {amount}/month for your academy, all features included. Your students never pay this.
        </p>
      </header>

      {notice ? (
        <p style={{ ...box, color: notice.color, fontSize: "0.9rem", margin: "0 0 1.25rem" }}>{notice.text}</p>
      ) : null}

      <div style={box}>
        <Row label="Status" value={statusText} />
        {summary.phase === "trial" ? <Row label="Trial ends" value={date(summary.dueAt)} /> : null}
        {summary.phase === "paid" && summary.payments.length ? <Row label="Paid until" value={date(summary.dueAt)} /> : null}
        {summary.phase === "paid" ? (
          <Row label={hasCard ? "Next charge" : "Next payment due"} value={`${amount} on ${date(summary.dueAt)}`} />
        ) : null}
        {summary.phase === "grace" ? (
          <>
            <Row label="Was due" value={date(summary.dueAt)} />
            <p style={{ margin: 0, fontSize: "0.88rem", color: "#b91c1c" }}>
              Please pay {amount} by {date(summary.lockAt)}. After that your mentor dashboard locks until it&apos;s paid.
              Your students keep their access.
            </p>
          </>
        ) : null}
        {summary.phase === "locked" ? (
          <p style={{ margin: 0, fontSize: "0.88rem", color: "#b91c1c" }}>
            Your mentor dashboard is locked because the KaiMentors payment wasn&apos;t received. Pay {amount} and
            everything opens again straight away. Your students still have access.
          </p>
        ) : null}
        <Row label="Card" value={summary.cardLabel ?? "No card saved"} />
        {hasCard && summary.phase === "paid" ? (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>
            Your card is charged automatically each month. We email you 3 days before.
          </p>
        ) : null}
      </div>

      {showPay ? (
        <div style={{ marginBottom: "1.25rem" }}>
          <PlatformPayButton label={`Pay ${amount} by card`} />
          <p style={{ color: "var(--text-muted)", fontSize: "0.82rem", margin: "0.5rem 0 0" }}>
            Secure card payment by Paystack. Your card is saved for the monthly payment, so you don&apos;t have to
            remember.
            {summary.phase === "paid" && summary.dueAt
              ? ` Paying now covers the month from ${date(summary.dueAt)}.`
              : ""}
          </p>
        </div>
      ) : !canPay && summary.phase !== "paid" ? (
        <p style={{ color: "var(--text-muted)", fontSize: "0.88rem", marginBottom: "1.25rem" }}>
          Only the academy owner can pay. Please ask them to open Settings → Billing.
        </p>
      ) : null}

      {eftInstructions && canPay && summary.phase !== "paid" ? (
        <details style={{ marginBottom: "1.25rem" }}>
          <summary style={{ cursor: "pointer", fontSize: "0.88rem" }}>Prefer EFT?</summary>
          <pre
            style={{
              whiteSpace: "pre-wrap",
              fontFamily: "inherit",
              fontSize: "0.85rem",
              lineHeight: 1.6,
              padding: "1rem",
              borderRadius: "0.75rem",
              background: "var(--surface-hover, #f8fafc)",
              border: "1px solid var(--border)",
              margin: "0.5rem 0 0",
            }}
          >
            {eftInstructions}
          </pre>
        </details>
      ) : null}

      {summary.payments.length ? (
        <div>
          <h3 style={{ margin: "0 0 0.5rem", fontSize: "0.95rem", fontWeight: 700 }}>Payments</h3>
          <div style={box}>
            {summary.payments.map((payment) => (
              <Row
                key={payment.reference}
                label={`${date(payment.paidAt)}${payment.periodStart && payment.periodEnd ? ` · covers ${date(payment.periodStart)} – ${date(payment.periodEnd)}` : ""}`}
                value={formatRandCents(payment.amountCents)}
              />
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
