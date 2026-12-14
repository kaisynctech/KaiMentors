"use client";

import Image from "next/image";
import { type FormEvent, useRef, useState, KeyboardEvent } from "react";
import { ExternalLink, FileText, Film, Loader2, Plus, Trash2, UploadCloud, X } from "lucide-react";
import {
  ACADEMY_MEDIA_RULES,
  academyUploadMismatch,
  fileTooLargeMessage,
  formatEta,
  maxBytesForAcademyFile,
  resolveUploadContentType,
} from "@/lib/media-limits";
import { storageUploadErrorMessage, uploadDirectToStorage } from "@/lib/tus-direct-upload";
import { VideoFramePreview } from "@/components/video-frame-preview";
import { captureVideoFrame } from "@/lib/video-thumbnail";
import styles from "./mentor-resources.module.css";

/* ── Types ──────────────────────────────────────────────────────────────── */

interface ResourceItem {
  id:           string;
  title:        string;
  description:  string | null;
  type:         "video" | "pdf" | "link";
  storagePath:  string | null;
  externalUrl:  string | null;
  thumbnailUrl: string | null;
  mediaUrl:     string | null;
  labels:       string[];
  accessScope:  "all_students" | "all_verified";
  status:       "draft" | "published";
  createdAt:    string;
}

interface Props {
  traderId:  string;
  resources: ResourceItem[];
}

type ResourceType = "video" | "pdf" | "link";

/* ── Upload helper ──────────────────────────────────────────────────────── */

async function uploadFile(
  file: File,
  subPath: "resources" | "resources/thumbnails",
  kind: "video" | "pdf",
  onProgress?: (percent: number, eta: string | null) => void,
): Promise<string> {
  const mismatch = academyUploadMismatch(file, kind);
  if (mismatch) throw new Error(mismatch);
  const max = maxBytesForAcademyFile(file);
  if (file.size > max) throw new Error(fileTooLargeMessage(file, max));
  const startedAt = Date.now();
  const res = await fetch("/api/resources/upload", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fileName: file.name,
      contentType: resolveUploadContentType(file),
      sizeBytes: file.size,
      subPath,
    }),
  });
  if (!res.ok) {
    const json = await res.json().catch(() => ({})) as { error?: string };
    throw new Error(json.error ?? "Upload URL failed");
  }
  const { uploadUrl, bucketName, storagePath } = (await res.json()) as {
    uploadUrl: string;
    bucketName: string;
    storagePath: string;
  };
  await uploadDirectToStorage({
    file,
    uploadUrl,
    bucketName,
    objectName: storagePath,
    onProgress: (percent, sent, total) => {
      onProgress?.(percent, formatEta(sent, total, startedAt));
    },
  });
  return storagePath;
}

/** Upload a captured video frame as the resource thumbnail. Never throws. */
async function uploadThumbnail(video: File): Promise<string | undefined> {
  try {
    const frame = await captureVideoFrame(video);
    if (!frame) return undefined;
    const file = new File([frame], "thumbnail.jpg", { type: "image/jpeg" });
    const res = await fetch("/api/resources/upload", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        contentType: "image/jpeg",
        sizeBytes: file.size,
        subPath: "resources/thumbnails",
      }),
    });
    if (!res.ok) return undefined;
    const { uploadUrl, bucketName, storagePath } = (await res.json()) as {
      uploadUrl: string;
      bucketName: string;
      storagePath: string;
    };
    await uploadDirectToStorage({ file, uploadUrl, bucketName, objectName: storagePath });
    return storagePath;
  } catch {
    return undefined;
  }
}

/* ── Component ──────────────────────────────────────────────────────────── */

export function MentorResources({ resources: initial, traderId: _traderId }: Props) {
  const [resources, setResources] = useState(initial);
  const [showForm, setShowForm]   = useState(false);
  const [itemType, setItemType]   = useState<ResourceType>("video");
  const [labels, setLabels]       = useState<string[]>([]);
  const [labelInput, setLabelInput] = useState("");
  const [playing, setPlaying] = useState<ResourceItem | null>(null);
  const [busy, setBusy]   = useState(false);
  const [uploadProgress, setUploadProgress] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /* Label chip helpers */
  function commitLabel() {
    const raw = labelInput.trim().replace(/,+$/, "");
    if (!raw || labels.includes(raw) || labels.length >= 10) return;
    setLabels((prev) => [...prev, raw]);
    setLabelInput("");
  }
  function onLabelKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); commitLabel(); }
    if (e.key === "Backspace" && !labelInput) setLabels((prev) => prev.slice(0, -1));
  }

  /* Create resource */
  async function createResource(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true); setError(""); setUploadProgress(null);
    const fd = new FormData(e.currentTarget);

    let storagePath: string | undefined;
    let thumbnailPath: string | undefined;
    if (itemType !== "link") {
      const file = fileRef.current?.files?.[0];
      if (!file) { setError("Please select a file."); setBusy(false); return; }
      try {
        storagePath = await uploadFile(file, "resources", itemType, (percent, eta) => {
          setUploadProgress(`${percent}%${eta ? ` · ${eta}` : ""}`);
        });
        if (itemType === "video") {
          setUploadProgress("100% · adding thumbnail");
          thumbnailPath = await uploadThumbnail(file);
        }
      }
      catch (err) {
        setError(storageUploadErrorMessage(err));
        setBusy(false);
        setUploadProgress(null);
        return;
      }
    }

    const payload = {
      title:       String(fd.get("title")),
      description: String(fd.get("description") || "") || undefined,
      type:        itemType,
      storagePath,
      thumbnailPath,
      externalUrl: itemType === "link" ? String(fd.get("externalUrl")) : undefined,
      labels,
      accessScope: String(fd.get("accessScope")) as "all_students" | "all_verified",
      status:      String(fd.get("status")) as "draft" | "published",
    };

    const res = await fetch("/api/resources", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });
    const json = (await res.json()) as { resourceId?: string; error?: string };
    setBusy(false);
    setUploadProgress(null);
    if (!res.ok) { setError(json.error ?? "Failed to save."); return; }

    const newItem: ResourceItem = {
      id:           json.resourceId!,
      title:        payload.title,
      description:  payload.description ?? null,
      type:         itemType,
      storagePath:  storagePath ?? null,
      externalUrl:  payload.externalUrl ?? null,
      thumbnailUrl: null,
      mediaUrl:     null,
      labels,
      accessScope:  payload.accessScope,
      status:       payload.status,
      createdAt:    new Date().toISOString(),
    };
    setResources((prev) => [newItem, ...prev]);
    setShowForm(false);
    window.location.reload();
    setLabels([]);
    setLabelInput("");
    (e.target as HTMLFormElement).reset();
  }

  /* Delete resource */
  async function deleteResource(id: string) {
    setConfirmingId(null);
    setError("");
    const removed = resources.find((r) => r.id === id);
    setResources((prev) => prev.filter((r) => r.id !== id));
    const res = await fetch(`/api/resources/${id}`, { method: "DELETE" });
    if (!res.ok) {
      // Put it back and say why.
      if (removed) setResources((prev) => [removed, ...prev]);
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setError(json.error ?? "Could not delete the resource.");
    }
  }

  /* Publish / unpublish */
  async function setStatus(id: string, status: "draft" | "published") {
    setUpdatingId(id);
    setError("");
    const res = await fetch(`/api/resources/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    setUpdatingId(null);
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      setError(json.error ?? "Could not update the resource.");
      return;
    }
    setResources((prev) => prev.map((r) => (r.id === id ? { ...r, status } : r)));
  }

  const accept =
    itemType === "video"
      ? ACADEMY_MEDIA_RULES.video.types.join(",")
      : ACADEMY_MEDIA_RULES.pdf.types.join(",");
  const fileHint =
    itemType === "video" ? ACADEMY_MEDIA_RULES.video.hint : ACADEMY_MEDIA_RULES.pdf.hint;

  function TypeIcon({ type }: { type: ResourceType }) {
    if (type === "video") return <Film size={28} />;
    if (type === "pdf")   return <FileText size={28} />;
    return <ExternalLink size={28} />;
  }

  return (
    <div className={styles.wrapper}>
      <div className={styles.actionRow}>
        <h2 className={styles.pageTitle}>All resources</h2>
        <button
          className={styles.primaryBtn}
          onClick={() => setShowForm(true)}
          type="button"
        >
          <Plus size={15} /> Add resource
        </button>
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}

      {/* Create form */}
      {showForm ? (
        <form className={styles.form} onSubmit={createResource}>
          {/* Type selector */}
          <div>
            <p style={{ fontSize: "0.82rem", fontWeight: 600, margin: "0 0 0.5rem" }}>Type</p>
            <div className={styles.typeSelector}>
              {(["video", "pdf", "link"] as ResourceType[]).map((t) => (
                <button
                  className={`${styles.typeBtn} ${itemType === t ? styles.typeBtnActive : ""}`}
                  key={t}
                  onClick={() => setItemType(t)}
                  type="button"
                >
                  {t === "video" ? "Video" : t === "pdf" ? "PDF" : "Link"}
                </button>
              ))}
            </div>
          </div>

          {/* File or URL */}
          {itemType !== "link" ? (
            <label>
              File
              <input accept={accept} key={itemType} ref={fileRef} required type="file" />
              <small>{fileHint}</small>
            </label>
          ) : (
            <label>
              External URL
              <input
                name="externalUrl"
                placeholder="https://example.com/resource"
                required
                type="url"
              />
            </label>
          )}

          <label>
            Title
            <input maxLength={200} name="title" required />
          </label>

          <label>
            Description (optional)
            <textarea maxLength={1000} name="description" rows={2} />
          </label>

          {/* Labels */}
          <div className={styles.labelInput}>
            <span style={{ fontSize: "0.82rem", fontWeight: 600 }}>Labels</span>
            <input
              onBlur={commitLabel}
              onChange={(e) => setLabelInput(e.target.value)}
              onKeyDown={onLabelKeyDown}
              placeholder="Type a label and press Enter or comma"
              type="text"
              value={labelInput}
            />
            {labels.length > 0 ? (
              <div className={styles.labelChips}>
                {labels.map((l) => (
                  <span className={styles.labelChip} key={l}>
                    {l}
                    <button
                      className={styles.labelChipRemove}
                      onClick={() => setLabels((prev) => prev.filter((x) => x !== l))}
                      type="button"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <small>Separate labels with Enter or a comma — up to 10</small>
          </div>

          <label>
            Access
            <select defaultValue="all_students" name="accessScope">
              <option value="all_students">All students</option>
              <option value="all_verified">Verified students only</option>
            </select>
          </label>

          <label>
            Status
            <select name="status">
              <option value="published">Published</option>
              <option value="draft">Draft</option>
            </select>
          </label>

          <div className={styles.formActions}>
            <button
              className={styles.cancelBtn}
              onClick={() => { setShowForm(false); setLabels([]); setLabelInput(""); }}
              type="button"
            >
              Cancel
            </button>
            <button className={styles.primaryBtn} disabled={busy} type="submit">
              {busy ? <Loader2 className={styles.spin} size={14} /> : <UploadCloud size={14} />}
              {busy ? (uploadProgress ? `Uploading ${uploadProgress}` : "Saving…") : "Save resource"}
            </button>
          </div>
        </form>
      ) : null}

      {/* Resource grid */}
      {resources.length === 0 ? (
        <p className={styles.empty}>No resources yet. Add your first one above.</p>
      ) : (
        <div className={styles.resourceGrid}>
          {resources.map((r) => (
            <div className={styles.resourceCard} key={r.id}>
              <button
                aria-label="Delete resource"
                className={styles.deleteBtn}
                onClick={() => setConfirmingId(r.id)}
                type="button"
              >
                <Trash2 size={14} />
              </button>
              {confirmingId === r.id ? (
                <div className={styles.deleteConfirm} role="alertdialog" aria-label="Confirm delete">
                  <p>Delete &ldquo;{r.title}&rdquo;? Students will lose access to it.</p>
                  <div>
                    <button className={styles.deleteConfirmYes} onClick={() => void deleteResource(r.id)} type="button">
                      Delete
                    </button>
                    <button className={styles.deleteConfirmNo} onClick={() => setConfirmingId(null)} type="button">
                      Cancel
                    </button>
                  </div>
                </div>
              ) : null}

              <button
                className={styles.playArea}
                disabled={r.type !== "link" && !r.mediaUrl && !r.externalUrl}
                onClick={() => {
                  if (r.type === "link" && r.externalUrl) {
                    window.open(r.externalUrl, "_blank", "noopener,noreferrer");
                    return;
                  }
                  if (r.type === "pdf" && r.mediaUrl) {
                    window.open(r.mediaUrl, "_blank", "noopener,noreferrer");
                    return;
                  }
                  if (r.type === "video" && r.mediaUrl) setPlaying(r);
                }}
                type="button"
              >
                <div className={styles.thumbnail}>
                  {r.thumbnailUrl ? (
                    <Image alt="" fill sizes="280px" src={r.thumbnailUrl} unoptimized />
                  ) : r.type === "video" && r.mediaUrl ? (
                    <VideoFramePreview src={r.mediaUrl} />
                  ) : (
                    <TypeIcon type={r.type} />
                  )}
                </div>
              </button>

              <div className={styles.badgeRow}>
                <span className={styles.typeBadge}>{r.type.toUpperCase()}</span>
                <span className={styles.statusText}>
                  <span
                    className={`${styles.statusDot} ${
                      r.status === "published" ? styles.statusDotPublished : styles.statusDotDraft
                    }`}
                  />
                  {r.status === "published" ? "Published" : "Draft (hidden)"}
                </span>
                <button
                  className={styles.statusToggle}
                  disabled={updatingId === r.id}
                  onClick={() => void setStatus(r.id, r.status === "published" ? "draft" : "published")}
                  type="button"
                >
                  {updatingId === r.id ? "Saving…" : r.status === "published" ? "Unpublish" : "Publish"}
                </button>
              </div>

              <div className={styles.cardBody}>
                <p className={styles.cardTitle}>{r.title}</p>
                <p className={styles.accessBadge}>
                  {r.accessScope === "all_students" ? "All Students" : "Verified Only"}
                </p>
                {r.labels.length > 0 ? (
                  <div className={styles.cardLabels}>
                    {r.labels.map((l) => (
                      <span className={styles.cardLabelChip} key={l}>{l}</span>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      )}

      {playing?.mediaUrl ? (
        <div className={styles.lightboxOverlay} onClick={() => setPlaying(null)}>
          <button
            aria-label="Close"
            className={styles.lightboxClose}
            onClick={() => setPlaying(null)}
            type="button"
          >
            <X size={22} />
          </button>
          <div className={styles.lightboxContent} onClick={(event) => event.stopPropagation()}>
            <video
              autoPlay
              className={styles.lightboxVideo}
              controls
              playsInline
              preload="metadata"
              src={playing.mediaUrl}
            />
            <p className={styles.lightboxCaption}>{playing.title}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
