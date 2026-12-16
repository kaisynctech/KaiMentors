"use client";

import {
  Check,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Filter,
  Loader2,
  MessageSquareMore,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import {
  type FormEvent,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { VerificationMethod } from "@/lib/database.types";
import {
  affiliateMismatchStatusLabel,
  isAffiliateMismatchReason,
  isXmBrokerName,
  reviewNoteLabel,
} from "@/lib/broker-verify-copy";
import { findPlan, planPriceLabel, type AcademyPlan } from "@/lib/academy-plans";
import {
  hasPaymentProofToCheck,
  hasStudentReplyToReview,
  isPictureAwaitingReview,
  STUDENT_REPLIED_LABEL,
  isVerifiedWithoutBrokerId,
  VERIFIED_NO_ACCOUNT_LABEL,
  VERIFIED_NO_XM_ID_LABEL,
  PICTURE_UPLOADED_LABEL,
  reviewableStatuses,
  statusLabels,
  studentBrokerAccountDisplay,
  studentTabStatuses,
  type ReviewAction,
  type StudentApplicationRow,
  type StudentCounts,
  type StudentTab,
} from "@/lib/students";
import styles from "./student-review-list.module.css";

type AcademyMode = "xm" | "manual" | "subscription";

interface StudentReviewListProps {
  /** xm: checked with XM; manual: checked by hand; subscription: paid plans. */
  academyMode?: AcademyMode;
  applications: StudentApplicationRow[];
  brokers: Array<{ id: string; name: string }>;
  counts: StudentCounts;
  filters: {
    tab: StudentTab;
    search: string;
    brokerId: string;
    method: VerificationMethod | "";
    page: number;
    pageSize: number;
  };
  totalCount: number;
  isFallback?: boolean;
  /** Subscription academies: the academy's plans, archived ones included for names. */
  plans?: AcademyPlan[];
}

type XmOutcome =
  | "under_academy"
  | "not_under_academy"
  | "already_used"
  | "no_id"
  | "unavailable"
  | "no_xm_connection";

interface XmCheck {
  outcome: XmOutcome;
  accountId: string | null;
  code: string | null;
  xmMatched: boolean | null;
  usedBy: { applicationId: string; name: string; email: string | null; status: string } | null;
}

interface ApproveAllPreview {
  toApprove: Array<{ applicationId: string; name: string; accountId: string | null }>;
  heldBack: Array<{ applicationId: string; name: string; accountId: string }>;
}

interface XmBulkRow {
  applicationId: string;
  name: string;
  statusBefore: string;
  check: XmCheck;
  approved: boolean;
}

function xmCheckSentence(check: XmCheck) {
  const id = check.accountId ? `XM ID ${check.accountId}` : "This ID";
  switch (check.outcome) {
    case "under_academy":
      return `${id} is under your academy on XM.`;
    case "not_under_academy":
      return `${id} is NOT under your academy on XM.`;
    case "already_used":
      return `${id} is already used by ${check.usedBy?.name ?? "another student"}${
        check.usedBy?.email ? ` (${check.usedBy.email})` : ""
      }, who is ${check.usedBy?.status === "verified" ? "verified" : `still ${check.usedBy?.status ?? "waiting"}`}.${
        check.xmMatched === true
          ? " XM says the ID is under your academy."
          : check.xmMatched === false
            ? " XM says the ID is not under your academy."
            : ""
      }`;
    case "no_id":
      return "No XM ID to check. Type one in first.";
    case "no_xm_connection":
      return "This academy has no XM connection to check against.";
    default:
      return `XM could not be reached just now${check.code ? ` (${check.code})` : ""}. Try again in a minute.`;
  }
}

interface ReviewDialogState {
  action: ReviewAction;
  applications: StudentApplicationRow[];
}

const tabs: Array<{ key: StudentTab; label: string }> = [
  { key: "all", label: "All students" },
  { key: "pending", label: "Pending review" },
  { key: "pictures", label: "Pictures to check" },
  { key: "needs_information", label: "Needs information" },
  { key: "verified", label: "Verified" },
  { key: "rejected", label: "Rejected" },
];

const levelTagLabels: Record<string, string> = {
  beginner: "Beginner",
  intermediate: "Intermediate",
  advanced: "Advanced",
  funded: "Funded Trader",
};

const levelTagColors: Record<string, string> = {
  beginner: "#1d4ed8",
  intermediate: "#b45309",
  advanced: "#15803d",
  funded: "#7e22ce",
};

const actionLabels: Record<ReviewAction, string> = {
  verified: "Approve",
  rejected: "Reject",
  needs_more_information: "Request information",
};

function formatMethod(method: VerificationMethod) {
  return method.replaceAll("_", " ");
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function planLabel(planId: string | null | undefined, plans: readonly AcademyPlan[]) {
  return planId ? findPlan(plans, planId)?.label ?? planId : "a plan";
}

/** Subscription academies: the status is the student's plan. */
function subscriptionPresentation(application: StudentApplicationRow, plans: readonly AcademyPlan[]) {
  if (hasPaymentProofToCheck(application)) {
    return {
      label: `Proof of payment to check – ${planLabel(application.paymentProof?.planId, plans)}`,
      className: styles.pictureUploaded,
    };
  }
  const plan = application.subscription;
  const running = plan?.periodEnd && new Date(plan.periodEnd).getTime() > Date.now();
  if (plan && running) {
    const until = formatDate(plan.periodEnd as string);
    return {
      label:
        plan.status === "active"
          ? `${planLabel(plan.planId, plans)} – active until ${until}`
          : `${planLabel(plan.planId, plans)} – ${plan.status === "cancelled" ? "cancelled" : "payment failed"}, access until ${until}`,
      className: plan.status === "active" ? styles.verified : styles.manual_review,
    };
  }
  if (plan) {
    return { label: `${planLabel(plan.planId, plans)} – ended`, className: styles.rejected };
  }
  return { label: "No plan yet", className: styles.pending };
}

function statusPresentation(
  application: StudentApplicationRow,
  mode: AcademyMode = "xm",
  plans: readonly AcademyPlan[] = [],
) {
  if (mode === "subscription") return subscriptionPresentation(application, plans);
  // XM academies: a student with access through a plan or free trial instead of XM.
  const plan = application.subscription;
  if (plan?.periodEnd && new Date(plan.periodEnd).getTime() > Date.now() && application.status === "verified") {
    return {
      label: `${planLabel(plan.planId, plans)} plan – until ${formatDate(plan.periodEnd)}`,
      className: plan.status === "active" ? styles.verified : styles.manual_review,
    };
  }
  if (hasStudentReplyToReview(application)) {
    return { label: STUDENT_REPLIED_LABEL, className: styles.pictureUploaded };
  }
  if (isPictureAwaitingReview(application)) {
    return { label: PICTURE_UPLOADED_LABEL, className: styles.pictureUploaded };
  }
  if (isVerifiedWithoutBrokerId(application)) {
    return {
      label: mode === "xm" ? VERIFIED_NO_XM_ID_LABEL : VERIFIED_NO_ACCOUNT_LABEL,
      className: styles.verifiedNoId,
    };
  }
  if (isAffiliateMismatchReason(application.statusReason)) {
    return {
      label: affiliateMismatchStatusLabel(isXmBrokerName(application.brokerName)),
      className: styles.affiliateMismatch,
    };
  }
  return {
    label: statusLabels[application.status],
    className: styles[application.status],
  };
}

function matchesTab(row: StudentApplicationRow, tab: StudentTab) {
  if (tab === "all") return true;
  if (tab === "pictures") return isPictureAwaitingReview(row);
  return studentTabStatuses[tab].includes(row.status);
}

export function StudentReviewList({
  academyMode = "xm",
  applications,
  brokers,
  counts,
  filters,
  totalCount,
  isFallback = false,
  plans = [],
}: StudentReviewListProps) {
  const router = useRouter();
  const pathname = usePathname();
  const [rows, setRows] = useState(applications);
  const [search, setSearch] = useState(filters.search);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detail, setDetail] = useState<StudentApplicationRow | null>(null);
  const [dialog, setDialog] = useState<ReviewDialogState | null>(null);
  const [reason, setReason] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState<StudentApplicationRow | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [proofLoading, setProofLoading] = useState(false);
  const [xmId, setXmId] = useState("");
  const [xmChecking, setXmChecking] = useState(false);
  const [xmResult, setXmResult] = useState<{ id: string; check: XmCheck } | null>(null);
  const [xmError, setXmError] = useState("");
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkRows, setBulkRows] = useState<XmBulkRow[]>([]);
  const [bulkTotal, setBulkTotal] = useState(0);
  const [bulkError, setBulkError] = useState("");
  const [closingId, setClosingId] = useState<string | null>(null);
  const [closedIds, setClosedIds] = useState<Set<string>>(new Set());
  const [proofPreview, setProofPreview] = useState<{
    id: string;
    url: string | null;
    failed: boolean;
  } | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const isSubscription = academyMode === "subscription";
  const [approveAllOpen, setApproveAllOpen] = useState(false);
  const [approveAllLoading, setApproveAllLoading] = useState(false);
  const [approveAllPreview, setApproveAllPreview] = useState<ApproveAllPreview | null>(null);
  const [approveAllDone, setApproveAllDone] = useState<number | null>(null);
  const [approveAllError, setApproveAllError] = useState("");
  const [paymentPreview, setPaymentPreview] = useState<{
    id: string;
    url: string | null;
    isPdf: boolean;
    failed: boolean;
  } | null>(null);
  const activeChoices = plans.filter((plan) => plan.active);
  const [activatePlan, setActivatePlan] = useState(activeChoices[0]?.id ?? "");
  const [activating, setActivating] = useState(false);
  const [activateError, setActivateError] = useState("");

  useEffect(() => {
    setRows(applications);
    setSelected(new Set());
  }, [applications]);

  useEffect(() => {
    setSearch(filters.search);
  }, [filters.search]);

  useEffect(() => {
    setXmId(detail ? studentBrokerAccountDisplay(detail) ?? "" : "");
    setXmResult(null);
    setXmError("");
  }, [detail?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Subscription academies: load the proof of payment and preselect its plan.
  useEffect(() => {
    setActivateError("");
    const paidPlan = detail?.paymentProof?.planId ?? detail?.subscription?.planId;
    if (paidPlan && activeChoices.some((plan) => plan.id === paidPlan)) {
      setActivatePlan(paidPlan);
    }
    if (academyMode !== "subscription" || !detail?.paymentProof) {
      setPaymentPreview(null);
      return;
    }
    const id = detail.id;
    let cancelled = false;
    setPaymentPreview({ id, url: null, isPdf: false, failed: false });
    fetch(`/api/students/${id}/proof?kind=payment`)
      .then((response) => response.json().then((payload) => ({ response, payload })))
      .then(({ response, payload }) => {
        if (cancelled) return;
        setPaymentPreview(
          response.ok && payload.url
            ? { id, url: payload.url, isPdf: Boolean(payload.isPdf), failed: false }
            : { id, url: null, isPdf: false, failed: true },
        );
      })
      .catch(() => {
        if (!cancelled) setPaymentPreview({ id, url: null, isPdf: false, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [academyMode, detail?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load the student's picture into the details box as soon as it opens.
  useEffect(() => {
    if (!detail?.hasProof) {
      setProofPreview(null);
      return;
    }
    const id = detail.id;
    let cancelled = false;
    setProofPreview({ id, url: null, failed: false });
    fetch(`/api/students/${id}/proof`)
      .then((response) => response.json().then((payload) => ({ response, payload })))
      .then(({ response, payload }) => {
        if (cancelled) return;
        setProofPreview(
          response.ok && payload.url
            ? { id, url: payload.url, failed: false }
            : { id, url: null, failed: true },
        );
      })
      .catch(() => {
        if (!cancelled) setProofPreview({ id, url: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [detail?.id, detail?.hasProof]);

  useEffect(() => {
    const next = search.trim();
    if (next === filters.search.trim()) return;
    const timeout = window.setTimeout(() => {
      navigate({ page: null, search: next || null });
    }, 350);
    return () => window.clearTimeout(timeout);
    // navigate reads the latest filters from this render; search is the trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    search,
    filters.search,
    filters.tab,
    filters.brokerId,
    filters.method,
    filters.pageSize,
  ]);

  const eligibleRows = useMemo(
    () => rows.filter((row) => reviewableStatuses.includes(row.status)),
    [rows],
  );
  const selectedRows = useMemo(
    () => rows.filter((row) => selected.has(row.id)),
    [rows, selected],
  );
  const pageCount = Math.max(1, Math.ceil(totalCount / filters.pageSize));
  const firstRow =
    totalCount === 0 ? 0 : (filters.page - 1) * filters.pageSize + 1;
  const lastRow = Math.min(filters.page * filters.pageSize, totalCount);

  function navigate(changes: Record<string, string | number | null>) {
    const params = new URLSearchParams();
    if (filters.tab !== "all") params.set("tab", filters.tab);
    if (filters.search) params.set("search", filters.search);
    if (filters.brokerId) params.set("broker", filters.brokerId);
    if (filters.method) params.set("method", filters.method);
    if (filters.page > 1) params.set("page", String(filters.page));
    if (filters.pageSize !== 25) {
      params.set("pageSize", String(filters.pageSize));
    }

    for (const [key, value] of Object.entries(changes)) {
      if (value === null || value === "" || value === 1) params.delete(key);
      else params.set(key, String(value));
    }

    const query = params.toString();
    router.push(query ? `${pathname}?${query}` : pathname);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    navigate({ page: null, search: search.trim() || null });
  }

  function toggleRow(row: StudentApplicationRow) {
    if (!reviewableStatuses.includes(row.status)) return;
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(row.id)) next.delete(row.id);
      else next.add(row.id);
      return next;
    });
  }

  function togglePage() {
    setSelected((current) => {
      const allSelected =
        eligibleRows.length > 0 &&
        eligibleRows.every((row) => current.has(row.id));
      if (allSelected) return new Set();
      return new Set(eligibleRows.map((row) => row.id));
    });
  }

  function openReview(
    action: ReviewAction,
    targetApplications: StudentApplicationRow[],
  ) {
    if (targetApplications.some((application) => application.status === action)) {
      setError("The selected students are already in that status.");
      return;
    }
    setReason("");
    setError("");
    setNotice("");
    setDialog({ action, applications: targetApplications });
  }

  async function submitReview() {
    if (!dialog) return;
    const normalizedReason = reason.trim();
    if (dialog.action !== "verified" && normalizedReason.length < 3) {
      setError("Add a review reason of at least 3 characters.");
      return;
    }

    setSubmitting(true);
    setError("");
    const response = await fetch("/api/students/review", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        applications: dialog.applications.map((application) => ({
          id: application.id,
          expectedVersion: application.reviewVersion,
        })),
        reason: dialog.action === "verified" ? null : normalizedReason,
        status: dialog.action,
      }),
    });
    const payload = await response.json();
    setSubmitting(false);

    if (!response.ok) {
      setError(payload.error ?? "The review could not be completed.");
      return;
    }

    const changedIds = new Set(
      dialog.applications.map((application) => application.id),
    );
    setRows((current) =>
      current
        .map((row) =>
          changedIds.has(row.id)
            ? {
                ...row,
                reviewVersion: row.reviewVersion + 1,
                status: dialog.action,
                statusReason:
                  dialog.action === "verified" ? null : normalizedReason,
              }
            : row,
        )
        .filter((row) => matchesTab(row, filters.tab)),
    );
    if (detail && changedIds.has(detail.id)) {
      setDetail({
        ...detail,
        reviewVersion: detail.reviewVersion + 1,
        status: dialog.action,
        statusReason:
          dialog.action === "verified" ? null : normalizedReason,
      });
    }
    setSelected(new Set());
    setDialog(null);
    const updated = `${dialog.applications.length} student${
      dialog.applications.length === 1 ? "" : "s"
    } updated successfully.`;
    const emailed = Number(payload.emailedCount ?? 0);
    setNotice(
      dialog.action === "needs_more_information"
        ? `${updated} ${
            emailed === dialog.applications.length
              ? "Your note was emailed to the student" +
                (emailed === 1 ? "" : "s") +
                " and shows on their academy page."
              : `Your note shows on their academy page. ${emailed} of ${dialog.applications.length} could be emailed.`
          }`
        : updated,
    );
    router.refresh();
  }

  async function handleDelete() {
    if (!deleteConfirm) return;
    setDeleting(true);
    setDeleteError("");
    try {
      const response = await fetch(`/api/students/${deleteConfirm.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        setDeleteError(body.error ?? "The student could not be deleted.");
        return;
      }
      setDeleteConfirm(null);
      router.refresh();
    } catch {
      setDeleteError("Something went wrong. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  async function openProof(application: StudentApplicationRow) {
    setProofLoading(true);
    setError("");
    const response = await fetch(`/api/students/${application.id}/proof`);
    const payload = await response.json();
    setProofLoading(false);
    if (!response.ok || !payload.url) {
      setError(payload.error ?? "The proof could not be opened.");
      return;
    }
    const link = document.createElement("a");
    link.href = payload.url;
    link.target = "_blank";
    link.rel = "noreferrer";
    link.click();
  }

  async function runXmCheck(approve: boolean) {
    if (!detail) return;
    setXmChecking(true);
    setXmError("");
    const response = await fetch(`/api/students/${detail.id}/xm-check`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ accountId: xmId.trim() || undefined, approve }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setXmChecking(false);
    if (!response?.ok || !payload.check) {
      setXmError(payload.error ?? "The XM check could not run. Try again.");
      return;
    }
    setXmResult({ id: detail.id, check: payload.check });
    if (approve) {
      if (payload.approved) {
        const verifiedRow = {
          ...detail,
          status: "verified" as const,
          statusReason: null,
          reviewVersion: detail.reviewVersion + 1,
          tradingAccountNumber: payload.check.accountId,
          brokerAccountIdentifier: payload.check.accountId,
        };
        setDetail(verifiedRow);
        setRows((current) =>
          current
            .map((row) => (row.id === detail.id ? verifiedRow : row))
            .filter((row) => matchesTab(row, filters.tab)),
        );
        setNotice(`${detail.studentName} was approved with XM ID ${payload.check.accountId}.`);
        router.refresh();
      } else if (payload.approveError) {
        setXmError(payload.approveError);
      }
    }
  }

  /** Reject a waiting extra account whose XM ID is verified on another account. */
  async function closeDuplicate(applicationId: string, name: string) {
    setClosingId(applicationId);
    setXmError("");
    setBulkError("");
    const response = await fetch(`/api/students/${applicationId}/close-duplicate`, {
      method: "POST",
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setClosingId(null);
    if (!response?.ok) {
      const message = payload.error ?? "The account could not be closed. Try again.";
      if (bulkOpen) setBulkError(message);
      else setXmError(message);
      return;
    }
    setClosedIds((current) => new Set(current).add(applicationId));
    setRows((current) =>
      current
        .map((row) =>
          row.id === applicationId
            ? { ...row, status: "rejected" as const, statusReason: payload.note ?? null, reviewVersion: row.reviewVersion + 1 }
            : row,
        )
        .filter((row) => matchesTab(row, filters.tab)),
    );
    if (detail?.id === applicationId) {
      setDetail({ ...detail, status: "rejected", statusReason: payload.note ?? null, reviewVersion: detail.reviewVersion + 1 });
    }
    setNotice(`${name}'s extra account was closed. ${payload.keptName ?? "Their verified account"} keeps the XM ID.`);
    router.refresh();
  }

  async function loadApproveAll(confirm: boolean) {
    setApproveAllOpen(true);
    setApproveAllLoading(true);
    setApproveAllError("");
    if (!confirm) {
      setApproveAllPreview(null);
      setApproveAllDone(null);
    }
    const response = await fetch("/api/students/approve-all", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ confirm }),
    }).catch(() => null);
    const payload: Partial<ApproveAllPreview> & {
      error?: string;
      approvedCount?: number;
    } = response ? await response.json().catch(() => ({})) : {};
    setApproveAllLoading(false);
    if (payload.toApprove && payload.heldBack) {
      setApproveAllPreview({ toApprove: payload.toApprove, heldBack: payload.heldBack });
    }
    if (!response?.ok) {
      setApproveAllError(payload.error ?? "Something went wrong. Try again.");
      if (confirm) router.refresh();
      return;
    }
    if (confirm) {
      setApproveAllDone(payload.approvedCount ?? 0);
      router.refresh();
    }
  }

  async function activateSubscription(application: StudentApplicationRow) {
    setActivating(true);
    setActivateError("");
    const response = await fetch(`/api/students/${application.id}/activate-subscription`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ planId: activatePlan }),
    }).catch(() => null);
    const payload = response ? await response.json().catch(() => ({})) : {};
    setActivating(false);
    if (!response?.ok || !payload.subscription) {
      setActivateError(payload.error ?? "The plan could not be switched on.");
      return;
    }
    const subscription = {
      ...payload.subscription,
      createdAt: new Date().toISOString(),
    };
    setRows((current) =>
      current.map((row) => (row.id === application.id ? { ...row, subscription } : row)),
    );
    setDetail((current) =>
      current && current.id === application.id ? { ...current, subscription } : current,
    );
    setNotice(
      `${application.studentName} is on ${planLabel(subscription.planId, plans)} until ${formatDate(subscription.periodEnd)}.`,
    );
    router.refresh();
  }

  async function runBulkCheck() {
    setBulkOpen(true);
    setBulkRunning(true);
    setBulkRows([]);
    setBulkError("");
    let offset: number | null = 0;
    while (offset !== null) {
      const response: Response | null = await fetch("/api/students/xm-check-all", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ offset }),
      }).catch(() => null);
      const payload: {
        error?: string;
        total?: number;
        results?: XmBulkRow[];
        nextOffset?: number | null;
      } = response ? await response.json().catch(() => ({})) : {};
      if (!response?.ok) {
        setBulkError(payload.error ?? "The check stopped. Run it again to continue.");
        break;
      }
      setBulkTotal(payload.total ?? 0);
      setBulkRows((current) => [...current, ...(payload.results ?? [])]);
      offset = payload.nextOffset ?? null;
    }
    setBulkRunning(false);
    router.refresh();
  }

  const bulkGroups = useMemo(() => {
    const waiting = (row: XmBulkRow) => row.statusBefore !== "verified";
    return [
      {
        key: "approved",
        title: "Approved now – XM confirms they are under your academy",
        rows: bulkRows.filter((row) => row.approved),
      },
      {
        key: "verified-not-under",
        title: "Verified, but XM says their ID is NOT under your academy",
        rows: bulkRows.filter(
          (row) => !waiting(row) && row.check.outcome === "not_under_academy",
        ),
      },
      {
        key: "verified-no-id",
        title: "Verified with no XM ID",
        rows: bulkRows.filter((row) => !waiting(row) && row.check.outcome === "no_id"),
      },
      {
        key: "used",
        title: "ID used by more than one student",
        rows: bulkRows.filter((row) => row.check.outcome === "already_used"),
      },
      {
        key: "waiting-not-under",
        title: "Waiting – ID is NOT under your academy",
        rows: bulkRows.filter(
          (row) => waiting(row) && row.check.outcome === "not_under_academy",
        ),
      },
      {
        key: "waiting-no-id",
        title: "Waiting – no XM ID yet",
        rows: bulkRows.filter((row) => waiting(row) && row.check.outcome === "no_id"),
      },
      {
        key: "unavailable",
        title: "Could not be checked – try again later",
        rows: bulkRows.filter(
          (row) => row.check.outcome === "unavailable" || row.check.outcome === "no_xm_connection",
        ),
      },
      {
        key: "ok",
        title: "Verified and confirmed under your academy",
        rows: bulkRows.filter(
          (row) => !row.approved && !waiting(row) && row.check.outcome === "under_academy",
        ),
      },
    ];
  }, [bulkRows]);

  const tabCount = (tab: StudentTab) => {
    if (tab === "all") return counts.total;
    if (tab === "pending") return counts.pending;
    if (tab === "pictures") return counts.picturesToCheck;
    if (tab === "needs_information") return counts.needsInformation;
    if (tab === "verified") return counts.verified;
    return counts.rejected;
  };

  return (
    <section className={styles.directory}>
      <div className={styles.directoryHeader}>
        <div>
          <p className={styles.eyebrow}>Student operations</p>
          <h2>Applications and access</h2>
          <p>
            {isSubscription
              ? "See each student's plan, check proofs of payment, and switch plans on."
              : "Review evidence, manage verification, and control academy access."}
          </p>
        </div>
        <div className={styles.headerActions}>
          {academyMode === "xm" ? (
            <button
              className={styles.bulkXmButton}
              disabled={bulkRunning}
              onClick={runBulkCheck}
              title="Check every student's XM ID against your academy"
              type="button"
            >
              {bulkRunning ? <Loader2 className={styles.spin} size={15} /> : <Check size={15} />}
              Check all students with XM
            </button>
          ) : null}
          {academyMode === "manual" ? (
            <button
              className={styles.bulkXmButton}
              disabled={approveAllLoading}
              onClick={() => loadApproveAll(false)}
              title="See every student waiting for review, then approve them together"
              type="button"
            >
              {approveAllLoading ? <Loader2 className={styles.spin} size={15} /> : <Check size={15} />}
              Approve all waiting students
            </button>
          ) : null}
          <span className={styles.resultCount}>{totalCount} results</span>
        </div>
      </div>

      {isFallback ? (
        <div className={styles.fallbackBanner} role="alert">
          ⚠ Search is running in limited mode — a database migration is
          pending. Name and email search may not return all results.
          Contact support if this persists.
        </div>
      ) : null}

      <nav aria-label="Student status" className={styles.tabs}>
        {tabs
          .filter(
            (tab) =>
              !isSubscription || (tab.key !== "pictures" && tab.key !== "needs_information"),
          )
          .map((tab) => (
          <button
            aria-current={filters.tab === tab.key ? "page" : undefined}
            className={filters.tab === tab.key ? styles.activeTab : ""}
            key={tab.key}
            onClick={() => navigate({ page: null, tab: tab.key })}
            type="button"
          >
            {tab.label}
            <span>{tabCount(tab.key)}</span>
          </button>
        ))}
      </nav>

      <div className={styles.toolbar}>
        <form className={styles.search} onSubmit={submitSearch}>
          <Search size={17} />
          <input
            aria-label="Search students"
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, email, phone, or account ID"
            type="search"
            value={search}
          />
          <button className={styles.searchSubmit} type="submit">
            Search
          </button>
        </form>
        <div className={styles.filters}>
          <Filter size={16} />
          {isSubscription ? null : (
          <>
          <select
            aria-label="Filter by broker"
            onChange={(event) =>
              navigate({ broker: event.target.value || null, page: null })
            }
            value={filters.brokerId}
          >
            <option value="">All brokers</option>
            {brokers.map((broker) => (
              <option key={broker.id} value={broker.id}>
                {broker.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by verification method"
            onChange={(event) =>
              navigate({ method: event.target.value || null, page: null })
            }
            value={filters.method}
          >
            <option value="">All methods</option>
            <option value="api">API</option>
            <option value="manual_review">Manual review</option>
            <option value="screenshot_upload">Screenshot upload</option>
          </select>
          </>
          )}
          <select
            aria-label="Rows per page"
            onChange={(event) =>
              navigate({ page: null, pageSize: event.target.value })
            }
            value={filters.pageSize}
          >
            <option value="25">25 rows</option>
            <option value="50">50 rows</option>
            <option value="100">100 rows</option>
          </select>
        </div>
      </div>

      {error ? <p className={styles.error}>{error}</p> : null}
      {notice ? (
        <p aria-live="polite" className={styles.notice}>
          {notice}
        </p>
      ) : null}

      {selectedRows.length ? (
        <div className={styles.bulkBar}>
          <strong>{selectedRows.length} selected</strong>
          <span>Actions apply only to eligible applications on this page.</span>
          <div>
            <button
              className={styles.bulkApprove}
              onClick={() => openReview("verified", selectedRows)}
              type="button"
            >
              <Check size={15} /> Approve
            </button>
            <button
              onClick={() => openReview("rejected", selectedRows)}
              type="button"
            >
              <X size={15} /> Reject
            </button>
            <button
              disabled={selectedRows.some(
                (row) => row.status === "needs_more_information",
              )}
              onClick={() =>
                openReview("needs_more_information", selectedRows)
              }
              title={
                selectedRows.some(
                  (row) => row.status === "needs_more_information",
                )
                  ? "One or more selected students already need information"
                  : undefined
              }
              type="button"
            >
              <MessageSquareMore size={15} /> Request information
            </button>
          </div>
        </div>
      ) : null}

      <div className={styles.tableFrame}>
        <table>
          <thead>
            <tr>
              <th className={styles.checkboxCell}>
                <input
                  aria-label="Select all eligible students on this page"
                  checked={
                    eligibleRows.length > 0 &&
                    eligibleRows.every((row) => selected.has(row.id))
                  }
                  onChange={togglePage}
                  type="checkbox"
                />
              </th>
              <th>Student</th>
              {isSubscription ? null : <th>Broker account</th>}
              {isSubscription ? null : <th>Verification</th>}
              <th>Status</th>
              <th>Submitted</th>
              <th className={styles.actionsHeading}>Actions</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((application) => {
              const reviewable = reviewableStatuses.includes(application.status);
              return (
                <tr key={application.id}>
                  <td className={styles.checkboxCell}>
                    <input
                      aria-label={`Select ${application.studentName}`}
                      checked={selected.has(application.id)}
                      disabled={!reviewable}
                      onChange={() => toggleRow(application)}
                      type="checkbox"
                    />
                  </td>
                  <td>
                    <div className={styles.studentCell}>
                      <span>
                        {application.studentName.slice(0, 1).toUpperCase()}
                      </span>
                      <div>
                        <div className={styles.studentNameRow}>
                          <strong>{application.studentName}</strong>
                          {application.brokerVerified ? (
                            <span
                              className={styles.brokerVerifiedTag}
                              title="Broker verified via API or mentor approval"
                            >
                              Broker verified
                            </span>
                          ) : null}
                          {application.tradingLevel && (
                            <span
                              className={styles.levelTag}
                              style={{ background: levelTagColors[application.tradingLevel] }}
                            >
                              {levelTagLabels[application.tradingLevel]}
                            </span>
                          )}
                        </div>
                        <small>
                          {application.studentEmail ?? "No email available"}
                        </small>
                      </div>
                    </div>
                  </td>
                  {isSubscription ? null : (
                  <td>
                    <div className={styles.stackedCell}>
                      <strong>{application.brokerName ?? "—"}</strong>
                      <small>
                        {studentBrokerAccountDisplay(application) ??
                          "No account number"}
                      </small>
                    </div>
                  </td>
                  )}
                  {isSubscription ? null : (
                  <td className={styles.capitalize}>
                    {application.verificationMethod ? formatMethod(application.verificationMethod) : "—"}
                  </td>
                  )}
                  <td>
                    <span
                      className={`${styles.status} ${statusPresentation(application, academyMode, plans).className}`}
                    >
                      {statusPresentation(application, academyMode, plans).label}
                    </span>
                  </td>
                  <td>{formatDate(application.submittedAt)}</td>
                  <td>
                    <div className={styles.rowActions}>
                      <button
                        aria-label={`View ${application.studentName}`}
                        onClick={() => {
                          setDetail(application);
                          setError("");
                        }}
                        title="View details"
                        type="button"
                      >
                        <Eye size={16} />
                      </button>
                      <button
                        aria-label={`Delete ${application.studentName}`}
                        className={styles.deleteIcon}
                        onClick={(e) => {
                          e.stopPropagation();
                          setDeleteConfirm(application);
                          setDeleteError("");
                        }}
                        title="Delete student"
                        type="button"
                      >
                        <Trash2 size={16} />
                      </button>
                      {reviewable ? (
                        <>
                          <button
                            aria-label={`Approve ${application.studentName}`}
                            className={styles.approveIcon}
                            onClick={() => openReview("verified", [application])}
                            title="Approve"
                            type="button"
                          >
                            <Check size={16} />
                          </button>
                          <button
                            aria-label={`Reject ${application.studentName}`}
                            className={styles.rejectIcon}
                            onClick={() => openReview("rejected", [application])}
                            title="Reject"
                            type="button"
                          >
                            <X size={16} />
                          </button>
                          {application.status !== "needs_more_information" ? (
                            <button
                              aria-label={`Request more information from ${application.studentName}`}
                              className={styles.infoIcon}
                              onClick={() =>
                                openReview("needs_more_information", [
                                  application,
                                ])
                              }
                              title="Request information"
                              type="button"
                            >
                              <MessageSquareMore size={16} />
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? (
          <div className={styles.empty}>
            <MessageSquareMore size={28} />
            <h3>No matching students</h3>
            <p>Change the active tab or filters to broaden the results.</p>
          </div>
        ) : null}
      </div>

      <div className={styles.pagination}>
        <span>
          Showing {firstRow}-{lastRow} of {totalCount}
        </span>
        <div>
          <button
            aria-label="Previous page"
            disabled={filters.page <= 1}
            onClick={() => navigate({ page: filters.page - 1 })}
            type="button"
          >
            <ChevronLeft size={17} />
          </button>
          <strong>
            Page {filters.page} of {pageCount}
          </strong>
          <button
            aria-label="Next page"
            disabled={filters.page >= pageCount}
            onClick={() => navigate({ page: filters.page + 1 })}
            type="button"
          >
            <ChevronRight size={17} />
          </button>
        </div>
      </div>

      {detail ? (
        <>
          <button
            aria-label="Close student details"
            className={styles.drawerOverlay}
            onClick={() => setDetail(null)}
            type="button"
          />
          <aside
            aria-label={`${detail.studentName} application details`}
            className={styles.drawer}
          >
            <div className={styles.drawerHeader}>
              <div>
                <p className={styles.eyebrow}>Student application</p>
                <h2>{detail.studentName}</h2>
                <p>{detail.studentEmail ?? "No email available"}</p>
              </div>
              <button
                aria-label="Close details"
                onClick={() => setDetail(null)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>
            <span
              className={`${styles.status} ${statusPresentation(detail, academyMode, plans).className}`}
            >
              {statusPresentation(detail, academyMode, plans).label}
            </span>
            <dl className={styles.detailGrid}>
              <div>
                <dt>Phone</dt>
                <dd>
                  {detail.phoneNumber ||
                    detail.profilePhone ||
                    "Not provided"}
                </dd>
              </div>
              {isSubscription ? null : (
              <>
              <div>
                <dt>Broker</dt>
                <dd>{detail.brokerName ?? "—"}</dd>
              </div>
              <div>
                <dt>Trading account</dt>
                <dd>
                  {studentBrokerAccountDisplay(detail) ?? "Not provided"}
                </dd>
              </div>
              <div>
                <dt>MT4 / MT5</dt>
                <dd>{detail.platformAccountNumber ?? "Not provided"}</dd>
              </div>
              <div>
                <dt>Verification method</dt>
                <dd className={styles.capitalize}>
                  {detail.verificationMethod ? formatMethod(detail.verificationMethod) : "—"}
                </dd>
              </div>
              </>
              )}
              <div>
                <dt>Submitted</dt>
                <dd>{formatDate(detail.submittedAt)}</dd>
              </div>
            </dl>
            {academyMode === "subscription" ? (
              <div className={styles.subscriptionBox}>
                <strong>Subscription</strong>
                <p>
                  {detail.subscription
                    ? `${planLabel(detail.subscription.planId, plans)} plan, ${detail.subscription.status}${
                        detail.subscription.periodEnd
                          ? `, paid until ${formatDate(detail.subscription.periodEnd)}`
                          : ""
                      }.`
                    : "This student is not on a plan yet."}
                </p>
                {detail.paymentProof ? (
                  <div className={styles.proofPreview}>
                    <strong>
                      Proof of payment for {planLabel(detail.paymentProof.planId, plans)}
                      {detail.paymentProof.uploadedAt
                        ? ` – sent ${formatDate(detail.paymentProof.uploadedAt)}`
                        : ""}
                    </strong>
                    {paymentPreview?.id === detail.id && paymentPreview.url ? (
                      paymentPreview.isPdf ? (
                        <a href={paymentPreview.url} rel="noreferrer" target="_blank">
                          <ExternalLink size={15} /> Open the PDF proof of payment
                        </a>
                      ) : (
                        <a
                          href={paymentPreview.url}
                          rel="noreferrer"
                          target="_blank"
                          title="Open full size"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            alt={`Proof of payment sent by ${detail.studentName}`}
                            src={paymentPreview.url}
                          />
                        </a>
                      )
                    ) : paymentPreview?.id === detail.id && paymentPreview.failed ? (
                      <p>The proof of payment could not be loaded.</p>
                    ) : (
                      <p>
                        <Loader2 className={styles.spin} size={16} /> Loading proof of payment…
                      </p>
                    )}
                  </div>
                ) : (
                  <p className={styles.mutedNote}>No proof of payment sent.</p>
                )}
                <div className={styles.xmCheckRow}>
                  <select
                    aria-label="Plan to switch on"
                    onChange={(event) => setActivatePlan(event.target.value)}
                    value={activatePlan}
                  >
                    {activeChoices.map((plan) => (
                      <option key={plan.id} value={plan.id}>
                        {plan.label} – {planPriceLabel(plan)}
                      </option>
                    ))}
                  </select>
                  <button
                    disabled={activating}
                    onClick={() => activateSubscription(detail)}
                    type="button"
                  >
                    {activating ? <Loader2 className={styles.spin} size={15} /> : <Check size={15} />}
                    Switch on for 1 month
                  </button>
                </div>
                {activateError ? <p className={styles.error}>{activateError}</p> : null}
              </div>
            ) : null}
            {academyMode === "xm" ? (
            <div className={styles.xmCheck}>
              <strong>Check XM ID</strong>
              <p>
                Type the ID from the student&apos;s picture (or keep the one
                they entered) to see if it is under your academy, and whether
                another student already uses it.
              </p>
              <div className={styles.xmCheckRow}>
                <input
                  aria-label="XM ID to check"
                  inputMode="numeric"
                  onChange={(event) => setXmId(event.target.value)}
                  placeholder="XM ID"
                  value={xmId}
                />
                <button
                  disabled={xmChecking || !xmId.trim()}
                  onClick={() => runXmCheck(false)}
                  type="button"
                >
                  {xmChecking ? <Loader2 className={styles.spin} size={15} /> : null}
                  Check with XM
                </button>
              </div>
              {xmResult?.id === detail.id ? (
                <p
                  className={
                    xmResult.check.outcome === "under_academy"
                      ? styles.xmGood
                      : styles.xmBad
                  }
                >
                  {xmCheckSentence(xmResult.check)}
                </p>
              ) : null}
              {xmError ? <p className={styles.error}>{xmError}</p> : null}
              {xmResult?.id === detail.id &&
              xmResult.check.outcome === "under_academy" &&
              reviewableStatuses.includes(detail.status) ? (
                <button
                  className={styles.primaryAction}
                  disabled={xmChecking}
                  onClick={() => runXmCheck(true)}
                  type="button"
                >
                  <Check size={16} /> Save XM ID {xmResult.check.accountId} and approve
                </button>
              ) : null}
              {xmResult?.id === detail.id &&
              xmResult.check.outcome === "already_used" &&
              xmResult.check.usedBy?.status === "verified" &&
              detail.status !== "verified" &&
              detail.status !== "rejected" &&
              !closedIds.has(detail.id) ? (
                <button
                  className={styles.closeDuplicate}
                  disabled={closingId === detail.id}
                  onClick={() => closeDuplicate(detail.id, detail.studentName)}
                  type="button"
                >
                  {closingId === detail.id ? <Loader2 className={styles.spin} size={15} /> : null}
                  Close this extra account ({xmResult.check.usedBy.name} keeps the ID)
                </button>
              ) : null}
            </div>
            ) : null}
            {detail.studentReply ? (
              <div className={styles.studentReply}>
                <strong>Student&apos;s reply</strong>
                {detail.infoRequest && !/^[A-Z0-9_]+$/.test(detail.infoRequest) ? (
                  <p className={styles.studentReplyQuestion}>You asked: {detail.infoRequest}</p>
                ) : null}
                <p>{detail.studentReply}</p>
                {detail.studentReplyAt ? (
                  <small>Sent {formatDate(detail.studentReplyAt)}</small>
                ) : null}
              </div>
            ) : null}
            {detail.statusReason ? (
              <div className={styles.reviewNote}>
                <strong>Latest review note</strong>
                <p>
                  {reviewNoteLabel(
                    detail.statusReason,
                    isXmBrokerName(detail.brokerName),
                  )}
                </p>
              </div>
            ) : null}
            {detail.hasProof ? (
              <div className={styles.proofPreview}>
                <strong>
                  {isPictureAwaitingReview(detail)
                    ? "Picture sent – check it before approving"
                    : "Picture sent"}
                </strong>
                {proofPreview?.id === detail.id && proofPreview.url ? (
                  <a
                    href={proofPreview.url}
                    rel="noreferrer"
                    target="_blank"
                    title="Open full size"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      alt={`Picture sent by ${detail.studentName}`}
                      src={proofPreview.url}
                    />
                  </a>
                ) : proofPreview?.id === detail.id && proofPreview.failed ? (
                  <p>The picture could not be loaded. Try Open proof.</p>
                ) : (
                  <p>
                    <Loader2 className={styles.spin} size={16} /> Loading picture…
                  </p>
                )}
              </div>
            ) : null}
            {isSubscription && !detail.hasProof ? null : (
            <div className={styles.proofBlock}>
              <div>
                <strong>Screenshot proof</strong>
                <p>
                  {detail.hasProof
                    ? "Click the picture or Open proof to see it full size. Links expire after five minutes."
                    : "This student has not sent a picture."}
                </p>
              </div>
              <button
                disabled={!detail.hasProof || proofLoading}
                onClick={() => openProof(detail)}
                type="button"
              >
                {proofLoading ? (
                  <Loader2 className={styles.spin} size={16} />
                ) : (
                  <ExternalLink size={16} />
                )}
                {detail.hasProof ? "Open proof" : "No proof supplied"}
              </button>
            </div>
            )}
            {reviewableStatuses.includes(detail.status) ? (
              <div className={styles.drawerActions}>
                <button
                  className={styles.primaryAction}
                  onClick={() => openReview("verified", [detail])}
                  type="button"
                >
                  <Check size={16} /> Approve student
                </button>
                <button
                  onClick={() => openReview("rejected", [detail])}
                  type="button"
                >
                  <X size={16} /> Reject
                </button>
                {detail.status !== "needs_more_information" ? (
                  <button
                    onClick={() =>
                      openReview("needs_more_information", [detail])
                    }
                    type="button"
                  >
                    <MessageSquareMore size={16} /> Request information
                  </button>
                ) : null}
              </div>
            ) : (
              <p className={styles.lockedNote}>
                This application is view-only in its current status.
              </p>
            )}
          </aside>
        </>
      ) : null}

      {dialog ? (
        <div
          aria-labelledby="review-dialog-title"
          aria-modal="true"
          className={styles.modalOverlay}
          role="dialog"
        >
          <div className={styles.modal}>
            <div className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>Confirm review action</p>
                <h2 id="review-dialog-title">
                  {actionLabels[dialog.action]}{" "}
                  {dialog.applications.length === 1
                    ? dialog.applications[0].studentName
                    : `${dialog.applications.length} students`}
                </h2>
              </div>
              <button
                aria-label="Close review dialog"
                disabled={submitting}
                onClick={() => setDialog(null)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>
            <p className={styles.modalCopy}>
              {dialog.action === "verified"
                ? "Approval grants access to protected academy course content."
                : "This reason is stored in the audit trail and on each selected application."}
            </p>
            {dialog.action !== "verified" ? (
              <label className={styles.reasonField}>
                Review reason
                <textarea
                  autoFocus
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder={
                    dialog.action === "rejected"
                      ? "Explain why the application is being rejected."
                      : "Explain what information the student must provide."
                  }
                  rows={4}
                  value={reason}
                />
                <span>{reason.length}/500</span>
              </label>
            ) : null}
            {error ? <p className={styles.error}>{error}</p> : null}
            <div className={styles.modalActions}>
              <button
                disabled={submitting}
                onClick={() => setDialog(null)}
                type="button"
              >
                Cancel
              </button>
              <button
                className={
                  dialog.action === "verified"
                    ? styles.confirmApprove
                    : styles.confirmDanger
                }
                disabled={submitting}
                onClick={submitReview}
                type="button"
              >
                {submitting ? (
                  <Loader2 className={styles.spin} size={16} />
                ) : null}
                Confirm {actionLabels[dialog.action].toLowerCase()}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {bulkOpen ? (
        <div
          aria-labelledby="xm-bulk-title"
          aria-modal="true"
          className={styles.modalOverlay}
          role="dialog"
        >
          <div className={`${styles.modal} ${styles.bulkModal}`}>
            <div className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>XM check</p>
                <h2 id="xm-bulk-title">All students</h2>
              </div>
              <button
                aria-label="Close XM check"
                disabled={bulkRunning}
                onClick={() => setBulkOpen(false)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>
            <p className={styles.modalCopy}>
              {bulkRunning
                ? `Checking ${bulkRows.length} of ${bulkTotal || "…"} students with XM…`
                : `Checked ${bulkRows.length} students. Only students waiting for review whose ID XM confirms under your academy were approved; nobody else was changed.`}
            </p>
            {bulkError ? <p className={styles.error}>{bulkError}</p> : null}
            <div className={styles.bulkGroups}>
              {bulkGroups
                .filter((group) => group.rows.length > 0)
                .map((group) => (
                  <details key={group.key} open={group.key !== "ok"}>
                    <summary>
                      {group.title} <span>{group.rows.length}</span>
                    </summary>
                    <ul>
                      {group.rows.map((row) => (
                        <li key={row.applicationId}>
                          <strong>{row.name}</strong>
                          <small>{xmCheckSentence(row.check)}</small>
                          {group.key === "used" &&
                          row.statusBefore !== "verified" &&
                          row.statusBefore !== "rejected" &&
                          row.check.usedBy?.status === "verified" ? (
                            closedIds.has(row.applicationId) ? (
                              <em className={styles.closedNote}>Extra account closed.</em>
                            ) : (
                              <button
                                className={styles.closeDuplicate}
                                disabled={bulkRunning || closingId === row.applicationId}
                                onClick={() => closeDuplicate(row.applicationId, row.name)}
                                type="button"
                              >
                                {closingId === row.applicationId ? (
                                  <Loader2 className={styles.spin} size={14} />
                                ) : null}
                                Close extra account
                              </button>
                            )
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </details>
                ))}
            </div>
          </div>
        </div>
      ) : null}

      {approveAllOpen ? (
        <div
          aria-labelledby="approve-all-title"
          aria-modal="true"
          className={styles.modalOverlay}
          role="dialog"
        >
          <div className={`${styles.modal} ${styles.bulkModal}`}>
            <div className={styles.modalHeader}>
              <div>
                <p className={styles.eyebrow}>Approve all</p>
                <h2 id="approve-all-title">Students waiting for review</h2>
              </div>
              <button
                aria-label="Close"
                disabled={approveAllLoading}
                onClick={() => setApproveAllOpen(false)}
                type="button"
              >
                <X size={19} />
              </button>
            </div>
            <p className={styles.modalCopy}>
              {approveAllLoading
                ? "Loading…"
                : approveAllDone !== null
                  ? `${approveAllDone} student${approveAllDone === 1 ? " was" : "s were"} approved.`
                  : approveAllPreview && approveAllPreview.toApprove.length > 0
                    ? `${approveAllPreview.toApprove.length} student${
                        approveAllPreview.toApprove.length === 1 ? " is" : "s are"
                      } waiting. Check the list, then approve them together. Nobody is changed until you press Approve.`
                    : "Nobody is waiting for review right now."}
            </p>
            {approveAllError ? <p className={styles.error}>{approveAllError}</p> : null}
            {approveAllPreview ? (
              <div className={styles.bulkGroups}>
                {approveAllPreview.toApprove.length > 0 ? (
                  <details open>
                    <summary>
                      {approveAllDone !== null ? "Approved" : "Will be approved"}{" "}
                      <span>{approveAllPreview.toApprove.length}</span>
                    </summary>
                    <ul>
                      {approveAllPreview.toApprove.map((row) => (
                        <li key={row.applicationId}>
                          <strong>{row.name}</strong>
                          <small>{row.accountId ? `Account ID ${row.accountId}` : "No account ID given"}</small>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
                {approveAllPreview.heldBack.length > 0 ? (
                  <details open>
                    <summary>
                      Not approved – ID already used by another student{" "}
                      <span>{approveAllPreview.heldBack.length}</span>
                    </summary>
                    <ul>
                      {approveAllPreview.heldBack.map((row) => (
                        <li key={row.applicationId}>
                          <strong>{row.name}</strong>
                          <small>Account ID {row.accountId} is already verified on another student. Check them one by one.</small>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </div>
            ) : null}
            {approveAllPreview &&
            approveAllPreview.toApprove.length > 0 &&
            approveAllDone === null ? (
              <footer className={styles.modalFooter}>
                <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                  <button
                    disabled={approveAllLoading}
                    onClick={() => setApproveAllOpen(false)}
                    type="button"
                  >
                    Cancel
                  </button>
                  <button
                    className={styles.primaryAction}
                    disabled={approveAllLoading}
                    onClick={() => loadApproveAll(true)}
                    type="button"
                  >
                    {approveAllLoading ? <Loader2 className={styles.spin} size={15} /> : <Check size={15} />}
                    Approve {approveAllPreview.toApprove.length} student
                    {approveAllPreview.toApprove.length === 1 ? "" : "s"}
                  </button>
                </div>
              </footer>
            ) : null}
          </div>
        </div>
      ) : null}

      {deleteConfirm ? (
        <div className={styles.modalOverlay}>
          <div className={styles.modal} role="dialog" aria-modal="true">
            <div className={styles.modalHeader}>
              <h3>Delete student</h3>
              <button
                aria-label="Close"
                onClick={() => setDeleteConfirm(null)}
                type="button"
              >
                <X size={18} />
              </button>
            </div>
            <div className={styles.modalBody}>
              <p>
                Permanently delete <strong>{deleteConfirm.studentName}</strong>? This
                will remove their application record and revoke all course access.
                Lesson progress history is retained.
              </p>
              <p style={{ color: "#d93025", fontSize: 13, marginTop: 8 }}>
                This action cannot be undone.
              </p>
              {deleteError ? (
                <p className={styles.error} style={{ marginTop: 8 }}>
                  {deleteError}
                </p>
              ) : null}
            </div>
            <footer className={styles.modalFooter}>
              <div style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
                <button
                  disabled={deleting}
                  onClick={() => setDeleteConfirm(null)}
                  type="button"
                >
                  Cancel
                </button>
                <button
                  className={styles.deleteConfirmButton}
                  disabled={deleting}
                  onClick={handleDelete}
                  type="button"
                >
                  {deleting ? <Loader2 className={styles.spin} size={15} /> : null}
                  Delete student
                </button>
              </div>
            </footer>
          </div>
        </div>
      ) : null}
    </section>
  );
}
