import { redirect } from "next/navigation";
import { ContentGate } from "@/components/content-gate";
import { StudentShell } from "@/components/student-shell";
import { CommunityView } from "@/components/community-view";
import { loadCommunityFeed } from "@/lib/community-feed";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";
import styles from "./community.module.css";

export const dynamic = "force-dynamic";

export default async function StudentCommunityPage({
  searchParams,
}: {
  searchParams?: Promise<{ portal?: string }>;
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
            <p>Gallery highlights and daily trade posts from your mentor.</p>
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

  const { albums, items, tradePosts } = await loadCommunityFeed(supabase, traderId, user.id);

  return (
    <Shell>
      <div className={styles.page}>
        <div className={styles.header}>
          <p className="eyebrow">{portal.portal_name}</p>
          <h1>Community</h1>
          <p>Gallery highlights and daily trade posts from your mentor.</p>
        </div>
        <CommunityView
          albums={albums}
          items={items}
          tradePosts={tradePosts}
          traderId={traderId}
        />
      </div>
    </Shell>
  );
}
