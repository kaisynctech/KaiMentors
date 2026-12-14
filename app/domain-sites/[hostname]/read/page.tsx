import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PublicArticlesPage } from "@/components/public-articles-page";
import { loadAcademyEntryByHostname } from "@/lib/academy-entry";
import { portalTitle } from "@/lib/metadata";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return portalTitle("Articles");
}

export default async function DomainArticlesPage({
  params,
  searchParams,
}: {
  params: Promise<{ hostname: string }>;
  searchParams: Promise<{ category?: string }>;
}) {
  const { hostname } = await params;
  const { category } = await searchParams;
  const data = await loadAcademyEntryByHostname(hostname);
  if (!data) notFound();
  if (data.shouldRedirect && data.canonicalHostname) {
    redirect(`https://${data.canonicalHostname}/read${category ? `?category=${encodeURIComponent(category)}` : ""}`);
  }
  return (
    <PublicArticlesPage
      category={category}
      homeHref="/"
      joinHref="/join-academy"
      portalSlug={data.portal.slug}
      readBase="/read"
    />
  );
}
