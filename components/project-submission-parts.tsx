"use client";

import { useState } from "react";
import type { ProjectFile, ProjectMessage, ProjectReviewStatus, ProjectVersion } from "@/lib/project-submissions";
import { reviewStatusLabel, resolveProjectFileType } from "@/lib/project-submissions";
import { safeExternalUrl } from "@/lib/safe-html";
import { storageUploadErrorMessage, uploadDirectToStorage } from "@/lib/tus-direct-upload";
import { formatBytes, listZipEntries, type ZipEntry } from "@/lib/zip-listing";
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

function DocumentFile({ file }: { file: ProjectFile & { url: string } }) {
  const [open, setOpen] = useState(false);
  const [zip, setZip] = useState<{ entries: ZipEntry[]; truncated: boolean } | null>(null);
  const [error, setError] = useState("");
  const isPdf = /\.pdf$/i.test(file.path);
  const isZip = /\.zip$/i.test(file.path);

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && isZip && !zip) {
      try {
        setZip(await listZipEntries(file.url));
      } catch {
        setError("Couldn't read what's inside. Download it to open it.");
      }
    }
  }

  return (
    <div className={open ? styles.fileWrap : undefined}>
      <span className={styles.actions}>
        <a className={styles.fileChip} href={file.url} rel="noopener noreferrer" target="_blank">
          📄 <span>{file.name}</span>
        </a>
        {isPdf || isZip ? (
          <button className={styles.linkButton} onClick={() => void toggle()} type="button">
            {open ? "Hide" : isPdf ? "Preview" : "See files inside"}
          </button>
        ) : null}
      </span>
      {open && isPdf ? <iframe className={styles.preview} src={file.url} title={file.name} /> : null}
      {open && isZip ? (
        error ? (
          <p className={styles.status}>{error}</p>
        ) : !zip ? (
          <p className={styles.status}>Reading the zip…</p>
        ) : (
          <ul className={styles.zipList}>
            {zip.entries.map((entry) => (
              <li key={entry.name}>
                {entry.isFolder ? "📁" : "📄"} {entry.name}
                {entry.isFolder ? "" : ` (${formatBytes(entry.size)})`}
              </li>
            ))}
            {zip.truncated ? <li>…and more. Download it to see everything.</li> : null}
            {zip.entries.length === 0 ? <li>This zip is empty.</li> : null}
          </ul>
        )
      ) : null}
    </div>
  );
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
        return <DocumentFile file={{ ...file, url: file.url }} key={file.path} />;
      })}
    </div>
  );
}

function when(iso: string) {
  return new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

/**
 * Upload one file for a project in resumable chunks. Students upload into
 * their own folder; mentors pass feedbackProjectId to attach it to feedback.
 */
export async function uploadProjectFile(
  traderId: string,
  file: File,
  options: { feedbackProjectId?: string; onProgress?: (percent: number) => void } = {},
): Promise<string> {
  const contentType = resolveProjectFileType(file);
  const start = await postProjectAction<{ bucket: string; path: string; uploadUrl: string }>({
    action: "upload",
    traderId,
    fileName: file.name,
    contentType,
    sizeBytes: file.size,
    feedbackProjectId: options.feedbackProjectId,
  });
  if (start.error || !start.path) throw new Error(start.error ?? "Upload failed.");
  try {
    await uploadDirectToStorage({
      file,
      uploadUrl: start.uploadUrl,
      bucketName: start.bucket,
      objectName: start.path,
      contentType,
      onProgress: options.onProgress,
    });
  } catch (err) {
    const message = storageUploadErrorMessage(err);
    throw new Error(/video/i.test(message) ? `“${file.name}” didn't upload. Please try again.` : message);
  }
  return start.path;
}

export function ChecklistView({ items }: { items: { item: string; passed: boolean }[] }) {
  if (items.length === 0) return null;
  return (
    <ul className={styles.checklist}>
      {items.map((row) => (
        <li className={row.passed ? styles.checkPass : styles.checkFail} key={row.item}>
          <span aria-hidden="true">{row.passed ? "✓" : "✗"}</span> {row.item}
        </li>
      ))}
    </ul>
  );
}

export function VersionHistory({ versions }: { versions: ProjectVersion[] }) {
  const [open, setOpen] = useState(false);
  if (versions.length === 0) return null;
  return (
    <div className={styles.versions}>
      <button className={styles.linkButton} onClick={() => setOpen((value) => !value)} type="button">
        {open ? "Hide earlier versions" : `Earlier versions (${versions.length})`}
      </button>
      {open
        ? versions.map((version) => {
            const live = safeExternalUrl(version.live_url);
            const extra = safeExternalUrl(version.github_url);
            return (
              <div className={styles.version} key={version.version}>
                <div className={styles.msgHead}>
                  <strong>Version {version.version}</strong>
                  {version.submitted_at ? <span>{submittedLabel(version.submitted_at)}</span> : null}
                  {version.review_status && version.review_status in BADGE_CLASS ? (
                    <StatusBadge status={version.review_status as ProjectReviewStatus} />
                  ) : null}
                </div>
                {version.title ? <p className={styles.msgBody}><strong>{version.title}</strong></p> : null}
                {version.description ? <p className={styles.msgBody}>{version.description}</p> : null}
                {live || extra ? (
                  <div className={styles.links}>
                    {live ? <a href={live} rel="noopener noreferrer" target="_blank">Main link ↗</a> : null}
                    {extra ? <a href={extra} rel="noopener noreferrer" target="_blank">Extra link ↗</a> : null}
                  </div>
                ) : null}
                <FileGallery files={version.files} />
              </div>
            );
          })
        : null}
    </div>
  );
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
          {message.checklist?.length ? <ChecklistView items={message.checklist} /> : null}
          {message.body ? <p className={styles.msgBody}>{message.body}</p> : null}
          <FileGallery files={message.files} />
        </div>
      ))}
    </div>
  );
}

export function submittedLabel(iso: string | null) {
  return iso ? `Submitted ${when(iso)}` : "";
}
