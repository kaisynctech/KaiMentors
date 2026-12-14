"use client";

import type { ProjectFile, ProjectMessage, ProjectReviewStatus } from "@/lib/project-submissions";
import { reviewStatusLabel } from "@/lib/project-submissions";
import styles from "./project-submissions.module.css";

export async function postProjectAction<T = { ok: true }>(
  payload: Record<string, unknown>,
): Promise<T & { error?: string }> {
  try {
    const response = await fetch("/api/project-submissions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) return { error: json.error ?? "Something went wrong. Please try again." } as T & { error?: string };
    return json;
  } catch {
    return { error: "No connection. Check your internet and try again." } as T & { error?: string };
  }
}

const BADGE_CLASS: Record<ProjectReviewStatus, string> = {
  submitted: styles.badgeWaiting,
  needs_help: styles.badgeHelp,
  needs_changes: styles.badgeChanges,
  approved: styles.badgeApproved,
};

export function StatusBadge({ status }: { status: ProjectReviewStatus }) {
  return <span className={`${styles.badge} ${BADGE_CLASS[status] ?? styles.badgeNeutral}`}>{reviewStatusLabel(status)}</span>;
}

export function FileGallery({ files }: { files: ProjectFile[] }) {
  if (files.length === 0) return null;
  return (
    <div className={styles.files}>
      {files.map((file) => {
        if (!file.url) {
          return (
            <span className={styles.fileChip} key={file.path}>
              📎 <span>{file.name}</span>
            </span>
          );
        }
        if (file.kind === "image") {
          return (
            <a className={styles.fileThumb} href={file.url} key={file.path} rel="noopener noreferrer" target="_blank" title={file.name}>
              {/* Signed storage links are not in the Next image allowlist. */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt={file.name} src={file.url} />
            </a>
          );
        }
        if (file.kind === "video") {
          return (
            <span className={styles.fileThumb} key={file.path} title={file.name}>
              <video controls preload="metadata" src={`${file.url}#t=1`} />
            </span>
          );
        }
        return (
          <a className={styles.fileChip} href={file.url} key={file.path} rel="noopener noreferrer" target="_blank">
            📄 <span>{file.name}</span>
          </a>
        );
      })}
    </div>
  );
}

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function FeedbackThread({ messages }: { messages: ProjectMessage[] }) {
  if (messages.length === 0) return null;
  return (
    <div className={styles.thread}>
      <p className={styles.threadTitle}>Feedback</p>
      {messages.map((message) => (
        <div className={`${styles.msg} ${message.author_role === "mentor" ? styles.msgMentor : ""}`} key={message.id}>
          <div className={styles.msgHead}>
            <strong>{message.author_name}</strong>
            <span>{when(message.created_at)}</span>
            {message.verdict ? <StatusBadge status={message.verdict} /> : null}
          </div>
          {message.body ? <p className={styles.msgBody}>{message.body}</p> : null}
        </div>
      ))}
    </div>
  );
}

export function submittedLabel(iso: string | null) {
  return iso ? `Submitted ${when(iso)}` : "";
}
