import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ProjectShowcasePage } from "@/components/project-showcase-page";
import { customDomainUrlForPortal } from "@/lib/domains/portal-domain";
import { portalTitle } from "@/lib/metadata";

export const dynamic = "force-dynamic";

interface PortalStudentProjectsPageProps {
  params: Promise<{ slug: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return portalTitle("Student projects");
}

export default async function PortalStudentProjectsPage({ params }: PortalStudentProjectsPageProps) {
  const { slug } = await params;
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/i.test(slug)) notFound();
  // Academies with a live custom domain are only served there.
  const domainUrl = await customDomainUrlForPortal(slug, "/student-projects", {});
  if (domainUrl) redirect(domainUrl);
  return (
    <ProjectShowcasePage
      homeHref={`/portal/${slug}`}
      joinHref={`/portal/${slug}/join-academy`}
      portalSlug={slug}
    />
  );
}
