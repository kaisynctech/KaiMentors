"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatRand } from "@/lib/billing-period";
import {
  FREE_BANK_CHECKS,
  isSouthAfricanIdNumber,
  normalizeAccountNumber,
  normalizeCompanyRegistration,
  platformFeeCents,
} from "@/lib/payout-split";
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
  /** Bank checks this academy can still run (two free, then R10 each). */
  checksLeft: number;
  freeChecksUsed: number;
  checkFeeResult: "paid" | "failed" | "pending" | null;
}

const EXAMPLE_CENTS = 10000;
// Paystack SA local card fee: 2.9% + R1, plus 15% VAT. Only for the example.
const examplePaystackFee = Math.round((EXAMPLE_CENTS * 0.029 + 100) * 1.15);

function longDate(value: string | null) {
  return value ? new Date(value).toLocaleDateString(undefined, { dateStyle: "long" }) : "";
}

export function PayoutSettings({
  mode,
  account,
  feePercent,
  banks,
  canEdit,
  paystackReady,
  checksLeft,
  freeChecksUsed,
  checkFeeResult,
}: PayoutSettingsProps) {
  const router = useRouter();
  const hasAccount = Boolean(account?.accountLast4);
  const [editing, setEditing] = useState(!hasAccount || account?.status !== "verified");
  const [holderName, setHolderName] = useState(account?.holderName ?? "");
  const [bankCode, setBankCode] = useState(account?.bankCode ?? "");
  const [accountNumber, setAccountNumber] = useState("");
  const [accountType, setAccountType] = useState<AccountType>(account?.accountType ?? "personal");
  const [documentType, setDocumentType] = useState<"identityNumber" | "passportNumber">("identityNumber");
  const [documentNumber, setDocumentNumber] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [left, setLeft] = useState(checksLeft);
  const [paying, setPaying] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, setPending] = useState(false);

  const fee = platformFeeCents(EXAMPLE_CENTS, feePercent);
  const mentorGets = EXAMPLE_CENTS - fee - examplePaystackFee;
  // Only banks Paystack can check for this account type can be chosen.
  const checkable = banks.filter((item) => item.verifiable.includes(accountType));
  const unsupported = banks.filter((item) => !item.verifiable.includes(accountType));
  const bank = checkable.find((item) => item.code === bankCode) ?? null;

  /** Everything we can check for free, before the paid bank check. */
  function localProblem(): string | null {
    if (holderName.trim().length < 2) return "Enter the account holder's name exactly as the bank has it.";
    if (!bank) return "Choose your bank from the list.";
    if (!normalizeAccountNumber(accountNumber)) return "Enter the account number using digits only.";
    if (accountType === "business") {
      if (!normalizeCompanyRegistration(documentNumber)) return "Enter the company registration number like 2015/123456/07.";
    } else if (documentType === "identityNumber") {
      if (!isSouthAfricanIdNumber(documentNumber.trim())) return "That SA ID number isn't valid. Check all 13 digits.";
    } else if (!/^[A-Za-z0-9]{6,20}$/.test(documentNumber.trim())) {
      return "Enter a valid passport number.";
    }
    return null;
  }

  function review(event: React.FormEvent) {
    event.preventDefault();
    const problem = localProblem();
    if (problem) {
      setMessage({ ok: false, text: problem });
      return;
    }
    setMessage(null);
    setConfirming(true);
  }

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

  async function payForCheck() {
    setPaying(true);
    setMessage(null);
    try {
      const response = await fetch("/api/payouts/check-fee", { method: "POST", signal: AbortSignal.timeout(20000) });
      const data = (await response.json().catch(() => ({}))) as { authorizationUrl?: string; error?: string };
      if (!response.ok || !data.authorizationUrl) throw new Error(data.error ?? "Could not start the payment.");
      window.location.assign(data.authorizationUrl);
    } catch (error) {
      setPaying(false);
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Could not start the payment." });
    }
  }

  async function submit() {
    setMessage(null);
    setPending(true);
    try {
      const body = new FormData();
      body.set("holderName", holderName);
      body.set("bankCode", bankCode);
      body.set("accountNumber", accountNumber);
      body.set("accountType", accountType);
      body.set("documentType", accountType === "business" ? "businessRegistrationNumber" : documentType);
      body.set("documentNumber", documentNumber);
      const response = await fetch("/api/payouts/account", { method: "POST", body, signal: AbortSignal.timeout(60000) });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string; needsFee?: boolean };
      if (data.needsFee) setLeft(0);
      if (!response.ok || !data.ok) {
        // A check that reached the bank uses one up, even when it fails.
        if (response.status === 400 && /couldn't verify/.test(data.error ?? "")) setLeft((value) => Math.max(0, value - 1));
        throw new Error(data.error ?? "Could not save the bank account.");
      }
      setMessage({ ok: true, text: "Verified with your bank. Card payments are on and pay out to this account." });
      setEditing(false);
      setConfirming(false);
      setAccountNumber("");
      setDocumentNumber("");
      router.refresh();
    } catch (error) {
      setConfirming(false);
      setMessage({ ok: false, text: error instanceof Error ? error.message : "Could not save the bank account." });
    } finally {
      setPending(false);
    }
  }

  const statusBadge =
    account?.status === "verified" ? (
      <span className={styles.badge}>Verified · card payments on</span>
    ) : (
      <span className={`${styles.badge} ${styles.badgeOff}`}>Not verified · card payments off</span>
    );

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
      {checkFeeResult === "paid" ? <p className={styles.ok}>Payment received. You have another bank check.</p> : null}
      {checkFeeResult === "failed" ? <p className={styles.error}>The R10 payment didn&apos;t go through, so no check was added.</p> : null}
      {checkFeeResult === "pending" ? <p className={styles.muted}>We&apos;re still confirming your R10 payment. Refresh in a minute.</p> : null}

      {hasAccount && !editing ? (
        <div className={styles.card}>
          {statusBadge}
          <div className={styles.row}><span>Account holder</span><strong>{account?.holderName}</strong></div>
          <div className={styles.row}><span>Bank</span><strong>{account?.bankName}</strong></div>
          <div className={styles.row}><span>Account</span><strong>{account?.accountType === "business" ? "Business" : "Personal"} •••• {account?.accountLast4}</strong></div>
          {account?.status === "verified" ? (
            <p className={styles.muted}>
              Checked with your bank on {longDate(account.verifiedAt)}.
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
          {hasAccount && account?.status !== "verified" ? (
            <p className={styles.error}>Your bank account isn&apos;t verified yet. Please add it again.</p>
          ) : !hasAccount ? (
            <span className={`${styles.badge} ${styles.badgeOff}`}>Card payments off until your bank account is verified</span>
          ) : null}
          {!paystackReady ? (
            <p className={styles.error}>Card payments are not switched on for the platform yet.</p>
          ) : !canEdit ? (
            <p className={styles.muted}>Only the academy owner can add the payout bank account.</p>
          ) : (
            confirming && bank ? (
              <div className={styles.form}>
                <strong>Please confirm these details</strong>
                <p className={styles.muted}>
                  We&apos;ll check them with {bank.name}. They must match the bank&apos;s records exactly. This uses one of
                  your {left} remaining check{left === 1 ? "" : "s"}.
                </p>
                <div className={styles.example}>
                  <span>Account type: <strong>{accountType === "business" ? "Business" : "Personal"}</strong></span>
                  <span>Account holder: <strong>{holderName.trim()}</strong></span>
                  <span>Bank: <strong>{bank.name}</strong></span>
                  <span>Account number: <strong>{normalizeAccountNumber(accountNumber)}</strong></span>
                  <span>
                    {accountType === "business" ? "Company registration" : documentType === "passportNumber" ? "Passport" : "SA ID"}:{" "}
                    <strong>{documentNumber.trim()}</strong>
                  </span>
                </div>
                <div className={styles.actions}>
                  <button className={styles.primary} disabled={pending} onClick={submit} type="button">
                    {pending ? "Checking with the bank…" : "Yes, verify and save"}
                  </button>
                  <button className={styles.ghost} disabled={pending} onClick={() => setConfirming(false)} type="button">
                    Edit
                  </button>
                </div>
              </div>
            ) : (
            <form className={styles.form} onSubmit={review}>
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
                <select onChange={(event) => setBankCode(event.target.value)} required value={bank ? bankCode : ""}>
                  <option value="">Choose your bank</option>
                  {checkable.map((item) => (
                    <option key={item.code} value={item.code}>{item.name}</option>
                  ))}
                </select>
                {unsupported.length ? (
                  <small>
                    Not listed? Only banks we can verify automatically for {accountType} accounts are shown. Please use an
                    account at one of these banks.
                  </small>
                ) : null}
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
              <p className={styles.muted}>
                {left > 0
                  ? `Bank checks left: ${left}. The first ${FREE_BANK_CHECKS} are free (${freeChecksUsed} used); after that each check costs R10, so please double-check your details.`
                  : "You've used your free bank checks. Each extra check costs R10, paid by card first."}
              </p>
              {message && !message.ok ? <p className={styles.error}>{message.text}</p> : null}
              <div className={styles.actions}>
                {left > 0 ? (
                  <button className={styles.primary} type="submit">Continue</button>
                ) : (
                  <button className={styles.primary} disabled={paying} onClick={payForCheck} type="button">
                    {paying ? "Opening Paystack…" : "Pay R10 for another bank check"}
                  </button>
                )}
                {hasAccount && account?.status === "verified" ? (
                  <button className={styles.ghost} onClick={() => setEditing(false)} type="button">Cancel</button>
                ) : null}
              </div>
              {banks.length === 0 ? <p className={styles.error}>The bank list didn&apos;t load. Refresh the page.</p> : null}
            </form>
            )
          )}
        </div>
      )}
    </section>
  );
}
