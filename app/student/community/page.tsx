import { redirect } from "next/navigation";
import { ContentGate } from "@/components/content-gate";
import { StudentShell } from "@/components/student-shell";
import { CommunityView } from "@/components/community-view";
import { CommunityFeed } from "@/components/community-feed";
import { loadCommunityFeed } from "@/lib/community-feed";
import {
  loadCommunityModeration,
  loadCommunityPage,
  loadCommunitySettings,
  loadIsCommunityMuted,
} from "@/lib/community-posts";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";
import styles from "./community.module.css";

export const dynamic = "force-dynamic";

export default async function StudentCommunityPage({
  searchParams,
}: {
  searchParams?: Promise<{ portal?: string; post?: string }>;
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
      "community",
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
        <div className={styles.page}>
          <div className={styles.header}>
            <p className="eyebrow">{portal.portal_name}</p>
            <h1>Community</h1>
            <p>Share trades, wins and questions with your academy.</p>
          </div>
          <ContentGate
            accessModel={portal.access_model}
            applicationStatus={application.status}
            returnPath={`${basePath}${querySuffix}`}
          />
        </div>
      </Shell>
    );
  }

  const isMentor = ctx.isAcademyStaff;
  const [{ albums, items }, feed, settings, muted, moderation] = await Promise.all([
    loadCommunityFeed(supabase, traderId, user.id),
    loadCommunityPage(supabase, { traderId, viewerId: user.id, isMentor }),
    loadCommunitySettings(supabase, traderId),
    loadIsCommunityMuted(supabase, traderId, user.id),
    isMentor ? loadCommunityModeration(supabase, traderId) : Promise.resolve(undefined),
  ]);

  return (
    <Shell>
      <div className={styles.page}>
        <div className={styles.header}>
          <p className="eyebrow">{portal.portal_name}</p>
          <h1>Community</h1>
          <p>Share trades, wins and questions with your academy.</p>
        </div>
        <CommunityView
          albums={albums}
          items={items}
          feed={
            <CommunityFeed
              focusPostId={query?.post ?? null}
              initial={feed}
              moderation={moderation}
              settings={settings}
              traderId={traderId}
              viewer={{ userId: user.id, isMentor, muted }}
            />
          }
          initialTab={query?.post ? "feed" : undefined}
          traderId={traderId}
        />
      </div>
    </Shell>
  );
}
