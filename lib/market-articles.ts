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

export type MarketArticle = {
  id: string;
  kind: MarketArticleKind;
  title: string;
  summary: string | null;
  body: string | null;
  yesterday: string | null;
  today: string | null;
  published: boolean;
  published_at: string | null;
  created_at: string;
};

export const MARKET_ARTICLE_COLUMNS =
  "id,kind,title,summary,body,yesterday,today,published,published_at,created_at";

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
