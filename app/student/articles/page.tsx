import { redirect } from "next/navigation";
import { ArticleSectionTabs, GoldNewsPanel } from "@/components/article-section-tabs";
import { ArticleCardGrid, articleCategories } from "@/components/article-reader";
import { articleExcerpt, sendDueArticleNotifications, signArticleCovers } from "@/lib/articles-server";
import { StudentShell } from "@/components/student-shell";
import { getGoldBrief } from "@/lib/fxstreet-gold";
import {
  academyPublishesExternalNews,
  articleKindFor,
  MARKET_ARTICLE_COLUMNS,
  marketNotesTabLabel,
  readingMinutes,
  type MarketArticle,
} from "@/lib/market-articles";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";
import styles from "./articles.module.css";

function formatDate(value: string | null) {
  if (!value) return "";
  return new Date(value).toLocaleDateString("en-ZA", { day: "numeric", month: "long", year: "numeric" });
}

export const dynamic = "force-dynamic";

export default async function StudentArticlesPage({
  searchParams,
}: {
  searchParams?: Promise<{ portal?: string; category?: string }>;
}) {
  const query = await searchParams;
  const academy = await getStudentAcademyContext(query?.portal);
  const { basePath, querySuffix, joinAcademyPath } = academy;
  const supabase = await createClient();
  if (!supabase) redirect(getStudentLoginHref(academy));
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(getStudentLoginHref(academy));
  if (
    !isPortalFeatureEnabled(
      academy.studentPortalFeatures,
      "articles",
      academy.accessModel,
    )
  ) {
    redirect(`${basePath}${querySuffix}`);
  }

  const ctx = await loadStudentSessionContext(supabase, user.id, academy);
  if (!ctx) redirect(joinAcademyPath);

  const { portal, hasModuleAccess } = ctx;
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";
  const traderId = ctx.application.trader_id;

  const showNews = academyPublishesExternalNews(portal.slug);
  await sendDueArticleNotifications(traderId);
  const [{ data: articles }, gold] = await Promise.all([
    supabase
      .from("market_articles")
      .select(MARKET_ARTICLE_COLUMNS)
      .eq("trader_id", traderId)
      .eq("published", true)
      .lte("published_at", new Date().toISOString())
      .order("pinned", { ascending: false })
      .order("published_at", { ascending: false }),
    showNews ? getGoldBrief() : Promise.resolve(null),
  ]);

  const list = (articles ?? []) as unknown as MarketArticle[];
  const kind = articleKindFor(portal.slug);

  if (kind === "article") {
    const covers = await signArticleCovers(traderId, list);
    const categories = articleCategories(list);
    const activeCategory =
      query?.category && categories.includes(query.category) ? query.category : null;
    const withQuery = (path: string, extra?: Record<string, string>) => {
      const params = new URLSearchParams(querySuffix.replace(/^\?/, ""));
      for (const [key, value] of Object.entries(extra ?? {})) params.set(key, value);
      const text = params.toString();
      return text ? `${path}?${text}` : path;
    };
    return (
      <StudentShell
        academyName={portal.portal_name}
        basePath={basePath}
        displayName={displayName}
        hasModuleAccess={hasModuleAccess}
        logoPath={portal.logo_path}
        portalSlug={portal.slug}
        querySuffix={querySuffix}
        traderId={traderId}
      >
        <div className={styles.page} style={{ maxWidth: 1040 }}>
          <h1 className={styles.heading}>Articles</h1>
          <p className={styles.lead}>Reading from {portal.portal_name}.</p>
          <ArticleCardGrid
            activeCategory={activeCategory}
            articles={list}
            categories={categories}
            covers={covers}
            emptyText={
              activeCategory
                ? `No articles in ${activeCategory} yet.`
                : "No articles yet. Your mentor's articles will appear here."
            }
            excerptFor={(article) => articleExcerpt(article)}
            filterHref={(category) =>
              withQuery(`${basePath}/articles`, category ? { category } : undefined)
            }
            hrefFor={(article) =>
              withQuery(`${basePath}/articles/${article.slug ?? article.id}`)
            }
          />
        </div>
      </StudentShell>
    );
  }

  return (
    <StudentShell
      academyName={portal.portal_name}
      basePath={basePath}
      displayName={displayName}
      hasModuleAccess={hasModuleAccess}
      logoPath={portal.logo_path}
      portalSlug={portal.slug}
      querySuffix={querySuffix}
      traderId={traderId}
    >
      <div className={styles.page}>
        <h1 className={styles.heading}>Articles</h1>
        <ArticleSectionTabs
          notesLabel={marketNotesTabLabel(portal.slug)}
          notes={
            <div className={styles.list}>
              {list.length === 0 ? (
                <p className={styles.empty}>
                  {portal.slug === "bandi-shares"
                    ? "No notes from Bandile yet."
                    : kind === "note"
                      ? "No notes yet."
                      : "No articles yet. Your mentor's articles will appear here."}
                </p>
              ) : null}
              {list.map((article) => (
                <article className={styles.card} key={article.id}>
                  <p className={styles.meta}>
                    {formatDate(article.published_at)}
                    {article.kind === "article" ? ` · ${readingMinutes(article.body)} min read` : ""}
                  </p>
                  <h2 className={styles.title}>{article.title}</h2>
                  {article.kind === "note" ? (
                    <>
                      <h3 className={styles.sectionLabel}>Yesterday</h3>
                      <p className={styles.body}>{article.yesterday}</p>
                      <h3 className={styles.sectionLabel}>Today</h3>
                      <p className={styles.body}>{article.today}</p>
                    </>
                  ) : (
                    <>
                      {article.summary ? <p className={styles.summary}>{article.summary}</p> : null}
                      <details className={styles.details} open={list.length === 1}>
                        <summary>
                          <span className={styles.more}>Read article →</span>
                          <span className={styles.less}>Show less ↑</span>
                        </summary>
                        <p className={styles.body}>{article.body}</p>
                      </details>
                    </>
                  )}
                </article>
              ))}
            </div>
          }
          news={gold ? <GoldNewsPanel gold={gold} /> : undefined}
        />
      </div>
    </StudentShell>
  );
}
