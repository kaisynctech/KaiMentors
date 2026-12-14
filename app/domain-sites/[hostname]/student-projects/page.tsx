import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { ProjectShowcasePage } from "@/components/project-showcase-page";
import { loadAcademyEntryByHostname } from "@/lib/academy-entry";
import { portalTitle } from "@/lib/metadata";

export const dynamic = "force-dynamic";

interface DomainStudentProjectsPageProps {
  params: Promise<{ hostname: string }>;
}

export async function generateMetadata(): Promise<Metadata> {
  return portalTitle("Student projects");
}

export default async function DomainStudentProjectsPage({ params }: DomainStudentProjectsPageProps) {
  const { hostname } = await params;
  const data = await loadAcademyEntryByHostname(hostname);
  if (!data) notFound();
  if (data.shouldRedirect && data.canonicalHostname) {
    redirect(`https://${data.canonicalHostname}/student-projects`);
  }
  return <ProjectShowcasePage homeHref="/" joinHref="/join-academy" portalSlug={data.portal.slug} />;
}
