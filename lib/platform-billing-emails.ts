import type { EmailContent } from "./subscription-email-templates";

// Small copies of the helpers in subscription-email-templates.ts, so this file
// has no runtime imports (Node tests load it directly).
function escapeHtml(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatEmailDate(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
  try {
    return new Intl.DateTimeFormat("en-ZA", { ...options, timeZone }).format(new Date(iso));
  } catch {
    return new Intl.DateTimeFormat("en-ZA", options).format(new Date(iso));
  }
}

export interface PlatformEmailFacts {
  academyName: string;
  ownerName: string;
  amountCents: number;
  /** When payment is due (end of the paid period). */
  dueAt: string | null;
  /** When the mentor dashboard locks if unpaid. */
  lockAt: string | null;
  cardLabel: string | null;
  billingUrl: string;
  timeZone: string;
}

function rand(cents: number) {
  const value = cents / 100;
  return `R${Number.isInteger(value) ? value.toLocaleString("en-ZA") : value.toFixed(2)}`;
}

function layout(eyebrow: string, title: string, paragraphs: string[], button: string, url: string, rows: [string, string][] = []) {
  const table = rows.length
    ? `<table role="presentation" style="width:100%;border-collapse:collapse;margin:0 0 24px;font-size:14px;">${rows
        .map(
          ([label, value]) =>
            `<tr><td style="padding:8px 0;color:#6b7280;border-bottom:1px solid #f3f4f6;">${escapeHtml(label)}</td><td style="padding:8px 0;color:#111314;font-weight:600;text-align:right;border-bottom:1px solid #f3f4f6;">${escapeHtml(value)}</td></tr>`,
        )
        .join("")}</table>`
    : "";
  return `<!DOCTYPE html>
<html>
<body style="font-family:sans-serif;background:#f3f4f6;margin:0;padding:40px 0;">
  <div style="background:#fff;max-width:480px;margin:0 auto;border-radius:16px;padding:40px;border:1px solid #e5e7eb;">
    <p style="font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:#6b7280;margin:0 0 12px;">${escapeHtml(eyebrow)}</p>
    <h1 style="font-size:22px;font-weight:800;color:#111314;margin:0 0 16px;letter-spacing:-0.03em;">${escapeHtml(title)}</h1>
    ${paragraphs.map((text) => `<p style="font-size:15px;color:#374151;line-height:1.6;margin:0 0 16px;">${escapeHtml(text)}</p>`).join("\n    ")}
    ${table}
    <a href="${encodeURI(url)}" style="display:inline-block;background:#111314;color:#fff;text-decoration:none;padding:12px 24px;border-radius:8px;font-size:15px;font-weight:700;">${escapeHtml(button)} →</a>
    <p style="font-size:12px;color:#9ca3af;line-height:1.6;margin:28px 0 0;">Your students keep their access whatever happens with this payment.</p>
  </div>
</body>
</html>`;
}

const EYEBROW = "KaiMentors · Billing";

/** No card saved: the monthly fee is due soon. */
export function platformDueSoonEmail(facts: PlatformEmailFacts): EmailContent {
  const due = formatEmailDate(facts.dueAt, facts.timeZone);
  return {
    subject: `KaiMentors: ${rand(facts.amountCents)} for ${facts.academyName} is due on ${due}`,
    html: layout(
      EYEBROW,
      `Your KaiMentors payment is due on ${due}`,
      [
        `Hi ${facts.ownerName}, KaiMentors for ${facts.academyName} is ${rand(facts.amountCents)} a month. Your next payment is due on ${due}.`,
        "Pay by card on your Billing page. Your card is then charged automatically each month, so you never have to remember.",
      ],
      "Pay now",
      facts.billingUrl,
      [
        ["Academy", facts.academyName],
        ["Amount", `${rand(facts.amountCents)}/month`],
        ["Due on", due],
      ],
    ),
  };
}

/** Card saved: we'll charge it soon. */
export function platformChargeSoonEmail(facts: PlatformEmailFacts): EmailContent {
  const due = formatEmailDate(facts.dueAt, facts.timeZone);
  return {
    subject: `KaiMentors: we'll charge ${rand(facts.amountCents)} on ${due}`,
    html: layout(
      EYEBROW,
      "Your KaiMentors plan renews soon",
      [
        `Hi ${facts.ownerName}, on ${due} we'll charge ${rand(facts.amountCents)}${facts.cardLabel ? ` to your ${facts.cardLabel}` : " to your saved card"} for ${facts.academyName}. Nothing to do.`,
      ],
      "Open Billing",
      facts.billingUrl,
    ),
  };
}

export function platformReceiptEmail(
  facts: PlatformEmailFacts,
  payment: { amountCents: number; reference: string; paidAt: string; periodStart: string; periodEnd: string },
): EmailContent {
  const date = (iso: string) => formatEmailDate(iso, facts.timeZone);
  return {
    subject: `KaiMentors receipt: ${rand(payment.amountCents)} for ${facts.academyName}`,
    html: layout(
      `${EYEBROW} · Receipt`,
      "Thank you, payment received",
      [`Hi ${facts.ownerName}, we received your KaiMentors payment for ${facts.academyName}.`],
      "Open Billing",
      facts.billingUrl,
      [
        ["Amount", rand(payment.amountCents)],
        ["Paid on", date(payment.paidAt)],
        ["Covers", `${date(payment.periodStart)} – ${date(payment.periodEnd)}`],
        ...(facts.cardLabel ? ([["Card", facts.cardLabel]] as [string, string][]) : []),
        ["Next payment", date(payment.periodEnd)],
        ["Reference", payment.reference],
      ],
    ),
  };
}

export function platformPaymentFailedEmail(facts: PlatformEmailFacts, attemptsLeft: number): EmailContent {
  const lock = formatEmailDate(facts.lockAt, facts.timeZone);
  return {
    subject: `KaiMentors: we couldn't charge your card for ${facts.academyName}`,
    html: layout(
      EYEBROW,
      "Your KaiMentors payment didn't go through",
      [
        `Hi ${facts.ownerName}, we couldn't charge ${rand(facts.amountCents)}${facts.cardLabel ? ` to your ${facts.cardLabel}` : ""} for ${facts.academyName}.`,
        attemptsLeft > 0
          ? `We'll try again tomorrow. You can also pay now from your Billing page.`
          : "We won't try that card again. Please pay from your Billing page.",
        `If it isn't paid by ${lock}, your mentor dashboard will lock until it is.`,
      ],
      "Pay now",
      facts.billingUrl,
    ),
  };
}

export function platformOverdueEmail(facts: PlatformEmailFacts): EmailContent {
  const lock = formatEmailDate(facts.lockAt, facts.timeZone);
  return {
    subject: `KaiMentors: payment overdue – ${facts.academyName} locks on ${lock}`,
    html: layout(
      EYEBROW,
      "Your KaiMentors payment is overdue",
      [
        `Hi ${facts.ownerName}, your ${rand(facts.amountCents)} KaiMentors payment for ${facts.academyName} was due on ${formatEmailDate(facts.dueAt, facts.timeZone)}.`,
        `Please pay by ${lock}. After that your mentor dashboard locks until it's paid.`,
      ],
      "Pay now",
      facts.billingUrl,
    ),
  };
}

export function platformLockedEmail(facts: PlatformEmailFacts): EmailContent {
  return {
    subject: `KaiMentors: your dashboard for ${facts.academyName} is locked`,
    html: layout(
      EYEBROW,
      "Your mentor dashboard is locked",
      [
        `Hi ${facts.ownerName}, your KaiMentors payment for ${facts.academyName} wasn't received, so your mentor dashboard is locked.`,
        `Pay ${rand(facts.amountCents)} on your Billing page and everything opens again straight away.`,
      ],
      "Pay now",
      facts.billingUrl,
    ),
  };
}
