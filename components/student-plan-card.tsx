import Link from "next/link";
import { PaymentProofForm } from "@/components/payment-proof-form";
import { findPlan, planPriceLabel, type AcademyPlan } from "@/lib/academy-plans";
import styles from "./student-plan-card.module.css";

interface StudentPlanCardProps {
  subscription: { plan_id: string; status: string; current_period_end: string | null } | null;
  paymentProofWaiting: { planId: string | null; sentAt: string } | null;
  portalId: string;
  /** The student's dashboard, where the plans and card checkout live. */
  plansHref: string;
  /** The academy's plans, archived ones included so an old plan still shows its name. */
  plans: AcademyPlan[];
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-ZA", { dateStyle: "long" }).format(new Date(value));
}

/** Subscription academies: the student's plan on My account, with upgrades. */
export function StudentPlanCard({
  subscription,
  paymentProofWaiting,
  portalId,
  plansHref,
  plans,
}: StudentPlanCardProps) {
  const plan = subscription ? findPlan(plans, subscription.plan_id) : null;
  const until = subscription?.current_period_end
    ? formatDate(subscription.current_period_end)
    : null;
  const statusLine = !subscription
    ? "You are not on a plan yet."
    : subscription.status === "active"
      ? `Active${until ? `, paid until ${until}` : ""}.`
      : subscription.status === "cancelled"
        ? `Cancelled. You keep access until ${until ?? "the end of your period"}.`
        : `Your last payment failed. You keep access until ${until ?? "the end of your period"}.`;
  const upgrades = plans.filter(
    (option) => option.active && option.id !== plan?.id && (!plan || option.amountCents > plan.amountCents),
  );

  return (
    <section className={styles.card}>
      <p className={styles.eyebrow}>My plan</p>
      <div className={styles.current}>
        <div>
          <p className={styles.planName}>{plan?.label ?? "No plan"}</p>
          {plan ? <p className={styles.price}>{planPriceLabel(plan)}</p> : null}
        </div>
        <p className={styles.status}>{statusLine}</p>
      </div>
      {plan ? (
        <ul className={styles.features}>
          {plan.features.map((feature) => (
            <li key={feature}>{feature}</li>
          ))}
        </ul>
      ) : null}

      {upgrades.length > 0 ? (
        <div className={styles.upgrades}>
          <strong>{plan ? "Upgrade your plan" : "Choose a plan"}</strong>
          <div className={styles.upgradeGrid}>
            {upgrades.map((option) => (
              <div className={styles.upgrade} key={option.id}>
                <p className={styles.planName}>{option.label}</p>
                <p className={styles.price}>{planPriceLabel(option)}</p>
                <p className={styles.desc}>{option.description}</p>
              </div>
            ))}
          </div>
          {!plan ? (
            <p className={styles.note}>
              To pay by card, <Link href={plansHref}>open the plans on your dashboard</Link>.
            </p>
          ) : null}
        </div>
      ) : (
        <p className={styles.note}>You are on our top plan.</p>
      )}

      {upgrades.length > 0 || paymentProofWaiting ? (
        <PaymentProofForm
          defaultPlanId={upgrades[0]?.id ?? plan?.id ?? null}
          intro={
            plan
              ? "Pay the new plan by EFT or bank deposit, then send your proof of payment. Your mentor checks it and switches you to the new plan."
              : "Send your proof of payment here. Your mentor checks it and switches your plan on."
          }
          paymentProofWaiting={paymentProofWaiting}
          plans={plans}
          portalId={portalId}
          title={plan ? "Upgrade by EFT or bank deposit" : "Paid by EFT or bank deposit?"}
        />
      ) : null}
    </section>
  );
}
