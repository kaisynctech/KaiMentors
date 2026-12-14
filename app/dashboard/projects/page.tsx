import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MentorProjectBriefs } from "@/components/mentor-project-briefs";
import { MentorProjectSubmissions } from "@/components/mentor-project-submissions";
import { MentorStudentProjects } from "@/components/mentor-student-projects";
import {
  loadAcademyStudents,
  loadProjectBriefs,
  loadProjectSubmissions,
} from "@/lib/project-submissions-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import type { StudentProject } from "@/lib/student-projects";
import { getMentorWorkspace } from "@/lib/workspace";

export const dynamic = "force-dynamic";

export default async function MentorProjectsPage({
  searchParams,
}: {
  searchParams?: Promise<{ project?: string; brief?: string }>;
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

  const [{ data: rows }, submissions, briefs, students, { data: courseRows }] = await Promise.all([
    supabase
      .from("student_projects")
      .select(
        "id,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,published,created_at",
      )
      .eq("trader_id", traderId)
      .is("student_user_id", null)
      .order("created_at", { ascending: false }),
    loadProjectSubmissions(traderId),
    loadProjectBriefs(traderId),
    loadAcademyStudents(traderId),
    supabase.from("courses").select("id,title").eq("trader_id", traderId).order("sort_order"),
  ]);
  const courses = (courseRows ?? []).map((row) => ({ id: row.id as string, title: row.title as string }));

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
      <p style={{ margin: "0 0 1rem", fontSize: "0.88rem" }}>
        Approved projects you switch to &ldquo;Show on my website&rdquo; appear on your{" "}
        <a
          href={`/portal/${portal.slug}/student-projects`}
          rel="noopener noreferrer"
          style={{ color: "var(--brand)", fontWeight: 600 }}
          target="_blank"
        >
          student projects page ↗
        </a>
      </p>
      <MentorProjectSubmissions
        briefs={briefs}
        focusProjectId={query?.project ?? null}
        projects={submissions}
        traderId={traderId}
      />
      <MentorProjectBriefs
        briefs={briefs}
        courses={courses}
        focusBriefId={query?.brief ?? null}
        students={students}
        submissions={submissions}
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
