import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicArticlesPage } from "@/components/public-articles-page";
import { customDomainUrlForPortal } from "@/lib/domains/portal-domain";
import { portalTitle } from "@/lib/metadata";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return portalTitle("Articles");
}

export default async function PortalArticlesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { slug } = await params;
  const { category } = await searchParams;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) notFound();
  // Academies with a live custom domain are only served there.
  const domainUrl = await customDomainUrlForPortal(slug, "/read", { category });
  if (domainUrl) redirect(domainUrl);
  return (
    <PublicArticlesPage
      category={category}
      homeHref={`/portal/${slug}`}
      joinHref={`/portal/${slug}/join-academy`}
      portalSlug={slug}
      readBase={`/portal/${slug}/read`}
    />
  );
}
