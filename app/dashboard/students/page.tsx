import { CheckCircle2, Clock3, UserRoundX, Users } from "lucide-react";
import Link from "next/link";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAcademyPlans } from "@/lib/academy-plans-server";
import { redirect } from "next/navigation";
import { DashboardShell } from "@/components/dashboard-shell";
import { MetricCard } from "@/components/metric-card";
import { StudentReviewList } from "@/components/student-review-list";
import type {
  VerificationMethod,
  VerificationStatus,
} from "@/lib/database.types";
import {
  pictureAwaitingStatuses,
  studentTabStatuses,
  type StudentApplicationRow,
  type StudentTab,
} from "@/lib/students";
import { getMentorWorkspace } from "@/lib/workspace";
import { XM_ADAPTER_KEY } from "@/lib/broker-verify-copy";
import styles from "./students.module.css";

const validTabs = new Set<StudentTab>([
  "all",
  "pending",
  "pictures",
  "needs_information",
  "verified",
  "rejected",
]);
const validMethods = new Set<VerificationMethod>([
  "api",
  "manual_review",
  "screenshot_upload",
]);
const validPageSizes = new Set([25, 50, 100]);

interface QueueRecord {
  application_id: string;
  application_status: VerificationStatus;
  status_reason: string | null;
  submitted_at: string;
  reviewed_at: string | null;
  review_version: number;
  phone_number: string;
  trading_account_number: string | null;
  platform_account_number: string | null;
  screenshot_path: string | null;
  student_name: string;
  student_email: string | null;
  profile_phone: string | null;
  broker_id: string | null;
  broker_name: string | null;
  verification_method: VerificationMethod | null;
  trading_level: string | null;
  broker_verified: boolean;
  broker_account_identifier: string | null;
  total_count: number;
}

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

// A student's picture is either the one sent with the application
// (screenshot_path) or a later upload from the student portal
// (verification_screenshot_path).
const HAS_PROOF_FILTER =
  "screenshot_path.not.is.null,verification_screenshot_path.not.is.null";

function postgrestSearchNeedle(raw: string) {
  return raw.replace(/[%_,()]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120);
}

export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const requestedTab = firstValue(query.tab) as StudentTab | undefined;
  const tab =
    requestedTab && validTabs.has(requestedTab) ? requestedTab : "all";
  const search = firstValue(query.search)?.trim().slice(0, 120) ?? "";
  const brokerId = firstValue(query.broker) ?? "";
  const requestedMethod = firstValue(query.method) as
    | VerificationMethod
    | undefined;
  const method =
    requestedMethod && validMethods.has(requestedMethod)
      ? requestedMethod
      : "";
  const requestedPage = Number(firstValue(query.page));
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
  const requestedPageSize = Number(firstValue(query.pageSize));
  const pageSize = validPageSizes.has(requestedPageSize)
    ? requestedPageSize
    : 25;

  const workspace = await getMentorWorkspace();
  if (!workspace) redirect("/login");
  const { supabase, traderId, displayName, portal } = workspace;
  const isSubscriptionAcademy = workspace.accessModel === "subscription";
  const statuses =
    tab === "all" ? null : studentTabStatuses[tab as Exclude<StudentTab, "all">];
  // The queue RPC can't filter on proof, so the pictures tab reads the
  // table directly (same academy scoping, same row shape).
  const proofOnly = tab === "pictures";

  const [
    total,
    verified,
    pending,
    picturesToCheck,
    needsInformation,
    rejected,
    connectionResult,
    queueResult,
  ] = await Promise.all([
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId),
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .eq("status", "verified"),
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .in("status", ["pending", "processing", "manual_review"]),
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .in("status", pictureAwaitingStatuses)
      .or(HAS_PROOF_FILTER),
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .eq("status", "needs_more_information"),
    supabase
      .from("student_applications")
      .select("*", { count: "exact", head: true })
      .eq("trader_id", traderId)
      .eq("status", "rejected"),
    supabase
      .from("trader_broker_accounts")
      .select(
        "id,broker_id,verification_method,is_active,broker:brokers(name,adapter_key,is_active)",
      )
      .eq("trader_id", traderId)
      .order("created_at"),
    proofOnly
      ? Promise.resolve({ data: null, error: null })
      : supabase.rpc("get_student_applications_page", {
      target_trader_id: traderId,
      target_statuses: statuses,
      target_search: search || null,
      target_broker_id: brokerId || null,
      target_verification_method: method || null,
      target_limit: pageSize,
      target_offset: (page - 1) * pageSize,
    }),
  ]);

  let queue = (queueResult.data ?? []) as QueueRecord[];
  let queueCount = Number(queue[0]?.total_count ?? 0);
  let isFallback = false;

  // Keep the page usable before the local migration is applied remotely.
  if (queueResult.error || proofOnly) {
    isFallback = Boolean(queueResult.error);
    let fallback = supabase
      .from("student_applications")
      .select(
        "id,status,status_reason,submitted_at,reviewed_at,review_version,phone_number,trading_account_number,platform_account_number,broker_account_identifier,screenshot_path,broker_verified,full_name,profile:profiles!student_user_id(full_name,email,phone),connection:trader_broker_accounts(broker_id,verification_method,broker:brokers(name))",
        { count: "exact" },
      )
      .eq("trader_id", traderId);

    if (statuses) fallback = fallback.in("status", statuses);
    if (proofOnly) fallback = fallback.or(HAS_PROOF_FILTER);
    if (method) {
      fallback = fallback.eq("connection.verification_method", method);
    }
    if (brokerId) fallback = fallback.eq("connection.broker_id", brokerId);
    if (search) {
      // full_name and broker_account_identifier are direct columns on
      // student_applications so they can go into the .or() string. email and
      // profile full_name live on profiles, which PostgREST's .or() can't
      // reference — resolved via a separate pre-query. profiles has no
      // trader_id column, so the pre-query is unscoped by trader; the outer
      // .eq("trader_id", traderId) discards other-trader matches. Capped at
      // 200 rows, well within PostgREST's .in() limits.
      const needle = postgrestSearchNeedle(search);
      const { data: profileMatches } = needle
        ? await supabase
            .from("profiles")
            .select("id")
            .or(`email.ilike.%${needle}%,full_name.ilike.%${needle}%`)
            .limit(200)
        : { data: [] as Array<{ id: string }> };
      const profileMatchIds = (profileMatches ?? []).map((p) => p.id);

      fallback = fallback.or(
        `full_name.ilike.%${needle}%,phone_number.ilike.%${needle}%,trading_account_number.ilike.%${needle}%,platform_account_number.ilike.%${needle}%,broker_account_identifier.ilike.%${needle}%${
          profileMatchIds.length > 0
            ? `,student_user_id.in.(${profileMatchIds.join(",")})`
            : ""
        }`,
      );
    }

    const result = await fallback
      .order("submitted_at", { ascending: false })
      .range((page - 1) * pageSize, page * pageSize - 1);

    queueCount = result.count ?? 0;
    queue = (result.data ?? []).map((application) => {
      const profile = Array.isArray(application.profile)
        ? application.profile[0] ?? null
        : application.profile;
      const connection = Array.isArray(application.connection)
        ? application.connection[0] ?? null
        : application.connection;
      const broker = connection
        ? Array.isArray(connection.broker)
          ? connection.broker[0] ?? null
          : connection.broker
        : null;

      return {
        application_id: application.id,
        application_status: application.status as VerificationStatus,
        status_reason: application.status_reason,
        submitted_at: application.submitted_at,
        reviewed_at: application.reviewed_at,
        review_version: application.review_version ?? 0,
        phone_number: application.phone_number,
        trading_account_number: application.trading_account_number,
        platform_account_number: application.platform_account_number,
        screenshot_path: application.screenshot_path,
        // Mirrors the RPC's COALESCE(application.full_name, profile.full_name)
        // for parity between the two paths, now that full_name is selected.
        student_name: application.full_name ?? profile?.full_name ?? "Student",
        student_email: profile?.email ?? null,
        profile_phone: profile?.phone ?? null,
        broker_id: connection?.broker_id ?? null,
        broker_name: broker?.name ?? null,
        verification_method:
          (connection?.verification_method as VerificationMethod | null) ??
          null,
        trading_level: null,
        broker_verified: application.broker_verified ?? false,
        broker_account_identifier: application.broker_account_identifier,
        total_count: result.count ?? 0,
      };
    });
  }

  // Students can send proof two ways: the original application upload
  // (screenshot_path) or a later resubmission from the student portal
  // (verification_screenshot_path). The queue RPC only returns the first, so
  // look up the second for this page's rows, scoped to this academy.
  const pageIds = queue.map((application) => application.application_id);
  const resubmittedProof = new Set<string>();
  const subscriptions = new Map<
    string,
    { planId: string; status: string; periodEnd: string | null; createdAt: string }
  >();
  const paymentProofs = new Map<
    string,
    { planId: string | null; uploadedAt: string | null }
  >();
  const replies = new Map<
    string,
    { reply: string | null; replyAt: string | null; question: string | null }
  >();
  if (pageIds.length > 0) {
    const [{ data: proofRows }, { data: replyRows }] = await Promise.all([
      supabase
        .from("student_applications")
        .select("id")
        .eq("trader_id", traderId)
        .in("id", pageIds)
        .not("verification_screenshot_path", "is", null),
      // Students' typed answers to "Request information", this academy only.
      supabase
        .from("student_applications")
        .select("id,student_reply,student_reply_at,info_request")
        .eq("trader_id", traderId)
        .in("id", pageIds)
        .not("student_reply", "is", null),
    ]);
    for (const row of proofRows ?? []) resubmittedProof.add(row.id);
    {
      // Plans (any academy: XM academies can sell plans too) and, in
      // subscription academies, EFT proofs of payment. This page only.
      const [{ data: subscriptionRows }, { data: paymentRows }] = await Promise.all([
        supabase
          .from("student_subscriptions")
          .select("student_application_id,plan_id,status,current_period_end,created_at")
          .eq("trader_id", traderId)
          .in("student_application_id", pageIds)
          .order("created_at", { ascending: true }),
        isSubscriptionAcademy
          ? supabase
              .from("student_applications")
              .select("id,payment_proof_plan_id,payment_proof_at")
              .eq("trader_id", traderId)
              .in("id", pageIds)
              .not("payment_proof_path", "is", null)
          : Promise.resolve({ data: [] as Array<{ id: string; payment_proof_plan_id: string | null; payment_proof_at: string | null }> }),
      ]);
      const now = Date.now();
      for (const row of subscriptionRows ?? []) {
        if (!row.student_application_id) continue;
        const running =
          row.current_period_end && new Date(row.current_period_end).getTime() > now;
        const previous = subscriptions.get(row.student_application_id);
        const previousRunning =
          previous?.periodEnd && new Date(previous.periodEnd).getTime() > now;
        // Prefer a plan that is still running; otherwise the newest one.
        if (!previous || running || !previousRunning) {
          subscriptions.set(row.student_application_id, {
            planId: row.plan_id,
            status: row.status,
            periodEnd: row.current_period_end,
            createdAt: row.created_at,
          });
        }
      }
      for (const row of paymentRows ?? []) {
        paymentProofs.set(row.id, {
          planId: row.payment_proof_plan_id,
          uploadedAt: row.payment_proof_at,
        });
      }
    }
    for (const row of replyRows ?? []) {
      replies.set(row.id, {
        reply: row.student_reply,
        replyAt: row.student_reply_at,
        question: row.info_request,
      });
    }
  }

  const applications: StudentApplicationRow[] = queue.map((application) => ({
    id: application.application_id,
    status: application.application_status,
    statusReason: application.status_reason,
    submittedAt: application.submitted_at,
    reviewedAt: application.reviewed_at,
    reviewVersion: application.review_version,
    phoneNumber: application.phone_number,
    tradingAccountNumber: application.trading_account_number,
    brokerAccountIdentifier: application.broker_account_identifier,
    platformAccountNumber: application.platform_account_number,
    hasProof:
      Boolean(application.screenshot_path) ||
      resubmittedProof.has(application.application_id),
    studentReply: replies.get(application.application_id)?.reply ?? null,
    studentReplyAt: replies.get(application.application_id)?.replyAt ?? null,
    infoRequest: replies.get(application.application_id)?.question ?? null,
    subscription: subscriptions.get(application.application_id) ?? null,
    paymentProof: paymentProofs.get(application.application_id) ?? null,
    studentName: application.student_name,
    studentEmail: application.student_email,
    profilePhone: application.profile_phone,
    brokerId: application.broker_id,
    brokerName: application.broker_name,
    verificationMethod: application.verification_method,
    tradingLevel: application.trading_level ?? null,
    brokerVerified: application.broker_verified,
  }));

  const brokers = (connectionResult.data ?? []).map((connection) => {
    const broker = Array.isArray(connection.broker)
      ? connection.broker[0] ?? null
      : connection.broker;
    return {
      id: connection.broker_id,
      name: broker?.name ?? "Broker",
    };
  });
  // Students are checked against XM automatically only with a live XM
  // connection; every other academy checks them by hand.
  const hasXmConnection = (connectionResult.data ?? []).some((connection) => {
    const broker = Array.isArray(connection.broker)
      ? connection.broker[0] ?? null
      : connection.broker;
    return (
      connection.verification_method === "api" &&
      connection.is_active !== false &&
      broker?.adapter_key === XM_ADAPTER_KEY &&
      broker?.is_active !== false
    );
  });
  const academyPlans = await getAcademyPlans(createAdminClient() ?? supabase, portal.id, { includeArchived: true });
  const academyMode: "xm" | "manual" | "subscription" = isSubscriptionAcademy
    ? "subscription"
    : hasXmConnection
      ? "xm"
      : "manual";
  const uniqueBrokers = Array.from(
    new Map(brokers.map((broker) => [broker.id, broker])).values(),
  );

  const counts = {
    total: total.count ?? 0,
    verified: verified.count ?? 0,
    pending: pending.count ?? 0,
    picturesToCheck: picturesToCheck.count ?? 0,
    needsInformation: needsInformation.count ?? 0,
    rejected: rejected.count ?? 0,
  };

  // Subscription academies count plans instead of verification states.
  let planCounts: { onPlan: number; proofsToCheck: number } | null = null;
  if (isSubscriptionAcademy) {
    const nowIso = new Date().toISOString();
    const [{ data: runningPlans }, { data: proofRows }, { data: allPlans }] = await Promise.all([
      supabase
        .from("student_subscriptions")
        .select("student_application_id")
        .eq("trader_id", traderId)
        .in("status", ["active", "cancelled", "payment_failed"])
        .gt("current_period_end", nowIso),
      supabase
        .from("student_applications")
        .select("id,payment_proof_at")
        .eq("trader_id", traderId)
        .not("payment_proof_at", "is", null),
      supabase
        .from("student_subscriptions")
        .select("student_application_id,created_at")
        .eq("trader_id", traderId)
        .neq("status", "pending"),
    ]);
    const latestPlan = new Map<string, number>();
    for (const row of allPlans ?? []) {
      if (!row.student_application_id) continue;
      const at = new Date(row.created_at).getTime();
      latestPlan.set(row.student_application_id, Math.max(at, latestPlan.get(row.student_application_id) ?? 0));
    }
    planCounts = {
      onPlan: new Set((runningPlans ?? []).map((row) => row.student_application_id)).size,
      proofsToCheck: (proofRows ?? []).filter(
        (row) =>
          new Date(row.payment_proof_at as string).getTime() > (latestPlan.get(row.id) ?? 0),
      ).length,
    };
  }

  return (
    <DashboardShell
      activePath="/dashboard/students"
      description={
        isSubscriptionAcademy
          ? "See your students' plans, check proofs of payment, and switch plans on."
          : "Review broker evidence and control access to your private academy."
      }
      title="Students"
      userLabel={displayName}
      traderId={traderId}
      portalName={portal.portal_name}
      portalSlug={portal.slug}
    >
      {planCounts ? (
      <section className={styles.metrics}>
        <MetricCard
          icon={Users}
          label="Total students"
          note="Everyone who joined"
          value={counts.total}
        />
        <MetricCard
          icon={CheckCircle2}
          label="On a plan"
          note="Paid and active"
          value={planCounts.onPlan}
        />
        <MetricCard
          icon={Clock3}
          label="Proofs to check"
          note="Proof of payment sent"
          value={planCounts.proofsToCheck}
        />
        <MetricCard
          icon={UserRoundX}
          label="No plan"
          note="Not paying yet"
          value={Math.max(counts.total - planCounts.onPlan, 0)}
        />
      </section>
      ) : (
      <section className={styles.metrics}>
        <MetricCard
          icon={Users}
          label="Total students"
          note="All applications"
          value={counts.total}
        />
        <MetricCard
          icon={CheckCircle2}
          label="Verified students"
          note="Access enabled"
          value={counts.verified}
        />
        <MetricCard
          icon={Clock3}
          label="Pending students"
          note="Awaiting review"
          value={counts.pending}
        />
        <MetricCard
          icon={UserRoundX}
          label="Rejected students"
          note="Access denied"
          value={counts.rejected}
        />
      </section>
      )}
      {uniqueBrokers.some((broker) => /\bxm\b/i.test(broker.name)) ? (
        <p style={{ margin: "0 0 18px" }}>
          <Link href="/dashboard/students/xm-activity">
            XM activity: balances and trading from your XM reports →
          </Link>
        </p>
      ) : null}
      <StudentReviewList
        academyMode={academyMode}
        applications={applications}
        brokers={uniqueBrokers}
        counts={counts}
        filters={{
          brokerId,
          method,
          page,
          pageSize,
          search,
          tab,
        }}
        isFallback={isFallback}
        plans={academyPlans}
        totalCount={queueCount}
      />
    </DashboardShell>
  );
}
