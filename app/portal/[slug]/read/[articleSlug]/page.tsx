import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicArticlePage, publicArticleMetadata } from "@/components/public-articles-page";
import { customDomainUrlForPortal } from "@/lib/domains/portal-domain";
import { platformOrigin } from "@/lib/public-article-urls";

export const dynamic = "force-dynamic";

type Params = Promise<{ slug: string; articleSlug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { slug, articleSlug } = await params;
  const origin = await platformOrigin();
  return publicArticleMetadata(
    slug,
    articleSlug,
    `${origin}/portal/${slug}/read/${articleSlug}`,
    `${origin}/api/public/article-cover?portal=${encodeURIComponent(slug)}&article=${encodeURIComponent(articleSlug)}`,
  );
}

export default async function PortalArticlePage({ params }: { params: Params }) {
  const { slug, articleSlug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) notFound();
  const domainUrl = await customDomainUrlForPortal(slug, `/read/${articleSlug}`, {});
  if (domainUrl) redirect(domainUrl);
  return (
    <PublicArticlePage
      articleSlug={articleSlug}
      joinHref={`/portal/${slug}/join-academy`}
      portalSlug={slug}
      readBase={`/portal/${slug}/read`}
    />
  );
}
