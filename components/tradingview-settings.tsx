"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { alertHeadline, alertTemplate, type TradingViewDirection } from "@/lib/tradingview-alert";

export type TradingViewAlertRow = {
  id: string;
  receivedAt: string;
  symbol: string;
  timeframe: string | null;
  direction: TradingViewDirection;
  price: number | null;
  isTest: boolean;
  status: string;
};

interface Props {
  webhookUrl: string;
  hasSecret: boolean;
  secretHint: string | null;
  postToStudents: boolean;
  lastAlertAt: string | null;
  canManage: boolean;
  alerts: TradingViewAlertRow[];
  timeZone: string;
}

const box: React.CSSProperties = {
  display: "grid",
  gap: "0.75rem",
  padding: "1rem",
  borderRadius: "0.85rem",
  border: "1px solid var(--border)",
  marginBottom: "1.25rem",
};

const button: React.CSSProperties = {
  padding: "0.6rem 1.1rem",
  borderRadius: "999px",
  border: "1px solid var(--border)",
  background: "var(--surface, #fff)",
  fontWeight: 700,
  cursor: "pointer",
  justifySelf: "start",
};

const code: React.CSSProperties = {
  margin: 0,
  padding: "0.75rem",
  borderRadius: "0.6rem",
  background: "var(--surface-muted, #f4f4f5)",
  fontSize: "0.82rem",
  overflowX: "auto",
  whiteSpace: "pre",
};

const STATUS_LABEL: Record<string, string> = {
  posted: "Sent to students",
  logged: "Received (not sent)",
  duplicate: "Repeat, skipped",
  rate_limited: "Too many this hour, not sent",
  failed: "Failed",
};

function CopyButton({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      style={button}
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value).catch(() => undefined);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {done ? "Copied" : label}
    </button>
  );
}

export function TradingViewSettings(props: Props) {
  const router = useRouter();
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(payload: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/academy/tradingview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await response.json().catch(() => ({}))) as { secret?: string; error?: string };
      if (!response.ok) {
        setError(data.error ?? "That didn't work. Please try again.");
        return null;
      }
      router.refresh();
      return data;
    } catch {
      setError("That didn't work. Please try again.");
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function makeSecret() {
    if (props.hasSecret && !window.confirm("Make a new secret? The old one stops working straight away, so the TradingView alerts must be updated.")) {
      return;
    }
    const data = await send({ action: "new_secret" });
    if (data?.secret) setSecret(data.secret);
  }

  const shownSecret = secret ?? "PASTE-YOUR-SECRET-HERE";
  const when = (iso: string) =>
    new Intl.DateTimeFormat("en-ZA", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: props.timeZone,
    }).format(new Date(iso));

  return (
    <section>
      <header style={{ marginBottom: "1.25rem" }}>
        <p className="eyebrow">TradingView</p>
        <h2 style={{ margin: 0, fontSize: "1.1rem", fontWeight: 800 }}>Automatic signals</h2>
        <p style={{ margin: "0.35rem 0 0", color: "var(--text-muted)", fontSize: "0.9rem" }}>
          TradingView alerts from your indicator are posted in the All Students chat, and students get a
          notification. TradingView needs a paid plan and two-factor sign-in to send webhooks.
        </p>
      </header>

      <div style={box}>
        <strong>1. Webhook URL</strong>
        <pre style={code}>{props.webhookUrl}</pre>
        <CopyButton value={props.webhookUrl} label="Copy URL" />
      </div>

      <div style={box}>
        <strong>2. Secret</strong>
        {secret ? (
          <>
            <p style={{ margin: 0, fontSize: "0.88rem", color: "#92400e" }}>
              Copy it now. It is shown only once. Share it privately, never in a public chat.
            </p>
            <pre style={code}>{secret}</pre>
            <CopyButton value={secret} label="Copy secret" />
          </>
        ) : (
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
            {props.hasSecret
              ? `A secret is set (ends in …${props.secretHint}). Make a new one if it was lost or shared by mistake.`
              : "No secret yet. Make one to start receiving alerts."}
          </p>
        )}
        {props.canManage ? (
          <button disabled={busy} onClick={makeSecret} style={button} type="button">
            {props.hasSecret ? "Make a new secret" : "Make secret"}
          </button>
        ) : (
          <p style={{ margin: 0, fontSize: "0.85rem", color: "var(--text-muted)" }}>Only the academy owner can make the secret.</p>
        )}
      </div>

      <div style={box}>
        <strong>3. Alert message</strong>
        <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
          In TradingView, make one alert for buy and one for sell. Tick Webhook URL, paste the URL above, and paste
          this as the message. Change &quot;buy&quot; to &quot;sell&quot; in the sell alert. You can add
          &quot;stop&quot;, &quot;target&quot; and &quot;note&quot;. Add &quot;test&quot;: true to try it without
          sending it to students.
        </p>
        <pre style={code}>{alertTemplate({ secret: shownSecret, direction: "buy", indicator: "True Reversal" })}</pre>
        <CopyButton value={alertTemplate({ secret: shownSecret, direction: "buy", indicator: "True Reversal" })} label="Copy message" />
        <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
          If the indicator builds its own message with alert() (&quot;Any alert() function call&quot;), keep the secret
          out of the indicator code: put it in the webhook URL like this, and leave &quot;secret&quot; out of the message.
          The message still needs to be JSON with &quot;symbol&quot; and &quot;direction&quot;.
        </p>
        <pre style={code}>{`${props.webhookUrl}?secret=${encodeURIComponent(shownSecret)}`}</pre>
        <CopyButton value={`${props.webhookUrl}?secret=${encodeURIComponent(shownSecret)}`} label="Copy URL with secret" />
      </div>

      <div style={box}>
        <strong>4. Send to students</strong>
        <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>
          {props.postToStudents
            ? "On. Each alert is posted in the All Students chat."
            : "Off. Alerts are received and listed below, but students don't see them yet. Turn this on after a test alert shows up below."}
        </p>
        {props.canManage && props.hasSecret ? (
          <button
            disabled={busy}
            onClick={() => send({ action: "posting", enabled: !props.postToStudents })}
            style={button}
            type="button"
          >
            {props.postToStudents ? "Turn off" : "Turn on"}
          </button>
        ) : null}
      </div>

      {error ? <p style={{ color: "#b91c1c", margin: "0 0 1rem" }}>{error}</p> : null}

      <div style={box}>
        <strong>Latest alerts</strong>
        {props.alerts.length === 0 ? (
          <p style={{ margin: 0, fontSize: "0.88rem", color: "var(--text-muted)" }}>No alerts received yet.</p>
        ) : (
          <div style={{ display: "grid", gap: "0.5rem" }}>
            {props.alerts.map((alert) => (
              <div
                key={alert.id}
                style={{ display: "flex", justifyContent: "space-between", gap: "1rem", fontSize: "0.88rem", flexWrap: "wrap" }}
              >
                <span>
                  <strong>{alertHeadline(alert)}</strong>
                  {alert.price !== null ? ` at ${alert.price}` : ""}
                  {alert.isTest ? " · test" : ""}
                </span>
                <span style={{ color: "var(--text-muted)" }}>
                  {STATUS_LABEL[alert.status] ?? alert.status} · {when(alert.receivedAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
