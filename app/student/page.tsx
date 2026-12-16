import {
  AlertCircle,
  Award,
  BookOpen,
  CalendarCheck,
  CheckCircle2,
  Clock3,
  ExternalLink,
  MessageSquare,
  TrendingUp,
  Video,
} from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { PwaInstallCard } from "@/components/pwa-install-card";
import { SignalAlertsPrompt } from "@/components/signal-alerts-prompt";
import { BrokerGuideCard } from "@/components/broker-guide-card";
import { DiscordLinkCard } from "@/components/discord-link-card";
import { StudentXmAccountsCard } from "@/components/student-xm-accounts-card";
import { MySubscriptionCard } from "@/components/my-subscription-card";
import { StudentShell } from "@/components/student-shell";
import { SubscriptionPaywall } from "@/components/subscription-paywall";
import { VerifyAccountForm } from "@/components/verify-account-form";
import { academyChartConfig, academyChartsEnabled } from "@/lib/academy-charts";
import { ChartSignalCards } from "@/components/chart-signal-cards";
import { loadLatestChartSignals, type ChartSignalPost } from "@/lib/chart-signal-feed";
import { loadTodaySignal } from "@/lib/community-server";
import { loadStudentSessionContext } from "@/lib/student-access-server";
import { isOpenWithOptionalBrokerVerify } from "@/lib/student-access";
import { isPortalFeatureEnabled } from "@/lib/portal-features";
import { loadPaymentProofWaiting } from "@/lib/payment-proof-server";
import { getAcademyPlans } from "@/lib/academy-plans-server";
import { getPayoutAccount } from "@/lib/academy-payouts-server";
import { brokerLabel } from "@/lib/broker-label";
import { findPlan } from "@/lib/academy-plans";
import { formatWatchPosition } from "@/lib/courses";
import {
  affiliateMismatchMessage,
  duplicateBrokerIdMessage,
  duplicateBrokerIdTitle,
  isAffiliateMismatchReason,
  isDuplicateBrokerIdReason,
  isXmBrokerName,
  mentorNoteForStudent,
} from "@/lib/broker-verify-copy";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getStudentAcademyContext, getStudentLoginHref } from "@/lib/student-routing";
import { discordConfig, discordNotice, SHARESWORLDWIDE_SLUG } from "@/lib/discord";
import { VerificationReplyForm } from "@/components/verification-reply-form";
import { STUDENT_REPLIED_REASON } from "@/lib/students";
import styles from "./student.module.css";

export const dynamic = "force-dynamic";

interface StudentPageProps {
  searchParams?: Promise<{ portal?: string; subscribed?: string; cancelled?: string; payment_failed?: string; discord?: string }>;
}

export default async function StudentPage({ searchParams }: StudentPageProps) {
  const query = await searchParams;
  const academy = await getStudentAcademyContext(query?.portal);
  const { basePath, querySuffix, joinAcademyPath } = academy;
  const justSubscribed = query?.subscribed === "1";
  const justCancelledCheckout = query?.cancelled === "1";
  const paymentFailed = query?.payment_failed === "1";

  const supabase = await createClient();
  if (!supabase) redirect(getStudentLoginHref(academy));

  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect(getStudentLoginHref(academy));

  if (academy.traderId) {
    const { data: isStaff } = await supabase.rpc("is_trader_member", {
      target_trader_id: academy.traderId,
    });
    if (isStaff) redirect("/dashboard");
  }

  const ctx = await loadStudentSessionContext(supabase, user.id, academy);
  if (!ctx) redirect(joinAcademyPath);

  const {
    application,
    portal,
    hasModuleAccess,
    showBrokerVerification,
    policy,
    activeSubscription,
  } = ctx;
  const academyName = portal.portal_name;
  const displayName = ctx.fullName?.trim() || user.email?.split("@")[0] || "Student";
  const status = application.status;
  const isSubscriptionPortal = portal.access_model === "subscription";
  const featuresOn = {
    courses: isPortalFeatureEnabled(academy.studentPortalFeatures, "courses", academy.accessModel),
    bookings: isPortalFeatureEnabled(academy.studentPortalFeatures, "bookings", academy.accessModel),
    liveClasses: isPortalFeatureEnabled(academy.studentPortalFeatures, "live_classes", academy.accessModel),
    messages: isPortalFeatureEnabled(academy.studentPortalFeatures, "messages", academy.accessModel),
    broker: isPortalFeatureEnabled(academy.studentPortalFeatures, "broker", academy.accessModel),
    referrals: isPortalFeatureEnabled(academy.studentPortalFeatures, "referrals", academy.accessModel),
    projects: isPortalFeatureEnabled(academy.studentPortalFeatures, "projects", academy.accessModel),
  };
  const referralsHref =
    basePath === "/academy"
      ? "/referrals"
      : `/portal/${portal.slug}/referrals`;

  // Fetch broker guides via SECURITY DEFINER RPC — now returns all active connections
  const { data: guideRows } = await supabase.rpc("get_student_broker_guide", {
    p_portal_id: application.portal_id,
  });
  const brokerGuides = (Array.isArray(guideRows) ? guideRows : guideRows ? [guideRows] : []) as import("@/lib/database.types").StudentBrokerGuide[];

  // Dashboard data — only for verified students
  let lessonProgress: Array<{
    course_id: string;
    lesson_id: string;
    is_started: boolean;
    is_completed: boolean;
    position_seconds: number | null;
    last_activity_at: string | null;
    lesson: { title: string; module_id: string | null } | null;
    course: { title: string; cover_path: string | null } | null;
  }> = [];
  let nextLiveClass: {
    id: string;
    title: string;
    description: string | null;
    starts_at: string;
    ends_at: string | null;
    join_url: string;
  } | null = null;
  let announcements: Array<{
    id: string;
    title: string;
    body: string;
    is_pinned: boolean;
    published_at: string | null;
  }> = [];
  let courseCount = 0;
  let certificateCount = 0;
  let approvedProjectCount = 0;
  let nextSession: {
    id: string;
    starts_at: string;
    ends_at: string | null;
    status: string;
    session_type: { name: string; duration_minutes: number } | null;
  } | null = null;
  let todaySignal: Awaited<ReturnType<typeof loadTodaySignal>> = null;
  const chartsOn =
    academyChartsEnabled(academy.studentPortalFeatures) &&
    Boolean(academyChartConfig(portal.slug));
  let chartSignals: ChartSignalPost[] = [];

  if (hasModuleAccess) {
    const now = new Date().toISOString();
    const [
      progressResult,
      liveResult,
      announcementsResult,
      coursesResult,
      sessionResult,
      signalResult,
      certificatesResult,
    ] = await Promise.all([
        supabase
          .from("lesson_progress")
          .select(
            "course_id,lesson_id,is_started,is_completed,position_seconds,last_activity_at,lesson:lessons(title,module_id),course:courses(title,cover_path)",
          )
          .eq("trader_id", application.trader_id)
          .eq("student_user_id", user.id)
          .order("last_activity_at", { ascending: false })
          .limit(10),
        supabase
          .from("live_classes")
          .select("id,title,description,starts_at,ends_at,join_url")
          .eq("trader_id", application.trader_id)
          .eq("status", "published")
          .gte("starts_at", now)
          .order("starts_at")
          .limit(1)
          .maybeSingle(),
        supabase
          .from("announcements")
          .select("id,title,body,is_pinned,published_at")
          .eq("trader_id", application.trader_id)
          .eq("status", "published")
          .order("is_pinned", { ascending: false })
          .order("published_at", { ascending: false })
          .limit(3),
        supabase
          .from("courses")
          .select("id", { count: "exact", head: true })
          .eq("trader_id", application.trader_id)
          .eq("status", "published"),
        supabase
          .from("bookings")
          .select(
            "id,starts_at,ends_at,status,session_type:booking_session_types!session_type_id(name,duration_minutes)",
          )
          .eq("student_user_id", user.id)
          .eq("trader_id", application.trader_id)
          .in("status", ["confirmed", "pending"])
          .gte("starts_at", now)
          .order("starts_at")
          .limit(1)
          .maybeSingle(),
        loadTodaySignal(supabase, application.trader_id),
        supabase
          .from("student_certificates")
          .select("id", { count: "exact", head: true })
          .eq("trader_id", application.trader_id)
          .eq("student_user_id", user.id),
      ]);

    lessonProgress = (progressResult.data ?? []) as unknown as typeof lessonProgress;
    nextLiveClass = liveResult.data as {
      id: string;
      title: string;
      description: string | null;
      starts_at: string;
      ends_at: string | null;
      join_url: string;
    } | null;
    announcements = announcementsResult.data ?? [];
    courseCount = coursesResult.count ?? 0;
    nextSession = sessionResult.data as {
      id: string;
      starts_at: string;
      ends_at: string | null;
      status: string;
      session_type: { name: string; duration_minutes: number } | null;
    } | null;
    todaySignal = signalResult;
    certificateCount = certificatesResult.count ?? 0;
    if (featuresOn.projects) {
      // Recognition: how many of this student's projects their mentor approved.
      const { count } = await supabase
        .from("student_projects")
        .select("id", { count: "exact", head: true })
        .eq("trader_id", application.trader_id)
        .eq("student_user_id", user.id)
        .eq("review_status", "approved");
      approvedProjectCount = count ?? 0;
    }
    if (chartsOn) {
      chartSignals = await loadLatestChartSignals(supabase, application.trader_id);
    }
  }

  const continueLearning = lessonProgress.find(
    (p) => p.is_started && !p.is_completed,
  ) ?? null;
  const continueAt = formatWatchPosition(continueLearning?.position_seconds);

  const lessonsCompleted = lessonProgress.filter((p) => p.is_completed).length;

  // Signed URL for continue-learning thumbnail
  let continueThumbnailUrl: string | null = null;
  if (continueLearning?.course?.cover_path) {
    const admin = createAdminClient();
    if (admin) {
      const { data: signed } = await admin.storage
        .from("course-content")
        .createSignedUrl(continueLearning.course.cover_path, 300);
      continueThumbnailUrl = signed?.signedUrl ?? null;
    }
  }

  const isXmAcademy = brokerGuides.some((guide) => isXmBrokerName(guide.broker_name));
  const isAffiliateMismatch = isAffiliateMismatchReason(application.status_reason);
  const isDuplicateBrokerId = isDuplicateBrokerIdReason(application.status_reason);
  const savedAccountNumber = (
    application.trading_account_number ??
    application.broker_account_identifier ??
    ""
  ).trim();
  // Picture from the join form (screenshot_path) or sent later, and the
  // student's typed reply to a "more information" request.
  const extrasAdmin = createAdminClient();
  const { data: extras } =
    extrasAdmin && !ctx.isAcademyStaff
      ? await extrasAdmin
          .from("student_applications")
          .select("screenshot_path,student_reply")
          .eq("id", application.id)
          .eq("student_user_id", user.id)
          .maybeSingle()
      : { data: null };
  // Subscription academies: an EFT proof of payment the mentor has not acted on.
  const paymentProofWaiting =
    isSubscriptionPortal && extrasAdmin && !ctx.isAcademyStaff
      ? await loadPaymentProofWaiting(extrasAdmin, {
          applicationId: application.id,
          traderId: application.trader_id,
          userId: user.id,
          portalId: application.portal_id,
        })
      : null;
  // Verification academies can let students who aren't verified subscribe instead.
  const offersPlans = !isSubscriptionPortal && portal.offer_subscriptions && !ctx.isAcademyStaff;
  const sellsPlans = isSubscriptionPortal || offersPlans;
  // The academy's plans, archived ones too so a student on an old plan still sees its name.
  const academyPlans = sellsPlans
    ? await getAcademyPlans(extrasAdmin ?? supabase, application.portal_id, { includeArchived: Boolean(extrasAdmin) })
    : [];
  const [payoutAccount, earlierPlans] =
    sellsPlans && extrasAdmin && !ctx.isAcademyStaff
      ? await Promise.all([
          getPayoutAccount(extrasAdmin, application.trader_id),
          extrasAdmin
            .from("student_subscriptions")
            .select("id", { count: "exact", head: true })
            .eq("student_user_id", user.id)
            .eq("portal_id", application.portal_id)
            .neq("status", "pending")
            .then((result) => result.count ?? 0),
        ])
      : [null, 1];
  const planBroker = offersPlans && extrasAdmin
    ? brokerLabel(
        (
          (
            await extrasAdmin
              .from("trader_broker_accounts")
              .select("broker:brokers(name)")
              .eq("trader_id", application.trader_id)
              .eq("is_active", true)
          ).data ?? []
        ).map((row) => {
          const broker = Array.isArray(row.broker) ? row.broker[0] : row.broker;
          return (broker as { name?: string } | null)?.name;
        }),
      )
    : null;
  const cardPaymentsOn =
    payoutAccount?.mode === "platform" || payoutAccount?.verification_status === "verified";
  // One free trial per student per academy, before they have ever had a plan.
  const trialAvailable = earlierPlans === 0 && cardPaymentsOn;
  const hasPictureWithMentor = Boolean(
    application.verification_screenshot_path || extras?.screenshot_path,
  );
  const studentReplied = application.status_reason === STUDENT_REPLIED_REASON;
  const studentReply = (extras?.student_reply as string | null | undefined) ?? null;
  const shouldAutoVerify =
    savedAccountNumber.length >= 3 &&
    showBrokerVerification &&
    !isAffiliateMismatch &&
    !isDuplicateBrokerId &&
    (status === "pending" || status === "manual_review");
  const awaitingXmId =
    showBrokerVerification &&
    !isAffiliateMismatch &&
    savedAccountNumber.length < 3;

  // Status display
  const statusConfig = {
    pending: {
      icon: <Clock3 size={22} />,
      iconClass: styles.statusIconPending,
      title: isDuplicateBrokerId
        ? duplicateBrokerIdTitle(isXmAcademy)
        : isAffiliateMismatch
        ? isXmAcademy
          ? "This XM ID is not under this academy."
          : "This account is not under this academy."
        : studentReplied
          ? "Your reply is with your mentor."
        : awaitingXmId && hasPictureWithMentor
          ? "Your mentor is checking your picture."
        : awaitingXmId
          ? "You're not verified yet."
          : isXmAcademy
            ? "We're checking your XM ID."
            : "We're checking your trading account.",
      body: isDuplicateBrokerId
        ? duplicateBrokerIdMessage(isXmAcademy)
        : isAffiliateMismatch
        ? affiliateMismatchMessage(isXmAcademy)
        : studentReplied
          ? `${studentReply ? `You wrote: "${studentReply}" ` : ""}Your mentor will read it and get back to you here.`
        : awaitingXmId && hasPictureWithMentor
          ? `You sent a picture of your account. Your mentor will check it and approve your access. If you have your ${isXmAcademy ? "XM ID" : "account number"}, you can also enter it below to be verified automatically.`
        : awaitingXmId
          ? isXmAcademy
            ? "Enter your XM client ID below. We check it automatically — your mentor does not review it."
            : "Enter your trading account number below. We check it automatically — your mentor does not review it."
          : "This usually completes within a few minutes.",
    },
    processing: {
      icon: <Clock3 size={22} />,
      iconClass: styles.statusIconPending,
      title: "We're checking your verification details.",
      body: "This usually completes within a few minutes.",
    },
    manual_review: {
      icon: <AlertCircle size={22} />,
      iconClass: styles.statusIconInfo,
      title: "Your mentor is reviewing your details.",
      body:
        mentorNoteForStudent(application.status_reason) ??
        "Your mentor will check your details and approve your access.",
    },
    needs_more_information: {
      icon: <AlertCircle size={22} />,
      iconClass: styles.statusIconInfo,
      title: "Your mentor needs more information.",
      body: mentorNoteForStudent(application.status_reason)
        ? `Your mentor says: "${mentorNoteForStudent(application.status_reason)}" Type your answer below, or upload a picture that clearly shows your account ID.`
        : "Type your answer below, or upload a picture that clearly shows your account ID.",
    },
    rejected: {
      icon: <AlertCircle size={22} />,
      iconClass: styles.statusIconRejected,
      title: "Your application could not be approved.",
      body:
        mentorNoteForStudent(application.status_reason) ??
        "Please contact the academy for support.",
    },
    verified: {
      icon: <CheckCircle2 size={22} />,
      iconClass: styles.statusIconVerified,
      title: "You have full academy access.",
      body: `Welcome to ${portal.portal_name}.`,
    },
    open_access: {
      icon: <CheckCircle2 size={22} />,
      iconClass: styles.statusIconVerified,
      title: `Welcome to ${portal.portal_name}.`,
      body: "Your courses are ready.",
    },
    processing_default: {
      icon: <Clock3 size={22} />,
      iconClass: styles.statusIconPending,
      title: "Your application is under review.",
      body: "We'll notify you once your access is ready.",
    },
  } as const;

  const statusDisplay =
    hasModuleAccess && status !== "verified"
      ? statusConfig.open_access
      : (statusConfig[status as keyof typeof statusConfig] ??
        statusConfig.processing_default);

  const { data: discordLink } = portal.slug === SHARESWORLDWIDE_SLUG
    ? await supabase
        .from("student_discord_links")
        .select("discord_username")
        .eq("trader_id", application.trader_id)
        .eq("student_user_id", user.id)
        .maybeSingle()
    : { data: null };
  const discordAccountName = discordLink?.discord_username ?? null;

  // Verified students of an XM academy can link their other XM accounts.
  const isBrokerVerified = status === "verified" || application.broker_verified === true;
  const { data: xmConnection } = isBrokerVerified
    ? await supabase
        .from("trader_broker_accounts")
        .select("id,broker:brokers!inner(adapter_key)")
        .eq("trader_id", application.trader_id)
        .eq("is_active", true)
        .ilike("broker.adapter_key", "xm%")
        .limit(1)
        .maybeSingle()
    : { data: null };
  const { data: extraXmAccounts } = xmConnection
    ? await supabase
        .from("student_xm_accounts")
        .select("account_id")
        .eq("trader_id", application.trader_id)
        .eq("student_user_id", user.id)
        .order("created_at")
    : { data: null };

  return (
    <StudentShell
      academyName={academyName}
      basePath={basePath}
      displayName={displayName}
      hasModuleAccess={hasModuleAccess}
      logoPath={portal.logo_path}
      portalSlug={portal.slug}
      primaryColor={portal.primary_color ?? undefined}
      querySuffix={querySuffix}
      traderId={application.trader_id}
    >
      <div className={styles.dashboard}>
        <div className={styles.pageHeader}>
          <p className="eyebrow">{portal?.portal_name ?? "Mentor academy"}</p>
          <h1>Dashboard</h1>
        </div>

        {featuresOn.referrals ? (
          <p className={styles.progressLabel}>
            <Link href={referralsHref}>Referral programme</Link>
            {" — earn 10% of every subscription payment from people who use your code."}
          </p>
        ) : null}

        {/* Status card — verification portals only; subscription portals show the
            paywall or the My Subscription card instead (see below). */}
        {!isSubscriptionPortal ? (
          <div className={styles.statusCard}>
            <div className={`${styles.statusIcon} ${statusDisplay.iconClass}`}>
              {statusDisplay.icon}
            </div>
            <div>
              <p className={styles.statusTitle}>{statusDisplay.title}</p>
              <p className={styles.statusBody}>{statusDisplay.body}</p>
            </div>
          </div>
        ) : null}

        {!isSubscriptionPortal && status === "needs_more_information" && !ctx.isAcademyStaff ? (
          <VerificationReplyForm applicationId={application.id} />
        ) : null}

        {portal.slug === SHARESWORLDWIDE_SLUG ? (
          <DiscordLinkCard
            accountName={discordAccountName}
            audience="student"
            configured={discordConfig().configured}
            connectHref={`/api/discord/connect?returnTo=${encodeURIComponent(`${basePath}${querySuffix}`)}`}
            notice={discordNotice(query?.discord)}
            serverName={null}
          />
        ) : null}

        {xmConnection ? (
          <StudentXmAccountsCard
            extraAccountIds={(extraXmAccounts ?? []).map((row) => row.account_id)}
            primaryAccountId={
              application.trading_account_number ?? application.broker_account_identifier ?? null
            }
            traderId={application.trader_id}
          />
        ) : null}

        {sellsPlans && hasModuleAccess && activeSubscription ? (
          <MySubscriptionCard
            amountCents={activeSubscription.amount_cents}
            currentPeriodEnd={activeSubscription.current_period_end}
            interval={activeSubscription.billing_interval === "year" ? "year" : "month"}
            planId={activeSubscription.plan_id}
            planLabel={findPlan(academyPlans, activeSubscription.plan_id)?.label ?? null}
            portalSlug={portal.slug}
            provider={activeSubscription.provider}
            status={activeSubscription.status}
          />
        ) : null}

        {isSubscriptionPortal && !hasModuleAccess ? (
          <SubscriptionPaywall
            paymentProofWaiting={paymentProofWaiting}
            portalId={application.portal_id}
            justCancelled={justCancelledCheckout}
            justSubscribed={justSubscribed}
            paymentFailed={paymentFailed}
            plans={academyPlans}
            portalSlug={portal.slug}
            trialAvailable={trialAvailable}
          />
        ) : null}

        {offersPlans && !hasModuleAccess && cardPaymentsOn && academyPlans.some((plan) => plan.active) ? (
          <SubscriptionPaywall
            intro={
              planBroker
                ? `Get full access to ${academyName} with a plan. If you verify with ${planBroker} later, your access is free.`
                : `Get full access to ${academyName} with a plan instead of waiting for approval.`
            }
            justCancelled={justCancelledCheckout}
            justSubscribed={justSubscribed}
            paymentFailed={paymentFailed}
            plans={academyPlans}
            portalSlug={portal.slug}
            title={planBroker ? `Not with ${planBroker}? Subscribe instead` : "Subscribe for instant access"}
            trialAvailable={trialAvailable}
          />
        ) : null}

        {/* Verified dashboard sections */}
        {hasModuleAccess ? (
          <>
            <PwaInstallCard academyName={academyName} />
            {featuresOn.messages ? (
              <SignalAlertsPrompt traderId={application.trader_id} />
            ) : null}

            {/* Stat cards */}
            <div className={styles.statsRow}>
              {featuresOn.courses ? (
                <div className={styles.statCard}>
                  <p className={styles.statValue}>{courseCount}</p>
                  <p className={styles.statLabel}>Courses available</p>
                </div>
              ) : null}
              {featuresOn.courses ? (
                <div className={styles.statCard}>
                  <p className={styles.statValue}>{lessonsCompleted}</p>
                  <p className={styles.statLabel}>Lessons completed</p>
                </div>
              ) : null}
              <div className={styles.statCard}>
                <p className={styles.statValue}>{announcements.length}</p>
                <p className={styles.statLabel}>Announcements</p>
              </div>
              {featuresOn.courses ? (
                <Link
                  className={styles.statCard}
                  href={`${basePath}/courses${querySuffix}`}
                  style={{ textDecoration: "none", color: "inherit" }}
                >
                  <p className={styles.statValue}>
                    <Award size={16} style={{ verticalAlign: "-2px", marginRight: 4 }} />
                    {certificateCount}
                  </p>
                  <p className={styles.statLabel}>Certificates</p>
                </Link>
              ) : null}
              {featuresOn.projects ? (
                <Link
                  className={styles.statCard}
                  href={`${basePath}/projects${querySuffix}`}
                  style={{ textDecoration: "none", color: "inherit" }}
                >
                  <p className={styles.statValue}>
                    <span aria-hidden="true" style={{ marginRight: 4 }}>🏅</span>
                    {approvedProjectCount}
                  </p>
                  <p className={styles.statLabel}>Approved projects</p>
                </Link>
              ) : null}
            </div>

            {/* Quick actions */}
            {featuresOn.bookings || featuresOn.messages || featuresOn.liveClasses ? (
            <div className={styles.quickActions}>
              {featuresOn.bookings ? (
              <Link
                className={styles.quickAction}
                href={`${basePath}/bookings${querySuffix}`}
              >
                <CalendarCheck size={20} />
                <span>Book a session</span>
              </Link>
              ) : null}
              {featuresOn.messages ? (
              <Link
                className={styles.quickAction}
                href={`${basePath}/messages${querySuffix}`}
              >
                <MessageSquare size={20} />
                <span>Messages</span>
              </Link>
              ) : null}
              {featuresOn.liveClasses ? (
              <Link
                className={styles.quickAction}
                href={`${basePath}/live-classes${querySuffix}`}
              >
                <Video size={20} />
                <span>Live classes</span>
              </Link>
              ) : null}
            </div>
            ) : null}

            {/* Continue learning */}
            {featuresOn.courses && continueLearning ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Continue learning</h2>
                  <Link
                    className={styles.sectionLink}
                    href={`${basePath}/courses${querySuffix}`}
                  >
                    All courses →
                  </Link>
                </div>
                <Link
                  className={styles.continueCard}
                  href={`${basePath}/courses/${continueLearning.course_id}/lessons/${continueLearning.lesson_id}${querySuffix}`}
                >
                  <div className={styles.continueThumbnail}>
                    {continueThumbnailUrl ? (
                      <Image
                        alt=""
                        fill
                        sizes="80px"
                        src={continueThumbnailUrl}
                        unoptimized
                      />
                    ) : (
                      <BookOpen size={24} />
                    )}
                  </div>
                  <div className={styles.continueBody}>
                    <p className={styles.continueCourseName}>
                      {continueLearning.course?.title ?? "Course"}
                    </p>
                    <p className={styles.continueLessonTitle}>
                      {(continueLearning.lesson as { title?: string } | null)?.title ??
                        "Continue learning"}
                    </p>
                    {continueAt ? (
                      <p className={styles.leftOff}>Left off at {continueAt}</p>
                    ) : null}
                    <div className={styles.progressBar}>
                      <div
                        className={styles.progressFill}
                        style={{ width: `${Math.min(100, (lessonsCompleted / Math.max(lessonProgress.length, 1)) * 100)}%` }}
                      />
                    </div>
                    <p className={styles.progressLabel}>
                      {lessonsCompleted} lesson{lessonsCompleted === 1 ? "" : "s"} completed
                    </p>
                  </div>
                </Link>
              </section>
            ) : null}

            {/* Upcoming session */}
            {featuresOn.bookings && nextSession ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Upcoming session</h2>
                  <Link
                    className={styles.sectionLink}
                    href={`${basePath}/bookings/sessions${querySuffix}`}
                  >
                    All sessions →
                  </Link>
                </div>
                <div className={styles.liveCard}>
                  <div className={styles.liveTimeBadge}>
                    <span className={styles.liveTimeDay}>
                      {new Date(nextSession.starts_at).toLocaleDateString(
                        undefined,
                        { weekday: "short" },
                      )}
                    </span>
                    <span className={styles.liveTimeHour}>
                      {new Date(nextSession.starts_at).toLocaleTimeString(
                        undefined,
                        { hour: "2-digit", minute: "2-digit", hour12: false },
                      )}
                    </span>
                  </div>
                  <div className={styles.liveBody}>
                    <p className={styles.liveTitle}>
                      {nextSession.session_type?.name ?? "Session"}
                    </p>
                    <p className={styles.liveMeta}>
                      {new Date(nextSession.starts_at).toLocaleDateString(
                        undefined,
                        { dateStyle: "long" },
                      )}
                      {nextSession.session_type?.duration_minutes
                        ? ` · ${nextSession.session_type.duration_minutes} min`
                        : ""}
                      {" · "}
                      <span
                        className={styles.sessionStatusBadge}
                        data-status={nextSession.status}
                      >
                        {nextSession.status}
                      </span>
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Next live class */}
            {featuresOn.liveClasses && nextLiveClass ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Next live class</h2>
                  <Link
                    className={styles.sectionLink}
                    href={`${basePath}/live-classes${querySuffix}`}
                  >
                    View all →
                  </Link>
                </div>
                <div className={styles.liveCard}>
                  <div className={styles.liveTimeBadge}>
                    <span className={styles.liveTimeDay}>
                      {new Date(nextLiveClass.starts_at).toLocaleDateString(
                        undefined,
                        { weekday: "short" },
                      )}
                    </span>
                    <span className={styles.liveTimeHour}>
                      {new Date(nextLiveClass.starts_at).toLocaleTimeString(
                        undefined,
                        { hour: "2-digit", minute: "2-digit", hour12: false },
                      )}
                    </span>
                  </div>
                  <div className={styles.liveBody}>
                    <p className={styles.liveTitle}>{nextLiveClass.title}</p>
                    <p className={styles.liveMeta}>
                      {new Date(nextLiveClass.starts_at).toLocaleDateString(
                        undefined,
                        { dateStyle: "long" },
                      )}
                      {nextLiveClass.ends_at
                        ? ` · ends ${new Date(nextLiveClass.ends_at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", hour12: false })}`
                        : ""}
                    </p>
                  </div>
                  <a
                    className={styles.liveJoin}
                    href={nextLiveClass.join_url}
                    rel="noreferrer"
                    target="_blank"
                  >
                    <Video size={14} />
                    Join
                    <ExternalLink size={12} />
                  </a>
                </div>
              </section>
            ) : null}

            {chartsOn ? (
              <ChartSignalCards
                href={`${basePath}/charts${querySuffix}`}
                openDaily
                signals={chartSignals}
              />
            ) : null}

            {featuresOn.messages && todaySignal ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Signal for today</h2>
                  <Link
                    className={styles.sectionLink}
                    href={`${basePath}/messages${querySuffix}`}
                  >
                    Open in Messages →
                  </Link>
                </div>
                <div className={styles.signalCard}>
                  <div className={styles.signalIcon}>
                    <TrendingUp size={18} />
                  </div>
                  <div>
                    <p className={styles.signalTitle}>{todaySignal.title}</p>
                    <p className={styles.signalBody}>{todaySignal.body}</p>
                    <p className={styles.signalDate}>
                      Posted{" "}
                      {new Date(todaySignal.createdAt).toLocaleString(undefined, {
                        dateStyle: "medium",
                        timeStyle: "short",
                      })}
                    </p>
                  </div>
                </div>
              </section>
            ) : null}

            {/* Announcements */}
            {announcements.length > 0 ? (
              <section className={styles.section}>
                <div className={styles.sectionHead}>
                  <h2>Announcements</h2>
                </div>
                <div className={styles.announcementList}>
                  {announcements.map((a) => (
                    <div
                      className={`${styles.announcement} ${a.is_pinned ? styles.announcementPinned : ""}`}
                      key={a.id}
                    >
                      <p className={styles.announcementTitle}>{a.title}</p>
                      <p className={styles.announcementBody}>{a.body}</p>
                      {a.published_at ? (
                        <p className={styles.announcementDate}>
                          {new Date(a.published_at).toLocaleDateString(
                            undefined,
                            { dateStyle: "medium" },
                          )}
                        </p>
                      ) : null}
                    </div>
                  ))}
                </div>
              </section>
            ) : null}
          </>
        ) : null}

        {featuresOn.broker && showBrokerVerification && status !== "rejected" ? (
          <>
            {isOpenWithOptionalBrokerVerify(policy) ? (
              <p style={{ color: "var(--text-muted)", fontSize: "0.9rem", marginBottom: "0.75rem" }}>
                <strong>Optional:</strong> Verify with a partner broker to unlock partner benefits.
              </p>
            ) : null}
            <VerifyAccountForm
              autoSubmit={shouldAutoVerify}
              brokers={brokerGuides.map((g) => ({
                id: g.id,
                broker_name: g.broker_name,
                verification_method: g.verification_method,
              }))}
              initialAccountNumber={isDuplicateBrokerId ? "" : savedAccountNumber}
              portalId={application.portal_id}
              studentHome={`${basePath}${querySuffix}`}
            />
          </>
        ) : null}

        {/* Broker guide — verification portals only, and only when the broker
            module is enabled for this academy. */}
        {featuresOn.broker && !isSubscriptionPortal ? (
          <BrokerGuideCard
            applicationStatus={status}
            currentScreenshotPath={application.verification_screenshot_path ?? null}
            guides={brokerGuides}
            portalId={application.portal_id}
            studentUserId={user.id}
            traderId={application.trader_id}
          />
        ) : null}
      </div>
    </StudentShell>
  );
}
