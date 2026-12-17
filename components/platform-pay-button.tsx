"use client";

import { useState } from "react";

/** Starts the Paystack card checkout for the academy's KaiMentors fee. */
export function PlatformPayButton({ label }: { label: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pay() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/billing/checkout", { method: "POST" });
      const payload = (await response.json().catch(() => ({}))) as { authorizationUrl?: string; error?: string };
      if (!response.ok || !payload.authorizationUrl) {
        setError(payload.error ?? "The payment could not start. Please try again.");
        setBusy(false);
        return;
      }
      window.location.assign(payload.authorizationUrl);
    } catch {
      setError("The payment could not start. Please try again.");
      setBusy(false);
    }
  }

  return (
    <div>
      <button
        disabled={busy}
        onClick={pay}
        style={{
          padding: "0.75rem 1.25rem",
          borderRadius: "999px",
          border: 0,
          background: "var(--accent, #111)",
          color: "#fff",
          fontWeight: 700,
          cursor: busy ? "wait" : "pointer",
        }}
        type="button"
      >
        {busy ? "Opening Paystack…" : label}
      </button>
      {error ? <p style={{ color: "#b91c1c", fontSize: "0.85rem", margin: "0.5rem 0 0" }}>{error}</p> : null}
    </div>
  );
}
