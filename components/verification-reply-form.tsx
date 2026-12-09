"use client";

import { Loader2, Send } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import styles from "./verification-reply-form.module.css";

/** Student answers their mentor's "more information" request in words. */
export function VerificationReplyForm({ applicationId }: { applicationId: string }) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  async function send(event: React.FormEvent) {
    event.preventDefault();
    setSending(true);
    setError("");
    const response = await fetch("/api/student/verification-reply", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ applicationId, message }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setSending(false);
    if (!response?.ok) {
      setError(payload.error ?? "Your reply could not be sent. Try again.");
      return;
    }
    setMessage("");
    router.refresh();
  }

  return (
    <form className={styles.card} onSubmit={send}>
      <label htmlFor="verification-reply">Reply to your mentor</label>
      <textarea
        id="verification-reply"
        maxLength={1000}
        minLength={2}
        onChange={(event) => setMessage(event.target.value)}
        placeholder="Type your answer here…"
        required
        rows={4}
        value={message}
      />
      <div className={styles.footer}>
        <small>
          {message.length}/1000 · You can also upload a picture further down.
        </small>
        <button disabled={sending || message.trim().length < 2} type="submit">
          {sending ? <Loader2 className={styles.spin} size={15} /> : <Send size={15} />}
          Send reply
        </button>
      </div>
      {error ? <p className={styles.error}>{error}</p> : null}
    </form>
  );
}
