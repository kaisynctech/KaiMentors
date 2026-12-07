"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

type Result = { reportType: string; rows: number; skippedRows: number; matchedStudents: number };

const LABEL: Record<string, string> = {
  trader_list: "Trader list",
  lot_rebate: "Lot rebate report",
};

export function XmReportUpload() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body = new FormData();
      body.append("file", file);
      const response = await fetch("/api/mentor/xm-reports", { method: "POST", body });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(data.error ?? "The upload failed. Please try again.");
        return;
      }
      setResult(data as Result);
      router.refresh();
    } catch {
      setError("The upload failed. Check your connection and try again.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  return (
    <section className="card" style={{ padding: "20px 22px", marginBottom: 20 }}>
      <h2 style={{ margin: "0 0 6px", fontSize: "1.05rem" }}>Upload XM reports</h2>
      <p style={{ margin: "0 0 14px", color: "var(--muted)", lineHeight: 1.5, maxWidth: 720 }}>
        In the XM partner dashboard, export the <strong>Trader list</strong> with no date filter and
        the <strong>Lot rebate report</strong> for the last 30 days, both as CSV. Upload each file
        here. The portal recognises which report it is.
      </p>
      <label
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 16px",
          borderRadius: 10,
          border: "1px solid var(--border)",
          cursor: busy ? "wait" : "pointer",
          fontWeight: 600,
        }}
      >
        {busy ? "Uploading…" : "Choose a CSV file"}
        <input
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            if (file) void upload(file);
          }}
          ref={inputRef}
          style={{ display: "none" }}
          type="file"
        />
      </label>
      {error ? (
        <p role="alert" style={{ margin: "12px 0 0", color: "var(--danger, #b42318)" }}>
          {error}
        </p>
      ) : null}
      {result ? (
        <p role="status" style={{ margin: "12px 0 0" }}>
          {LABEL[result.reportType] ?? "Report"} uploaded: {result.rows.toLocaleString("en-ZA")} accounts,
          matching {result.matchedStudents} of your verified students.
        </p>
      ) : null}
    </section>
  );
}
