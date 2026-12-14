import { videoEmbedUrl } from "@/lib/community-media";
import {
  ARTICLE_BODY_MAX,
  ARTICLE_SUMMARY_MAX,
  ARTICLE_TITLE_MAX,
  isArticleMediaPath,
  MAX_ARTICLE_BLOCKS,
  normalizeArticleCategory,
  type ArticleBlock,
  type ArticleVisibility,
  type MarketArticle,
} from "@/lib/market-articles";
import { htmlToPlainText, sanitizeArticleHtml } from "@/lib/safe-html";

export type RichArticleDraft = {
  title?: unknown;
  summary?: unknown;
  category?: unknown;
  visibility?: unknown;
  coverPath?: unknown;
  blocks?: unknown;
  publishMode?: unknown;
  publishAt?: unknown;
  pinned?: unknown;
  notifyStudents?: unknown;
};

export type RichArticleInput = {
  kind: "article";
  title: string;
  summary: string | null;
  category: string | null;
  visibility: ArticleVisibility;
  cover_path: string | null;
  content: ArticleBlock[];
  body: string;
  published: boolean;
  published_at: string | null;
  pinned: boolean;
  notify_students: boolean;
  yesterday: null;
  today: null;
};

const CAPTION_MAX = 200;

function caption(value: unknown) {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim().slice(0, CAPTION_MAX);
  return text || undefined;
}

/**
 * Checks a whole article from the editor: every picture, video and file must
 * sit in this academy's folder, text is cleaned, and video links must be
 * YouTube or Vimeo. Throws a plain-English message.
 */
export function parseRichArticle(
  traderId: string,
  draft: RichArticleDraft,
  now: Date = new Date(),
): RichArticleInput {
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  const title = text(draft.title).replace(/\s+/g, " ");
  if (title.length < 3 || title.length > ARTICLE_TITLE_MAX) {
    throw new Error(`Give it a title between 3 and ${ARTICLE_TITLE_MAX} characters.`);
  }
  const summary = text(draft.summary);
  if (summary.length > ARTICLE_SUMMARY_MAX) {
    throw new Error(`Keep the summary under ${ARTICLE_SUMMARY_MAX} characters.`);
  }

  const raw = Array.isArray(draft.blocks) ? draft.blocks : [];
  if (raw.length > MAX_ARTICLE_BLOCKS) {
    throw new Error(`An article can have up to ${MAX_ARTICLE_BLOCKS} parts. Combine some text.`);
  }
  const blocks: ArticleBlock[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const block = item as Record<string, unknown>;
    switch (block.type) {
      case "text": {
        const html = sanitizeArticleHtml(block.html);
        if (htmlToPlainText(html)) blocks.push({ type: "text", html });
        break;
      }
      case "image":
      case "video": {
        if (!isArticleMediaPath(traderId, block.path)) {
          throw new Error("A picture or video couldn't be used. Please upload it again.");
        }
        blocks.push({ type: block.type, path: block.path, caption: caption(block.caption) });
        break;
      }
      case "embed": {
        const url = videoEmbedUrl(typeof block.url === "string" ? block.url : null);
        if (!url) throw new Error("Video links must be YouTube or Vimeo links.");
        blocks.push({ type: "embed", url, caption: caption(block.caption) });
        break;
      }
      case "file": {
        if (!isArticleMediaPath(traderId, block.path)) {
          throw new Error("A file couldn't be used. Please upload it again.");
        }
        const name = text(block.name).slice(0, 120) || "Document.pdf";
        blocks.push({ type: "file", path: block.path, name });
        break;
      }
      default:
        break;
    }
  }
  if (blocks.length === 0) {
    throw new Error("Add some text, a picture or a video before you save.");
  }

  const body = blocks
    .filter((block): block is Extract<ArticleBlock, { type: "text" }> => block.type === "text")
    .map((block) => htmlToPlainText(block.html))
    .join("\n\n")
    .trim();
  if (body.length > ARTICLE_BODY_MAX) {
    throw new Error(`The article text can be up to ${ARTICLE_BODY_MAX.toLocaleString("en-ZA")} characters.`);
  }

  let cover: string | null = null;
  if (draft.coverPath !== null && draft.coverPath !== undefined && draft.coverPath !== "") {
    if (!isArticleMediaPath(traderId, draft.coverPath)) {
      throw new Error("The cover picture couldn't be used. Please upload it again.");
    }
    cover = draft.coverPath;
  }

  const mode = draft.publishMode === "now" || draft.publishMode === "schedule" ? draft.publishMode : "draft";
  let publishedAt: string | null = null;
  if (mode === "now") publishedAt = now.toISOString();
  if (mode === "schedule") {
    const when = typeof draft.publishAt === "string" ? new Date(draft.publishAt) : null;
    if (!when || Number.isNaN(when.getTime())) throw new Error("Pick the date and time to publish it.");
    if (when.getTime() <= now.getTime()) throw new Error("Pick a time in the future, or choose Publish now.");
    if (when.getTime() > now.getTime() + 366 * 24 * 60 * 60 * 1000) {
      throw new Error("You can schedule up to a year ahead.");
    }
    publishedAt = when.toISOString();
  }

  return {
    kind: "article",
    title,
    summary: summary || null,
    category: normalizeArticleCategory(draft.category),
    visibility: draft.visibility === "students" ? "students" : "public",
    cover_path: cover,
    content: blocks,
    // The plain words, for search, reading time and older readers. An article
    // that is only pictures or a video falls back to its title.
    body: body || title,
    published: mode !== "draft",
    published_at: publishedAt,
    pinned: draft.pinned === true,
    notify_students: draft.notifyStudents === true,
    yesterday: null,
    today: null,
  };
}

/** Every stored file an article uses, for signing links and for clean-up. */
export function articleMediaPaths(article: Pick<MarketArticle, "content" | "cover_path">): string[] {
  const paths = new Set<string>();
  if (article.cover_path) paths.add(article.cover_path);
  for (const block of Array.isArray(article.content) ? article.content : []) {
    if ((block.type === "image" || block.type === "video" || block.type === "file") && block.path) {
      paths.add(block.path);
    }
  }
  return [...paths];
}
