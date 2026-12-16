export function marketNotesTabLabel(portalSlug: string) {
  return portalSlug === "bandi-shares" ? "Bandile's notes" : "Notes";
}

export function academyPublishesExternalNews(portalSlug: string) {
  return portalSlug === "bandi-shares";
}

export type MarketArticleKind = "note" | "article";

/**
 * Trading desks that post a morning note ("what happened yesterday, what we
 * are watching today") keep that format. Every other academy writes normal
 * articles: a title, a short summary and the article itself.
 */
export function articleKindFor(portalSlug: string): MarketArticleKind {
  return academyPublishesExternalNews(portalSlug) ? "note" : "article";
}

export const ARTICLE_TITLE_MAX = 160;
export const ARTICLE_SUMMARY_MAX = 400;
export const ARTICLE_BODY_MAX = 40000;
export const NOTE_SECTION_MAX = 8000;

export type ArticleVisibility = "public" | "students";

export type MarketArticle = {
  id: string;
  kind: MarketArticleKind;
  slug: string | null;
  title: string;
  summary: string | null;
  body: string | null;
  content: ArticleBlock[];
  cover_path: string | null;
  category: string | null;
  visibility: ArticleVisibility;
  pinned: boolean;
  notify_students: boolean;
  yesterday: string | null;
  today: string | null;
  published: boolean;
  published_at: string | null;
  created_at: string;
};

export const MARKET_ARTICLE_COLUMNS =
  "id,kind,slug,title,summary,body,content,cover_path,category,visibility,pinned,notify_students,yesterday,today,published,published_at,created_at";

export type ArticleInput = {
  kind: MarketArticleKind;
  title: string;
  summary: string | null;
  body: string | null;
  yesterday: string | null;
  today: string | null;
  published: boolean;
};

/** Validates what a mentor typed. Throws a plain-English message. */
export function parseArticleInput(
  kind: MarketArticleKind,
  fields: {
    title?: unknown;
    summary?: unknown;
    body?: unknown;
    yesterday?: unknown;
    today?: unknown;
    published?: unknown;
  },
): ArticleInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const title = text(fields.title);
  if (title.length < 3 || title.length > ARTICLE_TITLE_MAX) {
    throw new Error(`Give it a title between 3 and ${ARTICLE_TITLE_MAX} characters.`);
  }
  const published = fields.published === true || fields.published === "on";

  if (kind === "note") {
    const yesterday = text(fields.yesterday);
    const today = text(fields.today);
    if (!yesterday || !today) {
      throw new Error("Write what happened yesterday and what you are watching today.");
    }
    if (yesterday.length > NOTE_SECTION_MAX || today.length > NOTE_SECTION_MAX) {
      throw new Error(`Each part of the note can be up to ${NOTE_SECTION_MAX} characters.`);
    }
    return { kind, title, summary: null, body: null, yesterday, today, published };
  }

  const summary = text(fields.summary);
  const body = text(fields.body);
  if (!body) throw new Error("Write the article before you post it.");
  if (body.length > ARTICLE_BODY_MAX) {
    throw new Error(`The article can be up to ${ARTICLE_BODY_MAX.toLocaleString("en-ZA")} characters.`);
  }
  if (summary.length > ARTICLE_SUMMARY_MAX) {
    throw new Error(`Keep the summary under ${ARTICLE_SUMMARY_MAX} characters.`);
  }
  return {
    kind,
    title,
    summary: summary || null,
    body,
    yesterday: null,
    today: null,
    published,
  };
}

/** Rough reading time for an article body, at about 200 words a minute. */
export function readingMinutes(body: string | null | undefined) {
  const words = (body ?? "").trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

// ── Pictures, videos and files inside an article ─────────────────────────

export const ARTICLE_MEDIA_BUCKET = "article-media";
export const MAX_ARTICLE_BLOCKS = 80;
export const MAX_ARTICLE_MEDIA_BYTES = 2 * 1024 * 1024 * 1024;
export const ARTICLE_CATEGORY_MAX = 40;

export type ArticleMediaKind = "image" | "video" | "file";

/** What a mentor can upload into an article, by content type. */
export const ARTICLE_MEDIA_TYPES: Record<string, { kind: ArticleMediaKind; ext: string; maxBytes: number }> = {
  "image/jpeg": { kind: "image", ext: "jpg", maxBytes: 20 * 1024 * 1024 },
  "image/png": { kind: "image", ext: "png", maxBytes: 20 * 1024 * 1024 },
  "image/webp": { kind: "image", ext: "webp", maxBytes: 20 * 1024 * 1024 },
  "image/gif": { kind: "image", ext: "gif", maxBytes: 20 * 1024 * 1024 },
  "video/mp4": { kind: "video", ext: "mp4", maxBytes: MAX_ARTICLE_MEDIA_BYTES },
  "video/webm": { kind: "video", ext: "webm", maxBytes: MAX_ARTICLE_MEDIA_BYTES },
  "video/quicktime": { kind: "video", ext: "mov", maxBytes: MAX_ARTICLE_MEDIA_BYTES },
  "application/pdf": { kind: "file", ext: "pdf", maxBytes: 200 * 1024 * 1024 },
};

const EXTENSION_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
  pdf: "application/pdf",
};

/** The content type to upload a file as, or null when articles can't take it. */
export function resolveArticleMediaType(file: { name: string; type: string }): string | null {
  if (ARTICLE_MEDIA_TYPES[file.type]) return file.type;
  const ext = file.name.toLowerCase().split(".").pop() ?? "";
  return EXTENSION_TYPES[ext] ?? null;
}

export const ARTICLE_MEDIA_ACCEPT = {
  image: "image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif",
  video: "video/mp4,video/webm,video/quicktime,.mp4,.m4v,.webm,.mov",
  file: "application/pdf,.pdf",
} as const;

export type ArticleBlock =
  | { type: "text"; html: string }
  | { type: "image"; path: string; caption?: string }
  | { type: "video"; path: string; caption?: string }
  | { type: "embed"; url: string; caption?: string }
  | { type: "file"; path: string; name: string };

/** A file in this academy's article folder. Nothing else can be shown. */
export function isArticleMediaPath(traderId: string, path: unknown): path is string {
  if (typeof path !== "string") return false;
  if (path.includes("..") || path.includes("//") || path.includes("\\")) return false;
  const parts = path.split("/");
  return parts.length === 2 && parts[0] === traderId && /^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(parts[1]);
}

/** Lowercase-and-dashes version of a title, for the article's own link. */
export function slugifyTitle(title: string) {
  const base = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 70)
    .replace(/-+$/g, "");
  return base || "article";
}

export function isArticleSlug(value: unknown): value is string {
  return typeof value === "string" && value.length <= 90 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(value);
}

export type ArticleStatus = "draft" | "scheduled" | "published";

export function articleStatus(
  article: Pick<MarketArticle, "published" | "published_at">,
  now: Date = new Date(),
): ArticleStatus {
  if (!article.published || !article.published_at) return "draft";
  return new Date(article.published_at).getTime() > now.getTime() ? "scheduled" : "published";
}

/** Cleans category names: trimmed, single spaces, at most 40 characters. */
export function normalizeArticleCategory(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.replace(/\s+/g, " ").trim().slice(0, ARTICLE_CATEGORY_MAX);
  return value || null;
}

