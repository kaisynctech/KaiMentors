import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicArticlePage, publicArticleMetadata } from "@/components/public-articles-page";
import { loadAcademyEntryByHostname } from "@/lib/academy-entry";

export const dynamic = "force-dynamic";

type Params = Promise<{ hostname: string; articleSlug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { hostname, articleSlug } = await params;
  const data = await loadAcademyEntryByHostname(hostname);
  if (!data) return { title: "Article" };
  const host = data.canonicalHostname ?? hostname;
  return publicArticleMetadata(
    data.portal.slug,
    articleSlug,
    `https://${host}/read/${articleSlug}`,
    `https://${host}/api/public/article-cover?portal=${encodeURIComponent(data.portal.slug)}&article=${encodeURIComponent(articleSlug)}`,
  );
}

export default async function DomainArticlePage({ params }: { params: Params }) {
  const { hostname, articleSlug } = await params;
  const data = await loadAcademyEntryByHostname(hostname);
  if (!data) notFound();
  if (data.shouldRedirect && data.canonicalHostname) {
    redirect(`https://${data.canonicalHostname}/read/${articleSlug}`);
  }
  return (
    <PublicArticlePage
      articleSlug={articleSlug}
      joinHref="/join-academy"
      portalSlug={data.portal.slug}
      readBase="/read"
    />
  );
}
