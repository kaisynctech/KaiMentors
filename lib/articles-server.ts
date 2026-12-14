import "server-only";
import { articleMediaPaths } from "@/lib/article-content";
import { isPortalSlug } from "@/lib/academy-routes";
import {
  ARTICLE_MEDIA_BUCKET,
  MARKET_ARTICLE_COLUMNS,
  isArticleMediaPath,
  isArticleSlug,
  type MarketArticle,
} from "@/lib/market-articles";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { htmlToPlainText } from "@/lib/safe-html";
import { createAdminClient } from "@/lib/supabase/admin";

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/** Links to the pictures, videos and files an article uses. */
export type ArticleMediaUrls = Record<string, string>;

const SIGNED_URL_SECONDS = 6 * 60 * 60;

/**
 * Short-lived links for an academy's article files. Only paths inside this
 * academy's own folder are ever signed.
 */
export async function signArticleMedia(traderId: string, paths: string[]): Promise<ArticleMediaUrls> {
  const own = [...new Set(paths)].filter((path) => isArticleMediaPath(traderId, path));
  if (own.length === 0) return {};
  const admin = createAdminClient();
  if (!admin) return {};
  const { data } = await admin.storage.from(ARTICLE_MEDIA_BUCKET).createSignedUrls(own, SIGNED_URL_SECONDS);
  const urls: ArticleMediaUrls = {};
  for (const row of data ?? []) {
    if (row.path && row.signedUrl) urls[row.path] = row.signedUrl;
  }
  return urls;
}

export function articleMediaPathsFor(articles: Pick<MarketArticle, "content" | "cover_path">[]) {
  return articles.flatMap((article) => articleMediaPaths(article));
}

/** Only covers, for lists. */
export async function signArticleCovers(traderId: string, articles: Pick<MarketArticle, "cover_path">[]) {
  return signArticleMedia(
    traderId,
    articles.map((article) => article.cover_path).filter((path): path is string => Boolean(path)),
  );
}

/** A short plain-text preview of an article for cards and link previews. */
export function articleExcerpt(article: Pick<MarketArticle, "summary" | "body" | "today">, max = 180) {
  const source = article.summary || article.body || article.today || "";
  const text = htmlToPlainText(source).replace(/\s+/g, " ").trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** A free link for a new article: its title, with -2, -3… when taken. */
export async function uniqueArticleSlug(admin: Admin, traderId: string, base: string, exceptId?: string) {
  const { data } = await admin
    .from("market_articles")
    .select("id,slug")
    .eq("trader_id", traderId)
    .like("slug", `${base}%`)
    .limit(500);
  const taken = new Set(
    (data ?? []).filter((row) => row.id !== exceptId).map((row) => row.slug as string),
  );
  if (!taken.has(base)) return base;
  for (let n = 2; n < 1000; n += 1) {
    const candidate = `${base.slice(0, 84)}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${base.slice(0, 70)}-${crypto.randomUUID().slice(0, 8)}`;
}

/**
 * Sends the "new article" notification for articles whose publish time has
 * come and that asked for one. Safe to call often: each article is claimed
 * once by setting notified_at, so students are never told twice.
 */
export async function sendDueArticleNotifications(traderId: string) {
  const admin = createAdminClient();
  if (!admin) return;
  const now = new Date().toISOString();
  const { data: due } = await admin
    .from("market_articles")
    .update({ notified_at: now })
    .eq("trader_id", traderId)
    .eq("published", true)
    .eq("notify_students", true)
    .is("notified_at", null)
    .lte("published_at", now)
    .select("id,slug,title,summary,body,today");
  if (!due?.length) return;
  const { data: students } = await admin
    .from("student_applications")
    .select("student_user_id")
    .eq("trader_id", traderId)
    .eq("status", "verified")
    .not("student_user_id", "is", null)
    .limit(5000);
  const ids = [...new Set((students ?? []).map((row) => row.student_user_id as string))];
  if (!ids.length) return;
  const rows = due.flatMap((article) =>
    ids.map((userId) => ({
      user_id: userId,
      trader_id: traderId,
      type: "article_published",
      title: `New article: ${article.title as string}`,
      body: articleExcerpt(article as Pick<MarketArticle, "summary" | "body" | "today">, 140) || null,
      metadata: { articleSlug: article.slug as string, articleId: article.id as string },
    })),
  );
  for (let i = 0; i < rows.length; i += 500) {
    await admin.from("notifications").insert(rows.slice(i, i + 500));
  }
}

export type PublicArticleAcademy = {
  traderId: string;
  portalName: string;
  portalSlug: string;
  enabled: boolean;
};

/** The academy behind a public article page, if it is published. */
export async function loadPublicArticleAcademy(portalSlug: string | null | undefined): Promise<PublicArticleAcademy | null> {
  if (!isPortalSlug(portalSlug)) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  const { data: portal } = await admin
    .from("portals")
    .select("trader_id,portal_name,is_published,access_model,student_portal_features")
    .eq("slug", portalSlug)
    .maybeSingle();
  if (!portal?.trader_id || !portal.is_published) return null;
  return {
    traderId: portal.trader_id as string,
    portalName: portal.portal_name as string,
    portalSlug,
    enabled: isPortalFeatureEnabled(
      (portal.student_portal_features ?? {}) as Record<string, boolean>,
      "articles",
      portal.access_model as "verification" | "subscription",
    ),
  };
}

/** Public, published articles of an academy, pinned first then newest. */
export async function loadPublicArticles(traderId: string, limit = 60): Promise<MarketArticle[]> {
  const admin = createAdminClient();
  if (!admin) return [];
  await sendDueArticleNotifications(traderId);
  const { data } = await admin
    .from("market_articles")
    .select(MARKET_ARTICLE_COLUMNS)
    .eq("trader_id", traderId)
    .eq("published", true)
    .eq("visibility", "public")
    .lte("published_at", new Date().toISOString())
    .order("pinned", { ascending: false })
    .order("published_at", { ascending: false })
    .limit(limit);
  return (data ?? []) as unknown as MarketArticle[];
}

/** One public article by its link, or null. */
export async function loadPublicArticle(traderId: string, slug: string): Promise<MarketArticle | null> {
  if (!isArticleSlug(slug)) return null;
  const admin = createAdminClient();
  if (!admin) return null;
  const { data } = await admin
    .from("market_articles")
    .select(MARKET_ARTICLE_COLUMNS)
    .eq("trader_id", traderId)
    .eq("slug", slug)
    .eq("published", true)
    .eq("visibility", "public")
    .lte("published_at", new Date().toISOString())
    .maybeSingle();
  return (data as unknown as MarketArticle | null) ?? null;
}
