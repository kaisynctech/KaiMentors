import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ArticleReader } from "@/components/article-reader";
import { StudentShell } from "@/components/student-shell";
import { articleMediaPaths } from "@/lib/article-content";
import { sendDueArticleNotifications, signArticleMedia } from "@/lib/articles-server";
import { isArticleSlug, MARKET_ARTICLE_COLUMNS, type MarketArticle } from "@/lib/market-articles";
import { portalTitle } from "@/lib/metadata";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return portalTitle("Article");
}

export default async function StudentArticlePage({
  params,
  searchParams,
}: {
  params: Promise<{ articleSlug: string }>;
  searchParams?: Promise<{ portal?: string }>;
}) {
  const { articleSlug } = await params;
  const query = await searchParams;
  const academy = await getStudentAcademyContext(query?.portal);
  const { basePath, querySuffix, joinAcademyPath } = academy;
  const supabase = await createClient();
  if (!supabase) redirect(getStudentLoginHref(academy));
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(getStudentLoginHref(academy));
  if (!isPortalFeatureEnabled(academy.studentPortalFeatures, "articles", academy.accessModel)) {
    redirect(`${basePath}${querySuffix}`);
  }
  const ctx = await loadStudentSessionContext(supabase, user.id, academy);
  if (!ctx) redirect(joinAcademyPath);
  const { portal, hasModuleAccess } = ctx;
  const traderId = ctx.application.trader_id;
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";

  await sendDueArticleNotifications(traderId);

  // The student's own session reads the article, so the database only hands
  // over a published article of their own academy whose time has come.
  let lookup = supabase
    .from("market_articles")
    .select(MARKET_ARTICLE_COLUMNS)
    .eq("trader_id", traderId)
    .eq("published", true)
    .lte("published_at", new Date().toISOString());
  if (isArticleSlug(articleSlug)) {
    lookup = lookup.eq("slug", articleSlug);
  } else if (/^[0-9a-f-]{36}$/i.test(articleSlug)) {
    lookup = lookup.eq("id", articleSlug);
  } else {
    notFound();
  }
  const { data } = await lookup.maybeSingle();
  const article = data as unknown as MarketArticle | null;
  if (!article) notFound();

  const urls = await signArticleMedia(traderId, articleMediaPaths(article));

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
      <div style={{ padding: "32px clamp(18px, 4vw, 40px) 64px" }}>
        <ArticleReader article={article} backHref={`${basePath}/articles${querySuffix}`} urls={urls} />
      </div>
    </StudentShell>
  );
}
