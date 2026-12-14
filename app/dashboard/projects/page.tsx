import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MentorProjectSubmissions } from "@/components/mentor-project-submissions";
import { MentorStudentProjects } from "@/components/mentor-student-projects";
import { loadProjectSubmissions } from "@/lib/project-submissions-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import type { StudentProject } from "@/lib/student-projects";
import { getMentorWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export default async function MentorProjectsPage({
  searchParams,
}: {
  searchParams?: Promise<{ project?: string }>;
}) {
  const query = await searchParams;
  const workspace = await getMentorWorkspace();
  if (!workspace) redirect("/login");
  if (
    !isPortalFeatureEnabled(
      workspace.studentPortalFeatures,
      "projects",
      workspace.accessModel,
    )
  ) {
    redirect("/dashboard");
  }
  const { supabase, traderId, displayName, portal } = workspace;

  const [{ data: rows }, submissions] = await Promise.all([
    supabase
      .from("student_projects")
      .select(
        "id,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,published,created_at",
      )
      .eq("trader_id", traderId)
      .is("student_user_id", null)
      .order("created_at", { ascending: false }),
    loadProjectSubmissions(traderId),
  ]);

  const projects = (rows ?? []).map((row) => ({
    ...row,
    tools: Array.isArray(row.tools) ? row.tools : [],
  })) as StudentProject[];

  return (
    <DashboardShell
      activePath="/dashboard/projects"
      description="Mark the projects your students submit, and showcase the best on your website and in the app."
      title="Projects"
      userLabel={displayName}
      traderId={traderId}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      <MentorProjectSubmissions
        focusProjectId={query?.project ?? null}
        projects={submissions}
        traderId={traderId}
      />
      <h2
        style={{
          margin: "0 0 0.2rem",
          fontSize: "1.15rem",
          letterSpacing: "-0.02em",
        }}
      >
        Projects you add yourself
      </h2>
      <p
        style={{
          margin: "0 0 0.9rem",
          color: "var(--muted)",
          fontSize: "0.86rem",
        }}
      >
        Add a student&apos;s work by hand, e.g. something they sent you outside
        the app.
      </p>
      <MentorStudentProjects projects={projects} />
    </DashboardShell>
  );
}
