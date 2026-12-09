import { redirect } from "next/navigation";
import { OwnerEmailChangeForm } from "@/components/owner-email-change-form";
import { StudentShell } from "@/components/student-shell";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";

export const dynamic = "force-dynamic";

/** Student's own account: change the email they sign in with. */
export default async function StudentAccountPage({
  searchParams,
}: {
  searchParams?: Promise<{ portal?: string }>;
}) {
  const query = await searchParams;
  const academy = await getStudentAcademyContext(query?.portal);
  const supabase = await createClient();
  if (!supabase) redirect(getStudentLoginHref(academy));
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(getStudentLoginHref(academy));

  const ctx = await loadStudentSessionContext(supabase, user.id, academy);
  if (!ctx) redirect(academy.joinAcademyPath);
  const { application, portal, hasModuleAccess } = ctx;
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";

  return (
    <StudentShell
      academyName={portal.portal_name}
      basePath={academy.basePath}
      displayName={displayName}
      hasModuleAccess={hasModuleAccess}
      logoPath={portal.logo_path}
      portalSlug={portal.slug}
      querySuffix={academy.querySuffix}
      traderId={application.trader_id}
    >
      <div style={{ padding: "36px 40px 60px", maxWidth: 620 }}>
        <p className="eyebrow">{portal.portal_name}</p>
        <h1 style={{ fontSize: 30, letterSpacing: "-0.04em", margin: "4px 0 8px" }}>
          My account
        </h1>
        <p style={{ color: "var(--muted, #667085)", margin: "0 0 24px" }}>
          Change the email you sign in with. We send a code to your current
          email and one to the new email, and you enter both. Your XM ID,
          courses and progress stay on this account.
        </p>
        <OwnerEmailChangeForm currentEmail={user.email ?? ""} />
      </div>
    </StudentShell>
  );
}
