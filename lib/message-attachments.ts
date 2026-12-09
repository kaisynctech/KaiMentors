// Shared rules for chat files. Keep in step with
// public.message_attachment_kind() in the group chat settings migration.

export type AttachmentKind = "image" | "video" | "audio" | "document";

export const MAX_MESSAGE_FILE_BYTES = 50 * 1024 * 1024;

const KIND_BY_MIME: Record<string, AttachmentKind> = {
  "image/png": "image",
  "image/jpeg": "image",
  "image/webp": "image",
  "image/gif": "image",
  "image/heic": "image",
  "image/heif": "image",
  "video/mp4": "video",
  "video/quicktime": "video",
  "video/webm": "video",
  "video/3gpp": "video",
  "audio/mpeg": "audio",
  "audio/mp4": "audio",
  "audio/webm": "audio",
  "audio/ogg": "audio",
  "audio/wav": "audio",
  "audio/x-wav": "audio",
  "audio/aac": "audio",
  "audio/x-m4a": "audio",
  "audio/m4a": "audio",
  "application/pdf": "document",
  "application/msword": "document",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    "document",
  "application/vnd.ms-excel": "document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
    "document",
  "application/vnd.ms-powerpoint": "document",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation":
    "document",
  "text/plain": "document",
  "text/csv": "document",
  "application/zip": "document",
  "application/x-zip-compressed": "document",
};

// Browsers sometimes leave the type empty (e.g. .docx on some systems, .heic).
const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  heic: "image/heic",
  heif: "image/heif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  "3gp": "video/3gpp",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  ogg: "audio/ogg",
  wav: "audio/wav",
  aac: "audio/aac",
  pdf: "application/pdf",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
};

/** The file's MIME type without parameters ("audio/webm;codecs=opus" -> "audio/webm"). */
export function normalizeMimeType(type: string, fileName = "") {
  const base = type.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base && KIND_BY_MIME[base]) return base;
  const extension = fileName.split(".").pop()?.toLowerCase() ?? "";
  return MIME_BY_EXTENSION[extension] ?? base;
}

export function attachmentKind(mimeType: string): AttachmentKind | null {
  return KIND_BY_MIME[normalizeMimeType(mimeType)] ?? null;
}

export interface ChatPermissions {
  allowPhotosVideos: boolean;
  allowDocuments: boolean;
  allowVoiceNotes: boolean;
}

export function isKindAllowed(
  kind: AttachmentKind,
  permissions: ChatPermissions,
  isMentor: boolean,
) {
  if (isMentor) return true;
  if (kind === "image" || kind === "video") return permissions.allowPhotosVideos;
  if (kind === "document") return permissions.allowDocuments;
  return permissions.allowVoiceNotes;
}

/** The file picker's accept list for what this person may send. */
export function acceptList(permissions: ChatPermissions, isMentor: boolean) {
  return Object.entries(KIND_BY_MIME)
    .filter(([, kind]) => isKindAllowed(kind, permissions, isMentor))
    .map(([mime]) => mime)
    .concat(
      Object.entries(MIME_BY_EXTENSION)
        .filter(([, mime]) => {
          const kind = KIND_BY_MIME[mime];
          return kind ? isKindAllowed(kind, permissions, isMentor) : false;
        })
        .map(([extension]) => `.${extension}`),
    )
    .join(",");
}

/** Text the database puts in a message that only carries a file. */
export const PLACEHOLDER_BODIES = new Set([
  "Attachment",
  "Photo",
  "Video",
  "Voice note",
  "Document",
]);

export function safeStorageFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]/g, "-").slice(-120) || "attachment";
}

export function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** Friendly text for the database's refusal codes. */
export function messageErrorText(raw: string | undefined) {
  const text = raw ?? "";
  if (text.includes("photos_videos_off"))
    return "Pictures and videos are switched off in this group.";
  if (text.includes("documents_off"))
    return "Documents are switched off in this group.";
  if (text.includes("voice_notes_off"))
    return "Voice notes are switched off in this group.";
  if (text.includes("slow_mode"))
    return "Slow mode is on. Please wait a little before sending again.";
  if (text.includes("forbidden"))
    return "Only mentors can send messages in this group.";
  if (text.includes("attachment not uploaded"))
    return "The file did not finish uploading. Please try again.";
  return "The message could not be sent.";
}

/** Keep in step with message_reactions' check in the database. */
export const MESSAGE_REACTIONS = ["👍", "❤️", "😂", "😮", "🙏", "🔥"] as const;
