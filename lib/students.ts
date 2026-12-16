import type {
  VerificationMethod,
  VerificationStatus,
} from "@/lib/database.types";

export type StudentTab =
  | "all"
  | "pending"
  | "pictures"
  | "needs_information"
  | "verified"
  | "rejected";

export type ReviewAction =
  | "verified"
  | "rejected"
  | "needs_more_information";

export interface StudentApplicationRow {
  id: string;
  status: VerificationStatus;
  statusReason: string | null;
  submittedAt: string;
  reviewedAt: string | null;
  reviewVersion: number;
  phoneNumber: string;
  tradingAccountNumber: string | null;
  brokerAccountIdentifier: string | null;
  platformAccountNumber: string | null;
  hasProof: boolean;
  studentName: string;
  studentEmail: string | null;
  profilePhone: string | null;
  brokerId: string | null;
  brokerName: string | null;
  verificationMethod: VerificationMethod | null;
  tradingLevel: string | null;
  brokerVerified?: boolean;
  studentReply?: string | null;
  studentReplyAt?: string | null;
  /** The mentor's question the student answered. */
  infoRequest?: string | null;
  /** Subscription academies: the student's current plan, if any. */
  subscription?: {
    planId: string;
    status: string;
    periodEnd: string | null;
    createdAt?: string;
  } | null;
  /** Subscription academies: an EFT proof of payment waiting for the mentor. */
  paymentProof?: {
    planId: string | null;
    uploadedAt: string | null;
  } | null;
}

export function studentBrokerAccountDisplay(row: {
  tradingAccountNumber?: string | null;
  brokerAccountIdentifier?: string | null;
}) {
  const value =
    (row.tradingAccountNumber ?? "").trim() ||
    (row.brokerAccountIdentifier ?? "").trim();
  return value || null;
}

export interface StudentCounts {
  total: number;
  pending: number;
  picturesToCheck: number;
  needsInformation: number;
  verified: number;
  rejected: number;
}

export const studentTabStatuses: Record<
  Exclude<StudentTab, "all">,
  VerificationStatus[]
> = {
  pending: ["pending", "manual_review", "processing"],
  // Unverified students who sent a picture; the page adds the proof filter.
  pictures: ["pending", "manual_review", "processing"],
  needs_information: ["needs_more_information"],
  verified: ["verified"],
  rejected: ["rejected"],
};

export const reviewableStatuses: VerificationStatus[] = [
  "pending",
  "manual_review",
  "needs_more_information",
];

export const statusLabels: Record<VerificationStatus, string> = {
  pending: "Pending",
  processing: "Processing",
  verified: "Verified",
  rejected: "Rejected",
  manual_review: "Manual review",
  needs_more_information: "Needs information",
};

/** Shown instead of "Pending" when a student has sent a picture to check. */
export const PICTURE_UPLOADED_LABEL = "Picture uploaded – needs verification";

/** Statuses where an uploaded picture is still waiting for the mentor. */
export const pictureAwaitingStatuses: VerificationStatus[] = [
  "pending",
  "manual_review",
  "processing",
];

export function isPictureAwaitingReview(row: {
  status: VerificationStatus;
  hasProof: boolean;
}) {
  return row.hasProof && pictureAwaitingStatuses.includes(row.status);
}

/**
 * Stored in status_reason when a student sends a picture after the mentor
 * asked for more information, so the mentor sees why the row came back.
 */
export const PROOF_RESUBMITTED_REASON = "PROOF_RESUBMITTED";

/** Stored in status_reason when a student types a reply to the mentor's request. */
export const STUDENT_REPLIED_REASON = "STUDENT_REPLIED";
export const STUDENT_REPLIED_LABEL = "Student replied – needs review";

export function hasStudentReplyToReview(row: {
  status: VerificationStatus;
  statusReason: string | null;
}) {
  return (
    row.statusReason === STUDENT_REPLIED_REASON &&
    (row.status === "pending" || row.status === "manual_review")
  );
}

/** A student a mentor approved without any broker account ID on file. */
export const VERIFIED_NO_XM_ID_LABEL = "Verified – no XM ID";
/** The same, for an academy that does not use XM. */
export const VERIFIED_NO_ACCOUNT_LABEL = "Verified – no account number";

export function isVerifiedWithoutBrokerId(row: {
  status: VerificationStatus;
  tradingAccountNumber?: string | null;
  brokerAccountIdentifier?: string | null;
}) {
  return row.status === "verified" && !studentBrokerAccountDisplay(row);
}

/** Subscription academies: proof of payment sent after the latest plan. */
export function hasPaymentProofToCheck(row: Pick<StudentApplicationRow, "paymentProof" | "subscription">) {
  const uploadedAt = row.paymentProof?.uploadedAt;
  if (!row.paymentProof) return false;
  if (!row.subscription?.createdAt || !uploadedAt) return !row.subscription;
  return new Date(uploadedAt).getTime() > new Date(row.subscription.createdAt).getTime();
}
