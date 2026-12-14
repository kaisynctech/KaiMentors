import { redirect } from "next/navigation";
import { ContentGate } from "@/components/content-gate";
import { StudentShell } from "@/components/student-shell";
import { StudentProjectSubmissions } from "@/components/student-project-submissions";
import { StudentProjectsView } from "@/components/student-projects-view";
import { loadProjectBriefs, loadProjectSubmissions, showcaseCoverUrls } from "@/lib/project-submissions-server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { studentProjectCategorySuggestions, type StudentProject } from "@/lib/student-projects";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";

export const dynamic = "force-dynamic";

export default async function StudentProjectsPage({
  searchParams,
}: {
  searchParams?: Promise<{ portal?: string; project?: string; brief?: string }>;
}) {
  const query = await searchParams;
  const academy = await getStudentAcademyContext(query?.portal);
  const { basePath, querySuffix, joinAcademyPath } = academy;

  const supabase = await createClient();
  if (!supabase) redirect(getStudentLoginHref(academy));
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(getStudentLoginHref(academy));
  if (
    !isPortalFeatureEnabled(
      academy.studentPortalFeatures,
      "projects",
      academy.accessModel,
    )
  ) {
    redirect(`${academy.basePath}${academy.querySuffix}`);
  }

  const ctx = await loadStudentSessionContext(supabase, user.id, academy);
  if (!ctx) redirect(joinAcademyPath);

  const { application, portal, hasModuleAccess } = ctx;
  const academyName = portal.portal_name;
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";
  const traderId = application.trader_id;

  function Shell({ children }: { children: React.ReactNode }) {
    return (
      <StudentShell
        academyName={academyName}
        basePath={basePath}
        displayName={displayName}
        hasModuleAccess={hasModuleAccess}
        logoPath={portal.logo_path}
        portalSlug={portal.slug}
        querySuffix={querySuffix}
        traderId={traderId}
      >
        {children}
      </StudentShell>
    );
  }

  if (!hasModuleAccess) {
    return (
      <Shell>
        <div style={{ padding: "36px 40px 60px", maxWidth: 900 }}>
          <p className="eyebrow">{portal.portal_name}</p>
          <h1 style={{ fontSize: 30, letterSpacing: "-0.04em", margin: "4px 0 8px" }}>
            Projects
          </h1>
          <ContentGate
            accessModel={portal.access_model}
            applicationStatus={application.status}
            returnPath={`${basePath}${querySuffix}`}
          />
        </div>
      </Shell>
    );
  }

  const admin = createAdminClient();
  const [{ data: rows }, mySubmissions, { data: categoryRows }, briefs] = await Promise.all([
    supabase
      .from("student_projects")
      .select(
        "id,trader_id,student_user_id,showcase_consent,file_paths,title,student_name,description,category,live_url,github_url,thumbnail_url,tools,featured,published,created_at",
      )
      .eq("trader_id", traderId)
      .eq("published", true)
      .order("featured", { ascending: false })
      .order("created_at", { ascending: false }),
    loadProjectSubmissions(traderId, { studentId: user.id }),
    admin
      ? admin.from("student_projects").select("category").eq("trader_id", traderId).limit(500)
      : Promise.resolve({ data: [] as { category: string }[] }),
    loadProjectBriefs(traderId),
  ]);

  const covers = await showcaseCoverUrls(rows ?? []);
  const projects = (rows ?? []).map((row) => ({
    id: row.id,
    title: row.title,
    student_name: row.student_name,
    description: row.description,
    category: row.category,
    live_url: row.live_url,
    github_url: row.github_url,
    thumbnail_url: row.thumbnail_url || covers.get(row.id) || null,
    tools: Array.isArray(row.tools) ? row.tools : [],
    featured: row.featured,
    published: row.published,
    created_at: row.created_at,
  })) as StudentProject[];
  const categories = studentProjectCategorySuggestions(
    [...new Set((categoryRows ?? []).map((row) => row.category as string))],
  );

  return (
    <Shell>
      <div style={{ padding: "36px 40px 60px", maxWidth: 900 }}>
        <p className="eyebrow">{portal.portal_name}</p>
        <h1 style={{ fontSize: 30, letterSpacing: "-0.04em", margin: "4px 0 8px" }}>
          Projects
        </h1>
        <p style={{ color: "var(--text-muted)", margin: "0 0 28px" }}>
          Submit your work for marking, and see the best projects from this academy.
        </p>
        <StudentProjectSubmissions
          briefs={briefs}
          categories={categories}
          focusBriefId={query?.brief ?? null}
          focusProjectId={query?.project ?? null}
          projects={mySubmissions}
          traderId={traderId}
        />
        <h2 style={{ fontSize: "1.15rem", letterSpacing: "-0.02em", margin: "0 0 0.9rem" }}>
          Projects from this academy
        </h2>
        <StudentProjectsView projects={projects} />
      </div>
    </Shell>
  );
}
