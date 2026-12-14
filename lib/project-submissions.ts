// Student project submissions: shared types, limits and checks used by the
// student portal, the mentor dashboard and the API.

export const PROJECT_FILES_BUCKET = "project-submissions";
export const MAX_PROJECT_FILES = 10;
// Whole zipped folders (code, journals, exports) must fit: 2 GB per file,
// sent in resumable chunks so a dropped connection doesn't start over.
export const MAX_PROJECT_FILE_BYTES = 2 * 1024 * 1024 * 1024;
export const MAX_PROJECT_FILE_LABEL = "2 GB";

export const PROJECT_FILE_TYPES: Record<string, string> = {
  "application/pdf": "pdf",
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
  "video/webm": "webm",
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "application/vnd.ms-excel": "xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/vnd.ms-powerpoint": "ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "pptx",
  "text/plain": "txt",
  "text/csv": "csv",
  "application/zip": "zip",
  "application/x-zip-compressed": "zip",
  "application/vnd.rar": "rar",
  "application/x-rar-compressed": "rar",
  "application/x-7z-compressed": "7z",
};

// Some computers give zipped folders no type, or a generic one; go by the name then.
const TYPE_BY_EXTENSION: Record<string, string> = {
  pdf: "application/pdf",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  mov: "video/quicktime",
  webm: "video/webm",
  doc: "application/msword",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
  csv: "text/csv",
  zip: "application/zip",
  rar: "application/vnd.rar",
  "7z": "application/x-7z-compressed",
};

/** The type to store a file as, or "" when it isn't allowed. */
export function resolveProjectFileType(file: { name: string; type: string }): string {
  if (file.type && PROJECT_FILE_TYPES[file.type]) return file.type;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return TYPE_BY_EXTENSION[ext] ?? "";
}

export const PROJECT_FILE_ACCEPT = [
  ...Object.keys(PROJECT_FILE_TYPES),
  ...Object.keys(TYPE_BY_EXTENSION).map((ext) => `.${ext}`),
].join(",");

export type ProjectReviewStatus = "submitted" | "needs_help" | "needs_changes" | "approved";

export const REVIEW_STATUS_LABELS: Record<ProjectReviewStatus, string> = {
  submitted: "Waiting for marking",
  needs_help: "Asked for help",
  needs_changes: "Needs changes",
  approved: "Approved",
};

export function reviewStatusLabel(status: string | null | undefined): string {
  return status && status in REVIEW_STATUS_LABELS
    ? REVIEW_STATUS_LABELS[status as ProjectReviewStatus]
    : "";
}

export interface ProjectFile {
  path: string;
  name: string;
  url: string | null;
  kind: "image" | "video" | "file";
}

export interface ChecklistResult {
  item: string;
  passed: boolean;
}

export interface ProjectMessage {
  id: string;
  author_role: "mentor" | "student";
  author_name: string;
  body: string;
  verdict: "approved" | "needs_changes" | null;
  checklist: ChecklistResult[] | null;
  files: ProjectFile[];
  created_at: string;
}

export interface ProjectVersion {
  version: number;
  title: string;
  description: string | null;
  live_url: string | null;
  github_url: string | null;
  review_status: string | null;
  submitted_at: string | null;
  files: ProjectFile[];
}

export interface ProjectBrief {
  id: string;
  title: string;
  instructions: string;
  course_id: string | null;
  course_title: string | null;
  due_at: string | null;
  checklist: string[];
  status: "open" | "closed";
  created_at: string;
}

export interface ProjectSubmission {
  id: string;
  student_user_id: string;
  title: string;
  student_name: string;
  description: string | null;
  category: string;
  live_url: string | null;
  github_url: string | null;
  tools: string[];
  review_status: ProjectReviewStatus;
  showcase_consent: boolean;
  published: boolean;
  show_on_website: boolean;
  featured: boolean;
  submitted_at: string | null;
  created_at: string;
  brief_id: string | null;
  brief_title: string | null;
  files: ProjectFile[];
  messages: ProjectMessage[];
  versions: ProjectVersion[];
}

export const MAX_CHECKLIST_ITEMS = 20;

/** Clean a mentor's marking checklist: one item per line, trimmed, no blanks or repeats. */
export function normalizeChecklist(items: unknown): string[] {
  const list = Array.isArray(items) ? items : String(items ?? "").split("\n");
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const item = String(raw ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
    const key = item.toLowerCase();
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= MAX_CHECKLIST_ITEMS) break;
  }
  return out;
}

/** A file a mentor attaches to feedback lives under <academy>/feedback/<project>/. */
export function isMentorFeedbackFilePath(traderId: string, projectId: string, path: unknown): path is string {
  if (typeof path !== "string" || path.length > 400) return false;
  if (path.includes("..") || path.includes("//") || path.includes("\\")) return false;
  const prefix = `${traderId}/feedback/${projectId}/`;
  return path.startsWith(prefix) && path.length > prefix.length;
}

export function dueLabel(iso: string | null): string {
  if (!iso) return "";
  const due = new Date(iso);
  const text = due.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  return due.getTime() < Date.now() ? `Was due ${text}` : `Due ${text}`;
}

/**
 * A submission file must sit in this student's own folder for this academy:
 * <academy id>/<student id>/<file>. Nothing else may be attached.
 */
export function isStudentProjectFilePath(traderId: string, studentId: string, path: unknown): path is string {
  if (typeof path !== "string" || path.length > 400) return false;
  if (path.includes("..") || path.includes("//") || path.includes("\\")) return false;
  const prefix = `${traderId}/${studentId}/`;
  return path.startsWith(prefix) && path.length > prefix.length;
}

/** The name a person sees for a stored file: the part after the random prefix. */
export function projectFileDisplayName(path: string): string {
  const last = path.split("/").pop() ?? path;
  return last.replace(/^[0-9a-f-]{36}-/i, "") || last;
}

export function projectFileKind(path: string): ProjectFile["kind"] {
  if (/\.(png|jpe?g|webp|gif)$/i.test(path)) return "image";
  if (/\.(mp4|mov|webm)$/i.test(path)) return "video";
  return "file";
}

/** Keep a safe, readable file name: letters, numbers, dot, dash, underscore. */
export function safeProjectFileName(name: string, ext: string): string {
  const base = name
    .replace(/\.[^.]*$/, "")
    .normalize("NFKD")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 60);
  return `${base || "file"}.${ext}`;
}
