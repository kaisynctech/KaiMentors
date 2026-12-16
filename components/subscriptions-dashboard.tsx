"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useMemo, useState } from "react";
import {
  findPlan,
  formatPlanAmount,
  MAX_PLAN_CENTS,
  MAX_TRIAL_DAYS,
  MIN_PLAN_CENTS,
  planPriceLabel,
  type AcademyPlan,
} from "@/lib/academy-plans";
import type { BillingInterval } from "@/lib/billing-period";
import type { SubscriberRow, SubscriberState } from "@/lib/subscription-report";
import styles from "./subscriptions-dashboard.module.css";

export interface SubscriberLine extends SubscriberRow {
  name: string;
  email: string | null;
  cardLabel: string | null;
}

export interface PaymentLine {
  at: string;
  studentName: string;
  planId: string;
  method: string;
  amountCents: number;
  receivedCents: number;
}

type ManagedPlan = AcademyPlan & { rowId: string };

interface SubscriptionsDashboardProps {
  plans: ManagedPlan[];
  subscribers: SubscriberLine[];
  payments: PaymentLine[];
  canEdit: boolean;
  cardPaymentsOn: boolean;
  /** KSI-style academies: every student pays for a plan. */
  subscriptionAcademy: boolean;
  /** Verification academies: students who aren't verified may subscribe instead. */
  offerSubscriptions: boolean;
  /** The academy's broker ("XM Global", "Apex Markets", "your broker"), or null when there is none. */
  verifiedWith: string | null;
  /** The payout bank account section. */
  payouts: ReactNode;
  initialView?: View;
}

type View = "subscribers" | "plans" | "payments" | "payouts";

const STATE_LABEL: Record<SubscriberState, string> = {
  trial: "Free trial",
  renews: "Active",
  active: "Active",
  cancelled: "Cancelled",
  payment_failed: "Payment failed",
  ended: "Ended",
};

function date(value: string | null) {
  return value ? new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium" }).format(new Date(value)) : "–";
}

function monthsSince(value: string) {
  const start = new Date(value);
  const now = new Date();
  const months = (now.getFullYear() - start.getFullYear()) * 12 + now.getMonth() - start.getMonth();
  if (months <= 0) {
    const days = Math.max(1, Math.round((now.getTime() - start.getTime()) / 86400000));
    return `${days} day${days === 1 ? "" : "s"}`;
  }
  return months >= 12
    ? `${Math.floor(months / 12)} yr${months >= 24 ? "s" : ""}${months % 12 ? ` ${months % 12} mo` : ""}`
    : `${months} month${months === 1 ? "" : "s"}`;
}

function nextStep(row: SubscriberLine) {
  const amount = planPriceLabel({ amountCents: row.amountCents, interval: row.interval });
  switch (row.state) {
    case "trial":
      return { title: `Trial ends ${date(row.periodEnd)}`, note: `Then ${amount} if they subscribe` };
    case "renews":
      return { title: date(row.periodEnd), note: `${amount}, charged to their card` };
    case "active":
      return { title: date(row.periodEnd), note: `${amount} by EFT, you switch it on` };
    case "payment_failed":
      return { title: "Retrying daily", note: `Access until ${date(row.periodEnd)}` };
    case "cancelled":
      return { title: "No more payments", note: `Access until ${date(row.periodEnd)}` };
    default:
      return { title: "–", note: `Ended ${date(row.periodEnd)}` };
  }
}

const EMPTY_FORM = { name: "", price: "", interval: "month" as BillingInterval, description: "", highlights: "", popular: false, trialDays: "0" };

export function SubscriptionsDashboard({
  plans,
  subscribers,
  payments,
  canEdit,
  cardPaymentsOn,
  subscriptionAcademy,
  offerSubscriptions,
  verifiedWith,
  payouts,
  initialView,
}: SubscriptionsDashboardProps) {
  const router = useRouter();
  const [view, setView] = useState<View>(initialView ?? (subscribers.length > 0 ? "subscribers" : "plans"));
  const [search, setSearch] = useState("");
  const [planFilter, setPlanFilter] = useState("");
  const [stateFilter, setStateFilter] = useState<"" | "current" | SubscriberState>("current");
  const [editing, setEditing] = useState<string | "new" | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [offering, setOffering] = useState(offerSubscriptions);
  const notVerified = verifiedWith ? `aren't verified with ${verifiedWith}` : "aren't approved yet";
  const [savingOffer, setSavingOffer] = useState(false);

  async function toggleOffer(next: boolean) {
    setSavingOffer(true);
    setError("");
    try {
      const response = await fetch("/api/subscriptions/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ offerSubscriptions: next }),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error ?? "Could not save.");
      setOffering(next);
      setNotice(
        next
          ? `Students who ${notVerified} now see your plans on their dashboard.`
          : `Your plans are hidden from students who ${notVerified}.`,
      );
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    } finally {
      setSavingOffer(false);
    }
  }

  const countByPlan = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of subscribers) {
      if (row.state === "ended") continue;
      counts.set(row.planId, (counts.get(row.planId) ?? 0) + 1);
    }
    return counts;
  }, [subscribers]);

  const visible = subscribers.filter((row) => {
    if (planFilter && row.planId !== planFilter) return false;
    if (stateFilter === "current" && row.state === "ended") return false;
    if (stateFilter && stateFilter !== "current") {
      const same = stateFilter === "active" ? row.state === "active" || row.state === "renews" : row.state === stateFilter;
      if (!same) return false;
    }
    const term = search.trim().toLowerCase();
    return !term || row.name.toLowerCase().includes(term) || (row.email ?? "").toLowerCase().includes(term);
  });

  function startEdit(plan: ManagedPlan | null) {
    setError("");
    setNotice("");
    if (!plan) {
      setForm(EMPTY_FORM);
      setEditing("new");
      return;
    }
    setForm({
      name: plan.label,
      price: String(plan.amountCents / 100),
      interval: plan.interval,
      description: plan.description,
      highlights: plan.features.join("\n"),
      popular: plan.popular,
      trialDays: String(plan.trialDays),
    });
    setEditing(plan.rowId);
  }

  async function send(method: "POST" | "PATCH", body: Record<string, unknown>) {
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/subscriptions/plans", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(20000),
      });
      const data = (await response.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!response.ok || !data.ok) throw new Error(data.error ?? "The plan could not be saved.");
      router.refresh();
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "The plan could not be saved.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function savePlan(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const rand = Number(form.price.replace(",", ".").replace(/[^\d.]/g, ""));
    const amountCents = Math.round(rand * 100);
    if (!form.name.trim()) return setError("Give the plan a name.");
    if (!Number.isFinite(rand) || amountCents < MIN_PLAN_CENTS || amountCents > MAX_PLAN_CENTS) {
      return setError(`Enter a price between ${formatPlanAmount(MIN_PLAN_CENTS)} and ${formatPlanAmount(MAX_PLAN_CENTS)}.`);
    }
    const trialDays = Number(form.trialDays || 0);
    if (!Number.isInteger(trialDays) || trialDays < 0 || trialDays > MAX_TRIAL_DAYS) {
      return setError(`A free trial can be 0 to ${MAX_TRIAL_DAYS} days.`);
    }
    const payload = {
      trialDays,
      name: form.name.trim(),
      description: form.description.trim(),
      highlights: form.highlights
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean),
      amountCents,
      interval: form.interval,
      popular: form.popular,
    };
    const ok = editing === "new" ? await send("POST", payload) : await send("PATCH", { id: editing, ...payload });
    if (ok) {
      setNotice(editing === "new" ? `${payload.name} is live.` : `${payload.name} is saved.`);
      setEditing(null);
    }
  }

  async function setActive(plan: ManagedPlan, active: boolean) {
    const ok = await send("PATCH", { id: plan.rowId, active });
    if (ok) setNotice(active ? `${plan.label} is back on sale.` : `${plan.label} is archived. Current subscribers keep it.`);
  }

  const editingPlan = editing && editing !== "new" ? plans.find((plan) => plan.rowId === editing) ?? null : null;
  const editingHasSubscribers = editingPlan ? (countByPlan.get(editingPlan.id) ?? 0) > 0 : false;

  return (
    <div className={styles.wrap}>
      {!subscriptionAcademy ? (
        <section className={styles.card}>
          <label className={styles.check}>
            <input
              checked={offering}
              disabled={!canEdit || savingOffer}
              onChange={(event) => toggleOffer(event.target.checked)}
              type="checkbox"
            />
            <strong>Let students who {notVerified} subscribe to a plan instead</strong>
          </label>
          <p className={styles.muted}>
            {offering
              ? `Students who ${notVerified} see your plans on their dashboard. Paying (or a free trial) gives them full access until their plan ends.${verifiedWith ? ` Students verified with ${verifiedWith} keep free access.` : " Students you approve keep free access."}`
              : `Off: students need ${verifiedWith ? `to verify with ${verifiedWith}` : "your approval"} to get access, as before.`}
          </p>
          {offering && plans.every((plan) => !plan.active) ? (
            <p className={styles.error}>Add a plan under Plans so students have something to subscribe to.</p>
          ) : null}
          {error && !editing ? <p className={styles.error}>{error}</p> : null}
        </section>
      ) : null}
      {!cardPaymentsOn && view !== "payouts" ? (
        <p className={styles.banner}>
          Card payments are off until your bank account is verified.{" "}
          <button className={styles.linkButton} onClick={() => setView("payouts")} type="button">
            Add it under Payouts
          </button>
          .
        </p>
      ) : null}

      <div className={styles.tabs} role="tablist">
        {(
          [
            ["subscribers", `Subscribers (${subscribers.filter((row) => row.state !== "ended").length})`],
            ["plans", `Plans (${plans.filter((plan) => plan.active).length})`],
            ["payments", `Payments this month (${payments.length})`],
            ["payouts", cardPaymentsOn ? "Payouts" : "Payouts · set up"],
          ] as Array<[View, string]>
        ).map(([key, label]) => (
          <button
            aria-selected={view === key}
            className={view === key ? styles.tabOn : styles.tab}
            key={key}
            onClick={() => setView(key)}
            role="tab"
            type="button"
          >
            {label}
          </button>
        ))}
      </div>

      {notice ? <p className={styles.ok}>{notice}</p> : null}

      {view === "subscribers" ? (
        <section className={styles.card}>
          <div className={styles.filters}>
            <input
              aria-label="Search subscribers"
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search name or email"
              value={search}
            />
            <select aria-label="Plan" onChange={(event) => setPlanFilter(event.target.value)} value={planFilter}>
              <option value="">All plans</option>
              {plans.map((plan) => (
                <option key={plan.rowId} value={plan.id}>
                  {plan.label}
                  {plan.active ? "" : " (archived)"}
                </option>
              ))}
            </select>
            <select
              aria-label="Status"
              onChange={(event) => setStateFilter(event.target.value as typeof stateFilter)}
              value={stateFilter}
            >
              <option value="current">Current subscribers</option>
              <option value="active">Active</option>
              <option value="trial">Free trial</option>
              <option value="payment_failed">Payment failed</option>
              <option value="cancelled">Cancelled</option>
              <option value="ended">Ended</option>
              <option value="">Everyone</option>
            </select>
          </div>
          {visible.length === 0 ? (
            <p className={styles.muted}>
              {subscribers.length === 0 ? "No one has subscribed yet." : "No subscribers match these filters."}
            </p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Plan</th>
                    <th>Status</th>
                    <th>Subscribed</th>
                    <th>Next payment</th>
                    <th>Pays by</th>
                    <th>Total paid</th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((row) => {
                    const plan = findPlan(plans, row.planId);
                    const next = nextStep(row);
                    return (
                      <tr key={row.studentUserId}>
                        <td>
                          <strong>{row.name}</strong>
                          {row.email && row.email !== row.name ? <small>{row.email}</small> : null}
                        </td>
                        <td>
                          <strong>{plan?.label ?? row.planId}</strong>
                          <small>{planPriceLabel({ amountCents: row.amountCents, interval: row.interval })}</small>
                        </td>
                        <td>
                          <span className={`${styles.badge} ${styles[`state_${row.state}`] ?? ""}`}>{STATE_LABEL[row.state]}</span>
                        </td>
                        <td>
                          <strong>{date(row.since)}</strong>
                          <small>for {monthsSince(row.since)}</small>
                        </td>
                        <td>
                          <strong>{next.title}</strong>
                          <small>{next.note}</small>
                        </td>
                        <td>{row.provider === "paystack" ? row.cardLabel ?? "Card" : row.provider === "trial" ? "–" : "EFT"}</td>
                        <td>
                          <strong>{formatPlanAmount(row.totalPaidCents)}</strong>
                          <small>
                            {row.paymentsCount} payment{row.paymentsCount === 1 ? "" : "s"}, you got{" "}
                            {formatPlanAmount(row.totalReceivedCents)}
                          </small>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      {view === "plans" ? (
        <section className={styles.planList}>
          {plans.length === 0 ? <p className={styles.muted}>You have no plans yet. Add your first one below.</p> : null}
          {plans.map((plan) =>
            editing === plan.rowId ? null : (
              <article className={`${styles.card} ${plan.active ? "" : styles.archived}`} key={plan.rowId}>
                <div className={styles.planHead}>
                  <div>
                    <p className={styles.planName}>
                      {plan.label}
                      {plan.popular ? <span className={styles.badge}>Most popular</span> : null}
                      {plan.active ? null : <span className={`${styles.badge} ${styles.state_ended}`}>Archived</span>}
                    </p>
                    <p className={styles.price}>
                      {planPriceLabel(plan)}
                      {plan.trialDays > 0 ? ` · ${plan.trialDays}-day free trial` : ""}
                    </p>
                  </div>
                  <p className={styles.count}>
                    {countByPlan.get(plan.id) ?? 0} subscriber{(countByPlan.get(plan.id) ?? 0) === 1 ? "" : "s"}
                  </p>
                </div>
                {plan.description ? <p className={styles.muted}>{plan.description}</p> : null}
                {plan.features.length ? (
                  <ul className={styles.highlights}>
                    {plan.features.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                ) : null}
                {canEdit ? (
                  <div className={styles.actions}>
                    <button className={styles.ghost} disabled={saving} onClick={() => startEdit(plan)} type="button">
                      Edit
                    </button>
                    {plan.active ? (
                      <button className={styles.ghost} disabled={saving} onClick={() => setActive(plan, false)} type="button">
                        Archive
                      </button>
                    ) : (
                      <button className={styles.ghost} disabled={saving} onClick={() => setActive(plan, true)} type="button">
                        Put back on sale
                      </button>
                    )}
                  </div>
                ) : null}
              </article>
            ),
          )}

          {canEdit && editing ? (
            <form className={styles.card} onSubmit={savePlan}>
              <p className={styles.planName}>{editing === "new" ? "New plan" : `Edit ${editingPlan?.label ?? "plan"}`}</p>
              <label className={styles.field}>
                Plan name
                <input maxLength={60} onChange={(event) => setForm({ ...form, name: event.target.value })} value={form.name} />
              </label>
              <div className={styles.twoCols}>
                <label className={styles.field}>
                  Price (R)
                  <input
                    inputMode="decimal"
                    onChange={(event) => setForm({ ...form, price: event.target.value })}
                    placeholder="e.g. 299"
                    value={form.price}
                  />
                </label>
                <fieldset className={styles.choice}>
                  <legend>Billed</legend>
                  <label>
                    <input
                      checked={form.interval === "month"}
                      name="interval"
                      onChange={() => setForm({ ...form, interval: "month" })}
                      type="radio"
                    />
                    Monthly
                  </label>
                  <label>
                    <input
                      checked={form.interval === "year"}
                      name="interval"
                      onChange={() => setForm({ ...form, interval: "year" })}
                      type="radio"
                    />
                    Yearly
                  </label>
                </fieldset>
              </div>
              <label className={styles.field}>
                Free trial (days)
                <input
                  inputMode="numeric"
                  max={MAX_TRIAL_DAYS}
                  min={0}
                  onChange={(event) => setForm({ ...form, trialDays: event.target.value })}
                  type="number"
                  value={form.trialDays}
                />
                <small>0 for no trial. A student can have one free trial per academy, then pays by card to keep access.</small>
              </label>
              <label className={styles.field}>
                Short description
                <textarea
                  maxLength={500}
                  onChange={(event) => setForm({ ...form, description: event.target.value })}
                  rows={2}
                  value={form.description}
                />
              </label>
              <label className={styles.field}>
                What&apos;s included
                <textarea
                  onChange={(event) => setForm({ ...form, highlights: event.target.value })}
                  placeholder={"One per line, e.g.\nAll recorded courses\nWeekly live class"}
                  rows={5}
                  value={form.highlights}
                />
                <small>One per line, up to 10. Students see these as a checklist.</small>
              </label>
              <label className={styles.check}>
                <input
                  checked={form.popular}
                  onChange={(event) => setForm({ ...form, popular: event.target.checked })}
                  type="checkbox"
                />
                Mark as &quot;Most popular&quot;
              </label>
              {editingHasSubscribers ? (
                <p className={styles.muted}>
                  A new price or billing period only applies to new subscribers. Students already on this plan keep
                  paying what they signed up for.
                </p>
              ) : null}
              {error ? <p className={styles.error}>{error}</p> : null}
              <div className={styles.actions}>
                <button className={styles.primary} disabled={saving} type="submit">
                  {saving ? "Saving…" : editing === "new" ? "Add plan" : "Save plan"}
                </button>
                <button className={styles.ghost} disabled={saving} onClick={() => setEditing(null)} type="button">
                  Cancel
                </button>
              </div>
            </form>
          ) : null}

          {canEdit && !editing ? (
            <div className={styles.actions}>
              <button className={styles.primary} onClick={() => startEdit(null)} type="button">
                Add a plan
              </button>
              {error ? <p className={styles.error}>{error}</p> : null}
            </div>
          ) : null}
          {!canEdit ? <p className={styles.muted}>Only the academy owner can change plans.</p> : null}
        </section>
      ) : null}

      {view === "payouts" ? payouts : null}

      {view === "payments" ? (
        <section className={styles.card}>
          {payments.length === 0 ? (
            <p className={styles.muted}>No payments yet this month.</p>
          ) : (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Student</th>
                    <th>Plan</th>
                    <th>How</th>
                    <th>Student paid</th>
                    <th>You received</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment, index) => (
                    <tr key={`${payment.at}-${index}`}>
                      <td>{date(payment.at)}</td>
                      <td>{payment.studentName}</td>
                      <td>{findPlan(plans, payment.planId)?.label ?? payment.planId}</td>
                      <td>{payment.method}</td>
                      <td>{formatPlanAmount(payment.amountCents)}</td>
                      <td>
                        <strong>{formatPlanAmount(payment.receivedCents)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className={styles.muted}>
            &quot;You received&quot; is what reached your bank account after all service and card fees.
          </p>
        </section>
      ) : null}
    </div>
  );
}
