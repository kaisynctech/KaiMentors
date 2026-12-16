"use client";

import { Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PROFILE_TRADING_LEVELS, PROFILE_YEARS_TRADING } from "@/lib/student-profile-options";
import styles from "./student-profile-form.module.css";

export interface StudentProfileValues {
  applicationId: string;
  fullName: string;
  phoneNumber: string;
  country: string;
  province: string;
  tradingLevel: string;
  yearsTrading: string;
  tradingChallenge: string;
  notificationsOptIn: boolean;
}

export interface StudentProfileFacts {
  email: string;
  academyName: string;
  xmId: string | null;
  /** Subscription academies don't use broker IDs. */
  hideXmId?: boolean;
  /** What the academy calls the account: "XM ID", "{broker} account" or "Trading account". */
  accountLabel?: string;
  statusLabel: string;
  joinedAt: string | null;
  verifiedAt: string | null;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Date(value).toLocaleDateString(undefined, { dateStyle: "medium" });
}

export function StudentProfileForm({
  initial,
  facts,
}: {
  initial: StudentProfileValues;
  facts: StudentProfileFacts;
}) {
  const router = useRouter();
  const [values, setValues] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  function set<K extends keyof StudentProfileValues>(key: K, value: StudentProfileValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
    setMessage(null);
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    setMessage(null);
    const response = await fetch("/api/student/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...values,
        tradingLevel: values.tradingLevel || null,
        yearsTrading: values.yearsTrading || null,
      }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setSaving(false);
    if (!response?.ok) {
      setMessage({ ok: false, text: payload.error ?? "Your profile could not be saved." });
      return;
    }
    setMessage({ ok: true, text: "Your profile is saved." });
    router.refresh();
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card}>
        <h2>Your academy details</h2>
        <dl className={styles.facts}>
          <div>
            <dt>Academy</dt>
            <dd>{facts.academyName}</dd>
          </div>
          <div>
            <dt>Status</dt>
            <dd>{facts.statusLabel}</dd>
          </div>
          {facts.hideXmId ? null : (
            <div>
              <dt>{facts.accountLabel ?? "Trading account"}</dt>
              <dd>{facts.xmId ?? "Not added yet"}</dd>
            </div>
          )}
          <div>
            <dt>Email</dt>
            <dd>{facts.email}</dd>
          </div>
          <div>
            <dt>Joined</dt>
            <dd>{formatDate(facts.joinedAt)}</dd>
          </div>
          <div>
            <dt>Verified</dt>
            <dd>{formatDate(facts.verifiedAt)}</dd>
          </div>
        </dl>
        <p className={styles.hint}>
          {facts.hideXmId
            ? "Your status changes with your plan."
            : `Your ${facts.accountLabel === "XM ID" ? "XM ID" : "account number"} and status change only through verification on your dashboard.`} Change your email further down this page.
        </p>
      </section>

      <form className={styles.card} onSubmit={save}>
        <h2>Personal details</h2>
        <div className={styles.grid}>
          <label>
            Name and surname
            <input
              autoComplete="name"
              maxLength={120}
              minLength={2}
              onChange={(event) => set("fullName", event.target.value)}
              required
              value={values.fullName}
            />
          </label>
          <label>
            Phone number
            <input
              autoComplete="tel"
              inputMode="tel"
              maxLength={32}
              minLength={7}
              onChange={(event) => set("phoneNumber", event.target.value)}
              pattern="\+?[0-9 ()\-]+"
              required
              value={values.phoneNumber}
            />
          </label>
          <label>
            Country
            <input
              autoComplete="country-name"
              maxLength={80}
              onChange={(event) => set("country", event.target.value)}
              value={values.country}
            />
          </label>
          <label>
            Province / State
            <input
              maxLength={80}
              onChange={(event) => set("province", event.target.value)}
              value={values.province}
            />
          </label>
        </div>

        <h2>Trading</h2>
        <div className={styles.grid}>
          <label>
            Trading level
            <select
              onChange={(event) => set("tradingLevel", event.target.value)}
              value={values.tradingLevel}
            >
              <option value="">Select…</option>
              {PROFILE_TRADING_LEVELS.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Years trading
            <select
              onChange={(event) => set("yearsTrading", event.target.value)}
              value={values.yearsTrading}
            >
              <option value="">Select…</option>
              {PROFILE_YEARS_TRADING.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className={styles.full}>
          Your biggest trading challenge
          <textarea
            maxLength={500}
            onChange={(event) => set("tradingChallenge", event.target.value)}
            rows={3}
            value={values.tradingChallenge}
          />
        </label>
        <label className={styles.check}>
          <input
            checked={values.notificationsOptIn}
            onChange={(event) => set("notificationsOptIn", event.target.checked)}
            type="checkbox"
          />
          Send me academy updates and notifications
        </label>

        {message ? (
          <p className={message.ok ? styles.ok : styles.error}>{message.text}</p>
        ) : null}
        <button disabled={saving} type="submit">
          {saving ? <Loader2 className={styles.spin} size={16} /> : null}
          Save my details
        </button>
      </form>
    </div>
  );
}
