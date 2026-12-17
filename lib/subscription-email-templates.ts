import type { BillingInterval } from "./billing-period";

// Same as formatPlanAmount / planPeriodWord in academy-plans.ts, kept here so
// this file has no runtime imports (Node tests load it directly).
function formatPlanAmount(cents: number): string {
  const rand = cents / 100;
  return `R${Number.isInteger(rand) ? rand.toLocaleString("en-ZA") : rand.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function planPeriodWord(interval: BillingInterval): string {
  return interval === "year" ? "year" : "month";
}

/** What every subscription email needs to know about the plan and the people. */
export interface SubscriptionEmailFacts {
  academyName: string;
  studentName: string;
  planLabel: string;
  amountCents: number;
  interval: BillingInterval;
  /** End of the paid period or trial (ISO). */
  periodEnd: string | null;
  /** "Visa •••• 4081", or null when no card is saved. */
  cardLabel: string | null;
  timeZone: string;
  /** Where the student opens their academy. */
  academyUrl: string;
  /** Where the mentor opens Subscriptions. */
  mentorUrl: string;
}

export interface EmailContent {
  subject: string;
  html: string;
}

export function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatEmailDate(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  try {
    return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric", timeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "long", year: "numeric" }).format(new Date(iso));
  }
}

function price(facts: Pick<SubscriptionEmailFacts, "amountCents" | "interval">) {
  return `${formatPlanAmount(facts.amountCents)}/${planPeriodWord(facts.interval)}`;
}

function layout(options: {
  eyebrow: string;
  title: string;
  paragraphs: string[];
  rows?: [string, string][];
  button?: { label: string; href: string };
  footer?: string;
}): string {
  const rows = options.rows?.length
    ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 24px;font-size:14px;">${options.rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 0;color:#6b7280;border-bottom:1px solid #f3f4f6;">${escapeHtml(label)}</td><td style="padding:8px 0;color:#111314;font-weight:600;text-align:right;border-bottom:1px solid #f3f4f6;">${escapeHtml(value)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  const button = options.button
    ? `<a href="${encodeURI(options.button.href)}" style="display:inline-block;background:#111314;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:15px;font-weight:700;">${escapeHtml(options.button.label)} →</a>`
    : "";
  const footer = options.footer
    ? `<p style="font-size:12px;color:#9ca3af;line-height:1.6;margin:28px 0 0;">${escapeHtml(options.footer)}</p>`
    : "";
  return `<!DOCTYPE html>
<html>
<body style="font-family:sans-serif;background:#f3f4f6;margin:0;padding:40px 0;">
  <div style="background:#fff;max-width:480px;margin:0 auto;border-radius:16px;padding:40px;border:1px solid #e5e7eb;">
    <p style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6b7280;margin:0 0 12px;">${escapeHtml(options.eyebrow)}</p>
    <h1 style="font-size:22px;font-weight:800;color:#111314;margin:0 0 16px;letter-spacing:-0.03em;">${escapeHtml(options.title)}</h1>
    ${options.paragraphs
      .map((text) => `<p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 16px;">${escapeHtml(text)}</p>`)
      .join("\n    ")}
    ${rows}
    ${button}
    ${footer}
  </div>
</body>
</html>`;
}

const NO_REFUNDS = "Payments are not refundable. You can cancel any time from your academy's account page, and you keep access until the end of the period you paid for.";

/** Student: a card payment went through (first payment or a renewal). */
export function receiptEmail(
  facts: SubscriptionEmailFacts,
  payment: { amountCents: number; reference: string; paidAt: string; renewal: boolean },
): EmailContent {
  const date = (iso: string | null) => formatEmailDate(iso, facts.timeZone);
  return {
    subject: `${facts.academyName}: payment received – ${formatPlanAmount(payment.amountCents)}`,
    html: layout({
      eyebrow: `${facts.academyName} · Receipt`,
      title: payment.renewal ? "Your plan has renewed" : "You're subscribed",
      paragraphs: [
        `Hi ${facts.studentName}, thank you. We received your payment for the ${facts.planLabel} plan at ${facts.academyName}.`,
      ],
      rows: [
        ["Plan", `${facts.planLabel} (${price(facts)})`],
        ["Amount paid", formatPlanAmount(payment.amountCents)],
        ["Paid on", date(payment.paidAt)],
        ...(facts.cardLabel ? ([["Card", facts.cardLabel]] as [string, string][]) : []),
        ["Access until", date(facts.periodEnd)],
        ["Next payment", date(facts.periodEnd)],
        ["Reference", payment.reference],
      ],
      button: { label: "Open my academy", href: facts.academyUrl },
      footer: NO_REFUNDS,
    }),
  };
}

/** Student: the mentor switched a plan on by hand (EFT / proof of payment). */
export function manualActivationEmail(facts: SubscriptionEmailFacts): EmailContent {
  return {
    subject: `${facts.academyName}: your ${facts.planLabel} plan is active`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your plan is active",
      paragraphs: [
        `Hi ${facts.studentName}, your mentor confirmed your payment and switched on the ${facts.planLabel} plan.`,
      ],
      rows: [
        ["Plan", `${facts.planLabel} (${price(facts)})`],
        ["Access until", formatEmailDate(facts.periodEnd, facts.timeZone)],
      ],
      button: { label: "Open my academy", href: facts.academyUrl },
    }),
  };
}

/** Student: a free trial started. */
export function trialStartedEmail(facts: SubscriptionEmailFacts): EmailContent {
  const end = formatEmailDate(facts.periodEnd, facts.timeZone);
  return {
    subject: `${facts.academyName}: your free trial has started`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your free trial has started",
      paragraphs: [
        `Hi ${facts.studentName}, you have full access to ${facts.academyName} until ${end}. No card is needed and nothing is charged.`,
        `To keep your access after the trial, subscribe to the ${facts.planLabel} plan (${price(facts)}) before ${end}.`,
      ],
      button: { label: "Open my academy", href: facts.academyUrl },
    }),
  };
}

/** Student: the free trial ends soon and they haven't subscribed. */
export function trialEndingEmail(facts: SubscriptionEmailFacts): EmailContent {
  const end = formatEmailDate(facts.periodEnd, facts.timeZone);
  return {
    subject: `${facts.academyName}: your free trial ends on ${end}`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your free trial ends soon",
      paragraphs: [
        `Hi ${facts.studentName}, your free trial at ${facts.academyName} ends on ${end}.`,
        `Subscribe before then to keep your courses, groups and chats. The ${facts.planLabel} plan is ${price(facts)}, and your first payment only starts when the trial ends.`,
      ],
      button: { label: "Subscribe now", href: facts.academyUrl },
    }),
  };
}

/** Student: a card renewal is coming up. */
export function renewalReminderEmail(facts: SubscriptionEmailFacts): EmailContent {
  const end = formatEmailDate(facts.periodEnd, facts.timeZone);
  return {
    subject: `${facts.academyName}: your plan renews on ${end}`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your plan renews soon",
      paragraphs: [
        `Hi ${facts.studentName}, your ${facts.planLabel} plan renews on ${end}. We'll charge ${formatPlanAmount(facts.amountCents)}${facts.cardLabel ? ` to your ${facts.cardLabel}` : " to your saved card"}.`,
        "Nothing to do if you want to keep learning. To stop the renewal, cancel from your academy's account page before that date.",
      ],
      rows: [
        ["Plan", `${facts.planLabel} (${price(facts)})`],
        ["Renews on", end],
      ],
      button: { label: "Manage my plan", href: facts.academyUrl },
      footer: NO_REFUNDS,
    }),
  };
}

/** Student: a renewal charge failed. */
export function paymentFailedEmail(facts: SubscriptionEmailFacts, retry: { attemptsLeft: number }): EmailContent {
  const end = formatEmailDate(facts.periodEnd, facts.timeZone);
  const next =
    retry.attemptsLeft > 0
      ? `We'll try your card again tomorrow (${retry.attemptsLeft} more ${retry.attemptsLeft === 1 ? "try" : "tries"}). Make sure it has enough funds, or pay with another card from your academy.`
      : "We won't try your card again. Subscribe again from your academy to keep your access.";
  return {
    subject: `${facts.academyName}: we couldn't renew your plan`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your payment didn't go through",
      paragraphs: [
        `Hi ${facts.studentName}, we couldn't charge ${formatPlanAmount(facts.amountCents)}${facts.cardLabel ? ` to your ${facts.cardLabel}` : ""} for your ${facts.planLabel} plan.`,
        next,
        `Your access lasts until ${end}.`,
      ],
      button: { label: "Open my academy", href: facts.academyUrl },
    }),
  };
}

/** Student: they cancelled; access continues until the period ends. */
export function cancelledEmail(facts: SubscriptionEmailFacts): EmailContent {
  const end = formatEmailDate(facts.periodEnd, facts.timeZone);
  return {
    subject: `${facts.academyName}: your plan won't renew`,
    html: layout({
      eyebrow: facts.academyName,
      title: "Your plan is cancelled",
      paragraphs: [
        `Hi ${facts.studentName}, your ${facts.planLabel} plan won't renew and your card won't be charged again.`,
        `You keep full access until ${end}. You can subscribe again any time.`,
      ],
      button: { label: "Open my academy", href: facts.academyUrl },
    }),
  };
}

/** Mentor: a student paid for a plan for the first time. */
export function mentorNewSubscriberEmail(facts: SubscriptionEmailFacts): EmailContent {
  return {
    subject: `New subscriber: ${facts.studentName} – ${facts.planLabel}`,
    html: layout({
      eyebrow: `${facts.academyName} · Subscriptions`,
      title: "You have a new subscriber",
      paragraphs: [`${facts.studentName} subscribed to your ${facts.planLabel} plan (${price(facts)}).`],
      rows: [
        ["Student", facts.studentName],
        ["Plan", `${facts.planLabel} (${price(facts)})`],
        ["Next payment", formatEmailDate(facts.periodEnd, facts.timeZone)],
      ],
      button: { label: "Open Subscriptions", href: facts.mentorUrl },
    }),
  };
}

/** Mentor: a student started a free trial. */
export function mentorTrialStartedEmail(facts: SubscriptionEmailFacts): EmailContent {
  return {
    subject: `Free trial started: ${facts.studentName}`,
    html: layout({
      eyebrow: `${facts.academyName} · Subscriptions`,
      title: "A student started a free trial",
      paragraphs: [
        `${facts.studentName} started a free trial of ${facts.academyName}. It ends on ${formatEmailDate(facts.periodEnd, facts.timeZone)}.`,
      ],
      button: { label: "Open Subscriptions", href: facts.mentorUrl },
    }),
  };
}

/** Mentor: a student cancelled their plan. */
export function mentorCancelledEmail(facts: SubscriptionEmailFacts): EmailContent {
  return {
    subject: `Cancelled: ${facts.studentName} – ${facts.planLabel}`,
    html: layout({
      eyebrow: `${facts.academyName} · Subscriptions`,
      title: "A student cancelled their plan",
      paragraphs: [
        `${facts.studentName} cancelled the ${facts.planLabel} plan (${price(facts)}). They keep access until ${formatEmailDate(facts.periodEnd, facts.timeZone)}, and won't be charged again.`,
      ],
      button: { label: "Open Subscriptions", href: facts.mentorUrl },
    }),
  };
}

/** Mentor: a renewal failed for the last time. */
export function mentorPaymentFailedEmail(facts: SubscriptionEmailFacts): EmailContent {
  return {
    subject: `Payment failed: ${facts.studentName} – ${facts.planLabel}`,
    html: layout({
      eyebrow: `${facts.academyName} · Subscriptions`,
      title: "A renewal payment failed",
      paragraphs: [
        `We couldn't renew ${facts.studentName}'s ${facts.planLabel} plan (${price(facts)}) after several tries. We've emailed them to pay again. Their access ends on ${formatEmailDate(facts.periodEnd, facts.timeZone)} unless they do.`,
      ],
      button: { label: "Open Subscriptions", href: facts.mentorUrl },
    }),
  };
}
