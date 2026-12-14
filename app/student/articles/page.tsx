import { redirect } from "next/navigation";
import { ArticleSectionTabs, GoldNewsPanel } from "@/components/article-section-tabs";
import { StudentShell } from "@/components/student-shell";
import { getGoldBrief } from "@/lib/fxstreet-gold";
import {
  academyPublishesExternalNews,
  articleKindFor,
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
  searchParams?: Promise<{ portal?: string }>;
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
  const [{ data: articles }, gold] = await Promise.all([
    supabase
      .from("market_articles")
      .select("id,kind,title,summary,body,yesterday,today,published_at")
      .eq("trader_id", traderId)
      .eq("published", true)
      .order("published_at", { ascending: false }),
    showNews ? getGoldBrief() : Promise.resolve(null),
  ]);

  const list = (articles ?? []) as Pick<
    MarketArticle,
    "id" | "kind" | "title" | "summary" | "body" | "yesterday" | "today" | "published_at"
  >[];
  const kind = articleKindFor(portal.slug);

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
