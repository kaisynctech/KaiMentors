"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRand } from "@/lib/billing-period";
import { platformFeeCents } from "@/lib/payout-split";
import styles from "./payout-settings.module.css";

type AccountType = "personal" | "business";

interface PayoutSettingsProps {
  mode: "platform" | "subaccount" | null;
  account: {
    holderName: string | null;
    bankName: string | null;
    bankCode: string | null;
    accountLast4: string | null;
    accountType: AccountType | null;
    status: "unverified" | "verified" | "pending_review" | "rejected";
    method: "paystack" | "bank_letter" | "platform" | null;
    verifiedAt: string | null;
    reviewNote: string | null;
  } | null;
  feePercent: number;
  banks: { name: string; code: string; verifiable: AccountType[] }[];
  canEdit: boolean;
  paystackReady: boolean;
}

const EXAMPLE_CENTS = 10000;
// Paystack SA local card fee: 2.9% + R1, plus 15% VAT. Only for the example.
const examplePaystackFee = Math.round((EXAMPLE_CENTS * 0.029 + 100) * 1.15);

function longDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { dateStyle: "long" }) : "";
}

export function PayoutSettings({ mode, account, feePercent, banks, canEdit, paystackReady }: PayoutSettingsProps) {
  const router = useRouter();
  const hasAccount = Boolean(account?.accountLast4);
  const [editing, setEditing] = useState(!hasAccount || account?.status === "rejected");
  const [holderName, setHolderName] = useState(account?.holderName ?? "");
  const [bankCode, setBankCode] = useState(account?.bankCode ?? "");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountType, setAccountType] = useState<AccountType>(account?.accountType ?? "personal");
  const [documentType, setDocumentType] = useState<"identityNumber" | "passportNumber">("identityNumber");
  const [documentNumber, setDocumentNumber] = useState("");
  const [letter, setLetter] = useState<File | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  const fee = platformFeeCents(EXAMPLE_CENTS, feePercent);
  const mentorGets = EXAMPLE_CENTS - fee - examplePaystackFee;
  const bank = banks.find((item) => item.code === bankCode) ?? null;
  const canCheck = bank ? bank.verifiable.includes(accountType) : true;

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

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setMessage(null);
    setPending(true);
    try {
      const body = new FormData();
      body.set("holderName", holderName);
      body.set("bankCode", bankCode);
      body.set("accountNumber", accountNumber);
      body.set("accountType", accountType);
      if (canCheck) {
        body.set("documentType", accountType === "business" ? "businessRegistrationNumber" : documentType);
        body.set("documentNumber", documentNumber);
      } else if (letter) {
        body.set("letter", letter);
      }
      const response = await fetch("/api/payouts/account", { method: "POST", body, signal: AbortSignal.timeout(60000) });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; status?: string };
      if (!response.ok || !data.ok) throw new Error(data.error ?? "Could not save the bank account.");
      setMessage({
        ok: true,
        text:
          data.status === "verified"
            ? "Verified with your bank. Card payments are on and pay out to this account."
            : "Thanks. KaiMentors will check your bank letter, and card payments switch on once it's approved.",
      });
      setEditing(false);
      setAccountNumber("");
      setDocumentNumber("");
      setLetter(null);
      router.refresh();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Could not save the bank account." });
    } finally {
      setPending(false);
    }
  }

  const statusBadge =
    account?.status === "verified" ? (
      <span className={styles.badge}>Verified · card payments on</span>
    ) : account?.status === "pending_review" ? (
      <span className={`${styles.badge} ${styles.badgeOff}`}>Waiting for KaiMentors to check your bank letter</span>
    ) : account?.status === "rejected" ? (
      <span className={`${styles.badge} ${styles.badgeBad}`}>Not approved</span>
    ) : null;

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

      {message?.ok ? <p className={styles.ok}>{message.text}</p> : null}

      {hasAccount && !editing ? (
        <div className={styles.card}>
          {statusBadge}
          <div className={styles.row}><span>Account holder</span><strong>{account?.holderName}</strong></div>
          <div className={styles.row}><span>Bank</span><strong>{account?.bankName}</strong></div>
          <div className={styles.row}><span>Account</span><strong>{account?.accountType === "business" ? "Business" : "Personal"} •••• {account?.accountLast4}</strong></div>
          {account?.status === "verified" ? (
            <p className={styles.muted}>
              {account.method === "paystack" ? "Checked with your bank" : "Bank letter approved"} on {longDate(account.verifiedAt)}.
            </p>
          ) : null}
          {canEdit ? (
            <div className={styles.actions}>
              <button className={styles.ghost} onClick={() => setEditing(true)} type="button">Change bank account</button>
            </div>
          ) : (
            <p className={styles.muted}>Only the academy owner can change this.</p>
          )}
        </div>
      ) : (
        <div className={styles.card}>
          {account?.status === "rejected" ? (
            <p className={styles.error}>
              Your last bank account wasn&apos;t approved{account.reviewNote ? `: ${account.reviewNote}` : "."} Please add it again.
            </p>
          ) : !hasAccount ? (
            <span className={`${styles.badge} ${styles.badgeOff}`}>Card payments off until your bank account is verified</span>
          ) : null}
          {!paystackReady ? (
            <p className={styles.error}>Card payments are not switched on for the platform yet.</p>
          ) : !canEdit ? (
            <p className={styles.muted}>Only the academy owner can add the payout bank account.</p>
          ) : (
            <form className={styles.form} onSubmit={submit}>
              <fieldset className={styles.choice}>
                <legend>Account type</legend>
                <label><input checked={accountType === "personal"} name="accountType" onChange={() => setAccountType("personal")} type="radio" /> Personal</label>
                <label><input checked={accountType === "business"} name="accountType" onChange={() => setAccountType("business")} type="radio" /> Business</label>
              </fieldset>
              <label className={styles.field}>
                {accountType === "business" ? "Registered business name" : "Account holder's full name"}
                <input maxLength={120} onChange={(event) => setHolderName(event.target.value)} required value={holderName} />
                <small>Exactly as your bank has it.</small>
              </label>
              <label className={styles.field}>
                Bank
                <select onChange={(event) => setBankCode(event.target.value)} required value={bankCode}>
                  <option value="">Choose your bank</option>
                  {banks.map((item) => (
                    <option key={item.code} value={item.code}>{item.name}</option>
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
                  placeholder={hasAccount ? `Current ends in ${account?.accountLast4}` : ""}
                  required
                  value={accountNumber}
                />
              </label>

              {bank && canCheck ? (
                <>
                  <p className={styles.muted}>We check this account with {bank.name} before saving it.</p>
                  {accountType === "personal" ? (
                    <fieldset className={styles.choice}>
                      <legend>Your ID</legend>
                      <label><input checked={documentType === "identityNumber"} name="documentType" onChange={() => setDocumentType("identityNumber")} type="radio" /> SA ID</label>
                      <label><input checked={documentType === "passportNumber"} name="documentType" onChange={() => setDocumentType("passportNumber")} type="radio" /> Passport</label>
                    </fieldset>
                  ) : null}
                  <label className={styles.field}>
                    {accountType === "business" ? "Company registration number" : documentType === "passportNumber" ? "Passport number" : "SA ID number"}
                    <input
                      autoComplete="off"
                      inputMode={accountType === "personal" && documentType === "identityNumber" ? "numeric" : "text"}
                      maxLength={20}
                      onChange={(event) => setDocumentNumber(event.target.value)}
                      placeholder={accountType === "business" ? "2015/123456/07" : ""}
                      required
                      value={documentNumber}
                    />
                    <small>Only used for the bank check. We don&apos;t store it.</small>
                  </label>
                </>
              ) : bank ? (
                <label className={styles.field}>
                  Bank confirmation letter
                  <input
                    accept="application/pdf,image/png,image/jpeg,image/webp"
                    onChange={(event) => setLetter(event.target.files?.[0] ?? null)}
                    required
                    type="file"
                  />
                  <small>
                    {bank.name} can&apos;t be checked automatically for {accountType} accounts. Upload a stamped letter or
                    statement from the bank showing the account holder and number (PDF or photo, up to 4 MB). KaiMentors
                    approves it, usually within a day.
                  </small>
                </label>
              ) : null}

              {message && !message.ok ? <p className={styles.error}>{message.text}</p> : null}
              <div className={styles.actions}>
                <button className={styles.primary} disabled={pending || !bank} type="submit">
                  {pending ? "Checking…" : bank && canCheck ? "Verify and save" : "Send for approval"}
                </button>
                {hasAccount ? (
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
