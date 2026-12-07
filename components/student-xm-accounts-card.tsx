"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function StudentXmAccountsCard({
  traderId,
  primaryAccountId,
  extraAccountIds,
}: {
  traderId: string;
  primaryAccountId: string | null;
  extraAccountIds: string[];
}) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(method: "POST" | "DELETE", accountId: string) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/student/xm-accounts", {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ traderId, accountId }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? "That didn't work. Please try again.");
        return;
      }
      if (method === "POST") setValue("");
      router.refresh();
    } catch {
      setError("That didn't work. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      style={{
        border: "1px solid var(--border)",
        borderRadius: 16,
        background: "white",
        padding: "22px 24px",
        marginTop: 20,
        maxWidth: 680,
      }}
    >
      <h2 style={{ margin: "0 0 8px", fontSize: "1.15rem" }}>Your XM accounts</h2>
      <p style={{ margin: "0 0 14px", color: "var(--muted)", lineHeight: 1.5 }}>
        If you have more than one XM trading account under this academy&apos;s code, add them all here
        so your balance and trading are counted together.
      </p>
      <ul style={{ margin: "0 0 14px", paddingLeft: 18, lineHeight: 1.7 }}>
        {primaryAccountId ? <li>{primaryAccountId} (verified)</li> : null}
        {extraAccountIds.map((id) => (
          <li key={id}>
            {id}{" "}
            <button
              disabled={busy}
              onClick={() => void send("DELETE", id)}
              style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", textDecoration: "underline", padding: 0 }}
              type="button"
            >
              remove
            </button>
          </li>
        ))}
      </ul>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (value.trim()) void send("POST", value.trim());
        }}
        style={{ display: "flex", gap: 8, flexWrap: "wrap" }}
      >
        <input
          aria-label="XM trading account number"
          disabled={busy}
          inputMode="numeric"
          onChange={(event) => setValue(event.target.value)}
          placeholder="XM trading account number"
          style={{ flex: "1 1 220px", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)" }}
          value={value}
        />
        <button className="button button-primary" disabled={busy || !value.trim()} type="submit">
          {busy ? "Saving…" : "Add account"}
        </button>
      </form>
      {error ? (
        <p role="alert" style={{ margin: "10px 0 0", color: "var(--danger, #b42318)" }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}
