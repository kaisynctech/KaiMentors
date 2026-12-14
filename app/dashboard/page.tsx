import Link from "next/link";
import { BookOpen, CheckCircle2, Clock3, FolderKanban, Users } from "lucide-react";
import { DashboardAnnouncementsPanel } from "@/components/dashboard-announcements-panel";
import { DashboardShell } from "@/components/dashboard-shell";
import { PwaInstallCard } from "@/components/pwa-install-card";
import { MetricCard } from "@/components/metric-card";
import { academyChartConfig, academyChartsEnabled } from "@/lib/academy-charts";
import { ChartSignalCards } from "@/components/chart-signal-cards";
import { loadLatestChartSignals } from "@/lib/chart-signal-feed";
import { loadAcademyProgressPulse } from "@/lib/academy-progress-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { countProjectsToMark } from "@/lib/project-submissions-server";
import { getMentorWorkspace } from "@/lib/workspace";
import styles from "./dashboard.module.css";

export const dynamic = "force-dynamic";

export default async function TraderDashboard() {
  const workspace = await getMentorWorkspace();
  const supabase = workspace?.supabase ?? null;
  const traderId: string | null = workspace?.traderId ?? null;
  const displayName = workspace?.displayName ?? "Mentor workspace";
  const portalName = workspace?.portal?.portal_name;
  const portalSlug = workspace?.portal?.slug;
  let stats = { students: 0, verified: 0, pending: 0, courses: 0 };
  let recent: Array<{
    id: string;
    status: string;
    submitted_at: string;
    profile: { full_name: string; email: string | null } | null;
  }> = [];
  let announcements: Array<{
    id: string;
    title: string;
    body: string;
    status: "draft" | "published";
    is_pinned: boolean;
    access_scope: "all_verified" | "restricted";
    published_at: string | null;
    updated_at: string;
    groupIds: string[];
  }> = [];
  let groups: Array<{ id: string; name: string; color: string }> = [];
  let pulse: Awaited<ReturnType<typeof loadAcademyProgressPulse>> | null = null;
  const coursesEnabled = workspace
    ? isPortalFeatureEnabled(
        workspace.studentPortalFeatures,
        "courses",
        workspace.accessModel,
      )
    : false;

  const projectsEnabled = workspace
    ? isPortalFeatureEnabled(workspace.studentPortalFeatures, "projects", workspace.accessModel)
    : false;
  const projectsToMark = traderId && projectsEnabled ? await countProjectsToMark(traderId) : 0;

  if (supabase && traderId) {
    const [students, verified, pending, courses, applications, announcementRows, groupRows, grantRows, pulseResult] = await Promise.all([
      supabase.from("student_applications").select("*", { count: "exact", head: true }).eq("trader_id", traderId),
      supabase.from("student_applications").select("*", { count: "exact", head: true }).eq("trader_id", traderId).eq("status", "verified"),
      supabase.from("student_applications").select("*", { count: "exact", head: true }).eq("trader_id", traderId).in("status", ["pending", "processing", "manual_review", "needs_more_information"]),
      supabase.from("courses").select("*", { count: "exact", head: true }).eq("trader_id", traderId),
      supabase.from("student_applications").select("id,status,submitted_at,profile:profiles!student_user_id(full_name,email)").eq("trader_id", traderId).order("submitted_at", { ascending: false }).limit(5),
      supabase
        .from("announcements")
        .select("id,title,body,status,is_pinned,access_scope,published_at,updated_at")
        .eq("trader_id", traderId)
        .order("is_pinned", { ascending: false })
        .order("updated_at", { ascending: false }),
      // MB-124: active groups for the access-scope selector, excluding the
      // auto-created 'all_students' system group (same filter as MB-121).
      supabase
        .from("student_groups")
        .select("id,name,color")
        .eq("trader_id", traderId)
        .eq("is_active", true)
        .is("system_key", null)
        .order("name"),
      supabase
        .from("content_access_grants")
        .select("entity_id, group_id")
        .eq("trader_id", traderId)
        .eq("entity_type", "announcement"),
      coursesEnabled
        ? loadAcademyProgressPulse(supabase, traderId)
        : Promise.resolve(null),
    ]);

    stats = {
      students: students.count ?? 0,
      verified: verified.count ?? 0,
      pending: pending.count ?? 0,
      courses: courses.count ?? 0,
    };
    recent = (applications.data ?? []).map((application) => ({
      ...application,
      profile: Array.isArray(application.profile)
        ? application.profile[0] ?? null
        : application.profile,
    })) as typeof recent;

    const grantsByAnnouncement = new Map<string, string[]>();
    (grantRows.data ?? []).forEach((g) => {
      if (!g.group_id) return;
      const existing = grantsByAnnouncement.get(g.entity_id) ?? [];
      grantsByAnnouncement.set(g.entity_id, [...existing, g.group_id]);
    });
    announcements = (announcementRows.data ?? []).map((row) => ({
      ...row,
      groupIds: grantsByAnnouncement.get(row.id) ?? [],
    })) as typeof announcements;
    groups = groupRows.data ?? [];
    pulse = pulseResult;
  }

  return (
    <DashboardShell
      description="Monitor student access and keep your academy moving."
      title="Overview"
      userLabel={displayName}
      traderId={traderId ?? undefined}
      portalName={portalName}
      portalSlug={portalSlug}
    >
      <section className={styles.metrics}>
        <MetricCard icon={Users} label="Total students" note="All applications" value={stats.students} />
        <MetricCard icon={CheckCircle2} label="Verified" note="Content access enabled" value={stats.verified} />
        <MetricCard icon={Clock3} label="Needs attention" note="Pending or manual review" value={stats.pending} />
        <MetricCard icon={BookOpen} label="Courses" note="Draft and published" value={stats.courses} />
      </section>

      {projectsToMark > 0 ? (
        <Link className={styles.projectsToMark} href="/dashboard/projects">
          <FolderKanban size={20} />
          <span>
            <strong>
              {projectsToMark} student project{projectsToMark === 1 ? "" : "s"} to mark
            </strong>
            <small>Submitted for marking or asking for help</small>
          </span>
          <em>Open →</em>
        </Link>
      ) : null}

      {workspace &&
      academyChartsEnabled(workspace.studentPortalFeatures) &&
      academyChartConfig(workspace.portal.slug) &&
      supabase &&
      traderId ? (
        <ChartSignalCards
          href="/dashboard/charts"
          signals={await loadLatestChartSignals(supabase, traderId)}
        />
      ) : null}

      {pulse ? (
        <section className={styles.pulse}>
          <div className={styles.pulseHeader}>
            <div>
              <h2>Academy progress</h2>
              <p>{pulse.insights[0]}</p>
            </div>
            <Link href="/dashboard/progress">Open pulse</Link>
          </div>
          <div className={styles.pulseGrid}>
            <Link href="/dashboard/progress?bucket=ahead">
              <span>Ahead</span>
              <strong>{pulse.counts.ahead}</strong>
            </Link>
            <Link href="/dashboard/progress?bucket=on_track">
              <span>On track</span>
              <strong>{pulse.counts.on_track}</strong>
            </Link>
            <Link href="/dashboard/progress?bucket=stuck">
              <span>Stuck</span>
              <strong>{pulse.counts.stuck}</strong>
            </Link>
            <Link href="/dashboard/progress?bucket=not_started">
              <span>Not started</span>
              <strong>{pulse.counts.not_started}</strong>
            </Link>
          </div>
        </section>
      ) : null}

      {portalName ? <PwaInstallCard academyName={portalName} /> : null}

      <section className={styles.contentGrid}>
        <article className={`card ${styles.panel}`}>
          <div className={styles.panelHeader}>
            <div>
              <h2>Recent applications</h2>
              <p>Latest students requesting portal access.</p>
            </div>
            <Link href="/dashboard/students">View all</Link>
          </div>
          {recent.length ? (
            <div className={styles.list}>
              {recent.map((application) => (
                <div className={styles.row} key={application.id}>
                  <div className={styles.avatar}>
                    {(application.profile?.full_name || "S").slice(0, 1).toUpperCase()}
                  </div>
                  <div>
                    <strong>{application.profile?.full_name || "Student"}</strong>
                    <span>{application.profile?.email}</span>
                  </div>
                  <span className="status">{application.status.replace("_", " ")}</span>
                </div>
              ))}
            </div>
          ) : (
            <div className={styles.empty}>
              <Users size={25} />
              <strong>No student applications yet</strong>
              <p>Applications will appear here when students register through your portal.</p>
            </div>
          )}
        </article>

        <article className={`card ${styles.panel}`}>
          <div className={styles.panelHeader}>
            <div>
              <h2>Launch checklist</h2>
              <p>Complete the essentials before sharing your portal.</p>
            </div>
          </div>
          <div className={styles.checklist}>
            <Link href="/dashboard/branding"><span>1</span><div><strong>Customize portal branding</strong><p>Add your identity and call to action.</p></div></Link>
            <Link href="/dashboard/brokers"><span>2</span><div><strong>Connect a broker</strong><p>Configure a partner account securely.</p></div></Link>
            <Link href="/dashboard/courses"><span>3</span><div><strong>Publish your first course</strong><p>Give verified students something valuable.</p></div></Link>
          </div>
        </article>
      </section>

      <DashboardAnnouncementsPanel groups={groups} initialAnnouncements={announcements} />
    </DashboardShell>
  );
}
