import { NextResponse } from "next/server";
import { isPortalSlug } from "@/lib/academy-routes";
import { articleExcerpt, loadPublicArticles } from "@/lib/articles-server";
import { activeCustomDomainForPortalSlug } from "@/lib/domains/portal-domain";
import { getGoldBrief } from "@/lib/fxstreet-gold";
import { academyPublishesExternalNews, readingMinutes } from "@/lib/market-articles";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const portalSlug = new URL(request.url).searchParams.get("portal");
  if (!isPortalSlug(portalSlug)) {
    return NextResponse.json({ error: "Invalid academy." }, { status: 400 });
  }

  const admin = createAdminClient();
  if (!admin) {
    return NextResponse.json({ error: "Articles are unavailable." }, { status: 503 });
  }

  const { data: portal } = await admin
    .from("portals")
    .select("trader_id, student_portal_features")
    .eq("slug", portalSlug)
    .maybeSingle();
  if (!portal?.trader_id) {
    return NextResponse.json({ error: "Academy not found." }, { status: 404 });
  }

  const features = (portal.student_portal_features ?? {}) as Record<string, boolean>;
  if (features.articles !== true) {
    return NextResponse.json({
      articles: [],
      gold: {
        source: "FXStreet",
        sourceUrl: "https://www.fxstreet.com/news/feed",
        items: [],
        unavailable: true,
      },
    });
  }

  const includeNews = academyPublishesExternalNews(portalSlug);
  const [articles, gold, domain] = await Promise.all([
    // Only public articles whose publish time has come; students-only
    // articles stay inside the portal.
    loadPublicArticles(portal.trader_id as string, 30),
    includeNews ? getGoldBrief() : Promise.resolve(null),
    activeCustomDomainForPortalSlug(portalSlug),
  ]);
  const readBase = domain ? `https://${domain}/read` : `/portal/${portalSlug}/read`;
  const coverBase = domain ? `https://${domain}` : "";

  return NextResponse.json({
    articles: articles.map((article) => ({
      id: article.id,
      kind: article.kind,
      slug: article.slug,
      title: article.title,
      summary: article.summary,
      excerpt: articleExcerpt(article),
      body: article.body,
      yesterday: article.yesterday,
      today: article.today,
      category: article.category,
      pinned: article.pinned,
      reading_minutes: article.kind === "article" ? readingMinutes(article.body) : null,
      published_at: article.published_at,
      url: article.slug ? `${readBase}/${article.slug}` : null,
      cover_url: article.cover_path && article.slug
        ? `${coverBase}/api/public/article-cover?portal=${encodeURIComponent(portalSlug)}&article=${encodeURIComponent(article.slug)}`
        : null,
    })),
    gold,
    articlesPage: readBase,
  });
}
