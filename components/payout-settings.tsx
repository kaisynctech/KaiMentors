"use client";

import { useState, useTransition } from "react";
import { savePayoutAccount } from "@/app/dashboard/settings/payout-actions";
import { formatRand } from "@/lib/billing-period";
import { platformFeeCents } from "@/lib/payout-split";
import styles from "./payout-settings.module.css";

interface PayoutSettingsProps {
  mode: "platform" | "subaccount" | null;
  account: {
    businessName: string | null;
    bankName: string | null;
    bankCode: string | null;
    accountLast4: string | null;
    accountName: string | null;
  } | null;
  feePercent: number;
  banks: { name: string; code: string }[];
  canEdit: boolean;
  paystackReady: boolean;
}

const EXAMPLE_CENTS = 10000;
// Paystack SA local card fee: 2.9% + R1, plus 15% VAT. Only for the example.
const examplePaystackFee = Math.round((EXAMPLE_CENTS * 0.029 + 100) * 1.15);

export function PayoutSettings({ mode, account, feePercent, banks, canEdit, paystackReady }: PayoutSettingsProps) {
  const [editing, setEditing] = useState(!account?.accountLast4);
  const [businessName, setBusinessName] = useState(account?.businessName ?? "");
  const [bankCode, setBankCode] = useState(account?.bankCode ?? "");
  const [accountNumber, setAccountNumber] = useState("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  const fee = platformFeeCents(EXAMPLE_CENTS, feePercent);
  const mentorGets = EXAMPLE_CENTS - fee - examplePaystackFee;

  if (mode === "platform") {
    return (
      <section className={styles.wrap}>
        <div className={styles.card}>
          <p className="eyebrow">Payouts</p>
          <h2 className={styles.title}>Payments go to the KaiMentors account</h2>
          <p className={styles.muted}>
            This is KaiMentors&apos; own academy, so student card payments are paid straight into the platform&apos;s
            Paystack account, with no split.
          </p>
        </div>
      </section>
    );
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    startTransition(async () => {
      const result = await savePayoutAccount({ businessName, bankCode, accountNumber });
      if (result.ok) {
        setMessage({ ok: true, text: "Saved. Student card payments now pay out to this account." });
        setEditing(false);
        setAccountNumber("");
      } else {
        setMessage({ ok: false, text: result.error });
      }
    });
  }

  return (
    <section className={styles.wrap}>
      <div className={styles.card}>
        <p className="eyebrow">Payouts</p>
        <h2 className={styles.title}>Get paid for your plans</h2>
        <p className={styles.muted}>
          When a student pays for a plan by card, Paystack splits the payment straight away: your share goes
          to your bank account and KaiMentors keeps {feePercent}%. Paystack&apos;s own card fee comes out of your share.
        </p>
        <div className={styles.example}>
          <strong>Example: a student pays {formatRand(EXAMPLE_CENTS)}</strong>
          <span>KaiMentors {feePercent}%: {formatRand(fee)}</span>
          <span>Paystack card fee (about): {formatRand(examplePaystackFee)}</span>
          <span>
            You receive about <strong>{formatRand(mentorGets)}</strong>
          </span>
        </div>
      </div>

      {account?.accountLast4 && !editing ? (
        <div className={styles.card}>
          <span className={styles.badge}>Card payments on</span>
          <div className={styles.row}><span>Account holder</span><strong>{account.accountName || account.businessName}</strong></div>
          <div className={styles.row}><span>Bank</span><strong>{account.bankName}</strong></div>
          <div className={styles.row}><span>Account</span><strong>•••• {account.accountLast4}</strong></div>
          {canEdit ? (
            <div className={styles.actions}>
              <button className={styles.ghost} onClick={() => setEditing(true)} type="button">Change bank account</button>
            </div>
          ) : (
            <p className={styles.muted}>Only the academy owner can change this.</p>
          )}
          {message ? <p className={message.ok ? styles.ok : styles.error}>{message.text}</p> : null}
        </div>
      ) : (
        <div className={styles.card}>
          {!account?.accountLast4 ? (
            <span className={`${styles.badge} ${styles.badgeOff}`}>Card payments off until you add a bank account</span>
          ) : null}
          {!paystackReady ? (
            <p className={styles.error}>Card payments are not switched on for the platform yet.</p>
          ) : !canEdit ? (
            <p className={styles.muted}>Only the academy owner can add the payout bank account.</p>
          ) : (
            <form className={styles.form} onSubmit={submit}>
              <label className={styles.field}>
                Account holder or business name
                <input
                  autoComplete="name"
                  maxLength={120}
                  onChange={(event) => setBusinessName(event.target.value)}
                  required
                  value={businessName}
                />
              </label>
              <label className={styles.field}>
                Bank
                <select onChange={(event) => setBankCode(event.target.value)} required value={bankCode}>
                  <option value="">Choose your bank</option>
                  {banks.map((bank) => (
                    <option key={bank.code} value={bank.code}>{bank.name}</option>
                  ))}
                </select>
              </label>
              <label className={styles.field}>
                Account number
                <input
                  autoComplete="off"
                  inputMode="numeric"
                  maxLength={20}
                  onChange={(event) => setAccountNumber(event.target.value)}
                  placeholder={account?.accountLast4 ? `Current ends in ${account.accountLast4}` : ""}
                  required
                  value={accountNumber}
                />
              </label>
              {message && !message.ok ? <p className={styles.error}>{message.text}</p> : null}
              <div className={styles.actions}>
                <button className={styles.primary} disabled={pending} type="submit">
                  {pending ? "Saving…" : "Save bank account"}
                </button>
                {account?.accountLast4 ? (
                  <button className={styles.ghost} onClick={() => setEditing(false)} type="button">Cancel</button>
                ) : null}
              </div>
              {banks.length === 0 ? <p className={styles.error}>The bank list didn&apos;t load. Refresh the page.</p> : null}
            </form>
          )}
        </div>
      )}
    </section>
  );
}
