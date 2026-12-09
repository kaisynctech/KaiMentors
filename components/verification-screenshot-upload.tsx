"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Camera, CheckCircle2, Loader2, Upload } from "lucide-react";
import { createClient } from "@/lib/supabase/browser";
import styles from "./verification-screenshot-upload.module.css";

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

interface VerificationScreenshotUploadProps {
  traderId: string;
  studentUserId: string;
  portalId: string;
  currentScreenshotPath: string | null;
}

export function VerificationScreenshotUpload({
  traderId,
  studentUserId,
  portalId,
  currentScreenshotPath,
}: VerificationScreenshotUploadProps) {
  const [status, setStatus] = useState<"idle" | "uploading" | "success" | "error">(
    currentScreenshotPath ? "success" : "idle",
  );
  const [message, setMessage] = useState(
    currentScreenshotPath ? "Screenshot already submitted." : "",
  );
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  // Runs the ID read from the picture through the same automatic broker
  // check as a typed ID. Anything other than "verified" leaves the picture
  // with the mentor.
  async function checkDetectedId(accountNumber: string) {
    setMessage(`We found account ID ${accountNumber} in your picture. Checking it now…`);
    const response = await fetch("/api/student/verify", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ portalId, accountNumber }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    if (response?.ok && payload.status === "verified") {
      setMessage("Your account was verified from your picture. Welcome in!");
    } else if (payload.error) {
      setMessage(`We found account ID ${accountNumber} in your picture. ${payload.error}`);
    } else {
      setMessage("Picture submitted. Your mentor will review it shortly.");
    }
    router.refresh();
  }

  async function handleFile(file: File) {
    if (!ALLOWED_TYPES.includes(file.type)) {
      setStatus("error");
      setMessage("Please upload a JPEG, PNG, or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      setStatus("error");
      setMessage("File must be under 10 MB.");
      return;
    }

    setStatus("uploading");
    setMessage("");

    const ext = file.name.split(".").pop()?.toLowerCase() ?? "jpg";
    const storagePath = `${traderId}/${studentUserId}/resubmission/verification.${ext}`;

    const supabase = createClient();
    const { error: uploadError } = await supabase.storage
      .from("verification-proofs")
      .upload(storagePath, file, { upsert: true });

    if (uploadError) {
      setStatus("error");
      setMessage("Upload failed. Please try again.");
      return;
    }

    const response = await fetch("/api/student/verification-screenshot", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ storagePath, portalId }),
    });

    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      setStatus("error");
      setMessage(payload.error ?? "Could not record your screenshot. Please try again.");
      return;
    }

    const payload = (await response.json().catch(() => ({}))) as {
      detectedAccountId?: string | null;
    };
    setPreviewUrl(URL.createObjectURL(file));
    setStatus("success");
    if (payload.detectedAccountId) {
      await checkDetectedId(payload.detectedAccountId);
      return;
    }
    setMessage("Picture submitted. Your mentor will review it shortly.");
    router.refresh();
  }

  return (
    <div className={styles.uploader}>
      <p className={styles.label}>
        <Camera size={13} style={{ display: "inline", verticalAlign: "middle", marginRight: 5 }} />
        Submit verification screenshot
      </p>

      {status === "success" ? (
        <>
          {previewUrl ? (
            <div className={styles.preview}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img alt="Uploaded screenshot" className={styles.previewImg} src={previewUrl} />
            </div>
          ) : null}
          <div className={styles.successBanner}>
            <CheckCircle2 size={18} color="#3a8a1a" />
            <span className={styles.successText}>{message}</span>
          </div>
          <button
            className={styles.uploadBtn}
            onClick={() => {
              setStatus("idle");
              setMessage("");
              setPreviewUrl(null);
            }}
            type="button"
          >
            Upload a different picture
          </button>
        </>
      ) : (
        <>
          <div
            className={styles.dropzone}
            onClick={() => fileRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") fileRef.current?.click();
            }}
            role="button"
            tabIndex={0}
          >
            <Upload size={22} color="#8a5a00" />
            <p className={styles.dropzoneText}>Click to select a screenshot</p>
            <p className={styles.dropzoneHint}>
              Make sure your account ID is clearly visible. JPEG, PNG, or WebP, max 10 MB.
            </p>
            <button
              className={styles.uploadBtn}
              disabled={status === "uploading"}
              onClick={(e) => {
                e.stopPropagation();
                fileRef.current?.click();
              }}
              type="button"
            >
              {status === "uploading" ? (
                <Loader2 className={styles.spin} size={16} />
              ) : null}
              {status === "uploading" ? "Uploading and reading…" : "Select file"}
            </button>
          </div>
          <input
            accept="image/jpeg,image/png,image/webp"
            className={styles.fileInput}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleFile(file);
            }}
            ref={fileRef}
            type="file"
          />
          {status === "error" ? (
            <p className={styles.error}>{message}</p>
          ) : null}
        </>
      )}
    </div>
  );
}
