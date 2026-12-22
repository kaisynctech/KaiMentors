import { AcademyThemeStyle } from "@/components/academy-theme-style";
import { Suspense } from "react";
import type { Metadata } from "next";
import { DashboardSubscriptionGate } from "@/components/dashboard-subscription-gate";
import { PortalFeaturesProvider } from "@/components/portal-features-context";
import {
  getSubscriptionSummary,
  isAcademyActive,
  isSuperAdminUser,
} from "@/lib/entitlements";
import { platformFeeLive } from "@/lib/platform-billing";
import { getMentorWorkspace } from "@/lib/workspace";
import { portalTitle } from "@/lib/metadata";

export async function generateMetadata(): Promise<Metadata> {
  const workspace = await getMentorWorkspace();
  const name = workspace?.portal?.portal_name ?? "Dashboard";
  return portalTitle(name);
}

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const workspace = await getMentorWorkspace();
  if (!workspace) return <>{children}</>;

  const [active, summary, superAdmin] = await Promise.all([
    isAcademyActive(workspace.traderId),
    getSubscriptionSummary(workspace.traderId),
    isSuperAdminUser(),
  ]);

  const isActive = superAdmin || active;
  // Until the fee is live, mentors see no fee banner. A suspended academy still gets its notice.
  const visibleSummary = platformFeeLive() || !isActive ? summary : null;

  return (
    <>
      {/* On the platform address, mentors still see their academy's look. */}
      <AcademyThemeStyle traderId={workspace.traderId} />
      <PortalFeaturesProvider
        accessModel={workspace.accessModel}
        portalSlug={workspace.portal.slug}
        stored={workspace.studentPortalFeatures}
      >
        <Suspense fallback={<>{children}</>}>
          <DashboardSubscriptionGate
            isActive={isActive}
            summary={visibleSummary}
          >
            {children}
          </DashboardSubscriptionGate>
        </Suspense>
      </PortalFeaturesProvider>
    </>
  );
}
