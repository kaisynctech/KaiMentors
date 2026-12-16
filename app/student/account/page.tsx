import { redirect } from "next/navigation";
import { OwnerEmailChangeForm } from "@/components/owner-email-change-form";
import { StudentPlanCard } from "@/components/student-plan-card";
import { StudentProfileForm } from "@/components/student-profile-form";
import { brokerAccountShortLabel } from "@/lib/broker-label";
import { loadPaymentProofWaiting } from "@/lib/payment-proof-server";
import { getAcademyPlans } from "@/lib/academy-plans-server";
import { findPlan } from "@/lib/academy-plans";
import { StudentShell } from "@/components/student-shell";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";

export const dynamic = "force-dynamic";

const STATUS_LABELS: Record<string, string> = {
  verified: "Verified",
  pending: "Waiting for verification",
  processing: "Being checked",
  manual_review: "With your mentor for review",
  needs_more_information: "Your mentor needs more information",
  rejected: "Not approved",
};

/** Student's own account: their profile for this academy, and their email. */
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
  const { application, portal, hasModuleAccess, isAcademyStaff, activeSubscription } = ctx;
  const isSubscriptionPortal = portal.access_model === "subscription";
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";

  // Staff previewing the academy have no application of their own.
  const admin = createAdminClient();
  const { data: profile } =
    !isAcademyStaff && admin
      ? await admin
          .from("student_applications")
          .select(
            "id,status,full_name,phone_number,country,province,trading_level,years_trading,trading_challenge,notifications_opt_in,trading_account_number,broker_account_identifier,created_at,verified_at",
          )
          .eq("id", application.id)
          .eq("student_user_id", user.id)
          .eq("trader_id", application.trader_id)
          .maybeSingle()
      : { data: null };
  const paymentProofWaiting =
    isSubscriptionPortal && !isAcademyStaff && admin
      ? await loadPaymentProofWaiting(admin, {
          applicationId: application.id,
          traderId: application.trader_id,
          userId: user.id,
          portalId: application.portal_id,
        })
      : null;
  // Name the academy's own broker, not always XM.
  const { data: guideRows } = isSubscriptionPortal
    ? { data: null }
    : await supabase.rpc("get_student_broker_guide", { p_portal_id: application.portal_id });
  const brokerNames = (
    (Array.isArray(guideRows) ? guideRows : guideRows ? [guideRows] : []) as { broker_name: string | null }[]
  ).map((guide) => guide.broker_name);
  const accountLabel = brokerAccountShortLabel(brokerNames);
  const academyPlans = isSubscriptionPortal
    ? await getAcademyPlans(admin ?? supabase, application.portal_id, { includeArchived: Boolean(admin) })
    : [];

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
      <div style={{ padding: "36px 40px 60px", maxWidth: 760 }}>
        <p className="eyebrow">{portal.portal_name}</p>
        <h1 style={{ fontSize: 30, letterSpacing: "-0.04em", margin: "4px 0 8px" }}>
          My account
        </h1>
        <p style={{ color: "var(--muted, #667085)", margin: "0 0 24px" }}>
          Your details for {portal.portal_name}. Keep them up to date so your
          mentor can reach you.
        </p>
        {isSubscriptionPortal && !isAcademyStaff ? (
          <StudentPlanCard
            paymentProofWaiting={paymentProofWaiting}
            plans={academyPlans}
            plansHref={`${academy.basePath}${academy.querySuffix}`}
            portalId={application.portal_id}
            subscription={activeSubscription}
          />
        ) : null}
        {profile ? (
          <StudentProfileForm
            facts={{
              academyName: portal.portal_name,
              email: user.email ?? "",
              hideXmId: isSubscriptionPortal,
              accountLabel,
              joinedAt: profile.created_at,
              statusLabel: isSubscriptionPortal
                ? activeSubscription
                  ? `${findPlan(academyPlans, activeSubscription.plan_id)?.label ?? activeSubscription.plan_id} plan`
                  : "No plan yet"
                : STATUS_LABELS[profile.status] ?? profile.status,
              verifiedAt: profile.verified_at,
              xmId:
                (profile.trading_account_number ?? profile.broker_account_identifier ?? "")
                  .replace(/^#+/, "")
                  .trim() || null,
            }}
            initial={{
              applicationId: profile.id,
              country: profile.country ?? "",
              fullName: profile.full_name ?? displayName,
              notificationsOptIn: profile.notifications_opt_in === true,
              phoneNumber: profile.phone_number ?? "",
              province: profile.province ?? "",
              tradingChallenge: profile.trading_challenge ?? "",
              tradingLevel: profile.trading_level ?? "",
              yearsTrading: profile.years_trading ?? "",
            }}
          />
        ) : null}
        <div style={{ marginTop: 20 }}>
          <p style={{ color: "var(--muted, #667085)", margin: "0 0 12px" }}>
            Change the email you sign in with. We send a code to your current
            email and one to the new email, and you enter both. Your courses, progress and
            verification details stay on this account.
          </p>
          <OwnerEmailChangeForm currentEmail={user.email ?? ""} />
        </div>
      </div>
    </StudentShell>
  );
}
